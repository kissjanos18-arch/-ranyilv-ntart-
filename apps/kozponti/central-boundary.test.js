"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = __dirname;
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const app = fs.readFileSync(path.join(root, "central.js"), "utf8");
const runtime = fs.readFileSync(path.join(root, "..", "shared", "runtime.js"), "utf8");
const accessPolicy = fs.readFileSync(path.join(root, "central-access-policy.js"), "utf8");
const ids = new Set([...html.matchAll(/\bid=["']([^"']+)["']/g)].map(match => match[1]));
const references = new Set([...app.matchAll(/\$\(\s*["']([^"']+)["']\s*\)/g)].map(match => match[1]));

test("all literal central DOM references resolve in the standalone HTML", () => {
  assert.deepEqual([...references].filter(id => !ids.has(id)), []);
});

test("central PWA loads its isolated platform-admin policy before the app module", () => {
  assert.ok(html.includes("./central-access-policy.js"));
  assert.ok(app.includes("MYSHIFT_RUNTIME.isCurrentRevision"));
  assert.ok(app.includes("MYSHIFT_CENTRAL_ACCESS.isAcceptedPlatformAdminResult"));
  assert.ok(app.includes("MYSHIFT_RUNTIME.isCurrentRevision"));
});

test("central dashboard consumes the object-shaped stat definitions from its shared policy",()=>{
  const start=app.indexOf("async function loadDashboard()");
  const end=app.indexOf("async function loadCompanies()",start);
  const body=app.slice(start,end);
  assert.match(body,/fields\.forEach\(\(\{id,key\}\)\s*=>/);
  assert.doesNotMatch(body,/fields\.forEach\(\(\[id,key\]\)/);
  assert.match(accessPolicy,/return \[\s*\{id:"central-stat-users",key:"registered_users"\}/);
});

test("organization and invitation presentation data are normalized by the central policy",()=>{
  assert.ok(app.includes("MYSHIFT_CENTRAL_ACCESS.normalizeOrganizationOverview(data.organizations)"));
  assert.ok(app.includes("MYSHIFT_CENTRAL_ACCESS.getInvitationStatusMeta(value)"));
  assert.ok(accessPolicy.includes("function normalizeOrganizationOverview(rows)"));
  assert.ok(accessPolicy.includes("function getInvitationStatusMeta(value)"));
});

test("central account cards use the isolated platform account action policy",()=>{
  assert.ok(app.includes("MYSHIFT_CENTRAL_ACCESS.getPlatformUserAccountAction(user)"));
  assert.ok(accessPolicy.includes("function getPlatformUserAccountAction(user)"));
});

test("central PWA loads its standalone module and shared runtime", () => {
  assert.ok(html.includes("../shared/runtime.js"));
  assert.ok(html.includes("./central.js"));
  assert.ok(!html.includes("createClient("));
  assert.ok(runtime.includes("signIn"));
});

test("transient admin recheck failures during token refresh do not force a signed-out screen", () => {
  const start = app.indexOf("async function applySession(state)");
  const end = app.indexOf('queryAll("[data-central-tab]").forEach', start);
  const handler = app.slice(start, end);
  assert.match(handler, /const preserveAdminPanel = activeUserId === user\.id/);
  assert.match(handler, /state\.event === "TOKEN_REFRESHED"/);
  assert.match(handler, /if \(preserveAdminPanel && window\.MYSHIFT_RUNTIME\.user\?\.id === user\.id\)/);
  assert.match(handler, /central-admin-panel"\)\.hidden = false/);
  assert.match(handler, /central-global-status/);
  assert.match(handler, /showSignedOut\(/);
});

test("central app subscribes to and initializes the shared runtime", () => {
  assert.ok(app.includes("MYSHIFT_RUNTIME.subscribe(applySession)"));
  assert.ok(app.includes("MYSHIFT_RUNTIME.initialize()"));
  assert.ok(app.includes("MYSHIFT_RUNTIME.signIn"));
  assert.ok(app.includes("MYSHIFT_RUNTIME.signOut"));
});

test("platform-admin authorization is checked before admin data is loaded", () => {
  const start = app.indexOf("async function applySession");
  const end = app.indexOf('queryAll("[data-central-tab]").forEach', start);
  assert.notEqual(start, -1, "expected the central session handler");
  assert.notEqual(end, -1, "expected the end of the session handler");
  const sessionHandler = app.slice(start, end);
  assert.ok(sessionHandler.includes('rpc("myshift_is_platform_admin")'));
  assert.ok(sessionHandler.indexOf('rpc("myshift_is_platform_admin")') < sessionHandler.indexOf("loadDashboard()"));
  assert.ok(sessionHandler.includes("isAcceptedPlatformAdminResult(data)"));
});

test("denied platform-admin access does not sign out the shared MYSHIFT session", () => {
  const denied = app.match(/if \(!window\.MYSHIFT_CENTRAL_ACCESS\.isAcceptedPlatformAdminResult\(data\)\) \{([\s\S]*?)\n\s*\}/);
  assert.ok(denied, "expected an explicit denied-access branch");
  assert.doesNotMatch(denied[1], /signOut\s*\(/);
  assert.match(denied[1], /showSignedOut/);
});

test("central authorization ignores stale shared Auth revisions", () => {
  assert.match(app, /let lastSessionRevision = -1;/);
  assert.match(app, /MYSHIFT_RUNTIME\.isCurrentRevision\(revision,lastSessionRevision\)/);
  assert.match(app, /lastSessionRevision = revision;/);
});

test("central session handler delegates stale revision checks to the shared runtime", () => {
  assert.match(app, /if \(!window\.MYSHIFT_RUNTIME\.isCurrentRevision\(revision,lastSessionRevision\)\) return;/);
  assert.match(runtime, /function isCurrentRevision\(revision,lastRevision\)/);
});

test("central admin access requires the same Auth revision after the authorization RPC", () => {
  assert.match(app, /function isCurrentAuthRevision\(revision, userId\)/);
  assert.match(app, /window\.MYSHIFT_RUNTIME\.isCurrentRevision\(revision,lastSessionRevision\)/);
  assert.match(app, /window\.MYSHIFT_RUNTIME\.user\?\.id === userId/);
  assert.doesNotMatch(accessPolicy, /function isCurrentAuthRevision/);
  assert.match(app, /generation !== checkGeneration \|\| activeUserId !== user\.id \|\| !isCurrentAuthRevision\(revision, user\.id\)/);
});

test("central app does not directly use browser storage for privileges or app state", () => {
  assert.doesNotMatch(app, /\b(?:localStorage|sessionStorage)\b|indexedDB\.open\s*\(/);
});

test("central PWA has its own service worker installer and does not import personal or company app modules", () => {
  assert.ok(html.includes("./central-pwa-install.js"));
  assert.doesNotMatch(html + app, /apps\/(?:sajat|ceges)|company\.js|cloud-sync-engine\.js/);
});

test("central PWA service worker registration is isolated and precached",()=>{
  const installer=fs.readFileSync(path.join(__dirname,"central-pwa-install.js"),"utf8");
  const worker=fs.readFileSync(path.join(__dirname,"service-worker.js"),"utf8");
  assert.ok(html.includes('<script src="./central-pwa-install.js"></script>'));
  assert.doesNotMatch(html,/<script>\s*if\s*\(\s*"serviceWorker"\s+in\s+navigator\s*\)/);
  assert.match(installer,/window\.addEventListener\("load"/);
  assert.match(installer,/navigator\.serviceWorker\.register\("\.\/service-worker\.js",\s*\{scope:"\.\/"\}\)/);
  assert.match(installer,/MYSHIFT KÖZPONTI Service Worker/);
  assert.match(worker,/"\.\/central-pwa-install\.js"/);
  assert.match(worker,/CACHE_VERSION\s*=\s*"v20"/);
  assert.match(worker,/"\.\/central\.js"/);
});


test("central data loaders bind every response and error state to the current Auth revision", () => {
  assert.match(app, /function isCurrentAdminContext\(generation, userId, revision\)/);
  for (const name of ["loadDashboard","loadCompanies","loadUsers","loadInvitations"]) {
    const start = app.indexOf("async function " + name + "()");
    assert.notEqual(start, -1, name + " exists");
    const next = app.indexOf("async function ", start + ("async function " + name + "()").length);
    const body = app.slice(start, next < 0 ? undefined : next);
    assert.match(body, /authRevision = window\.MYSHIFT_RUNTIME\.revision/);
    assert.match(body, /isCurrentAdminContext\(/);
  }
});

test("central dashboard and company loaders reject out-of-order responses within the same admin session", () => {
  assert.match(app, /let dashboardRequestGeneration = 0;/);
  assert.match(app, /let companyRequestGeneration = 0;/);
  for (const [name, counter] of [["loadDashboard","dashboardRequestGeneration"],["loadCompanies","companyRequestGeneration"]]) {
    const start = app.indexOf("async function " + name + "()");
    const next = app.indexOf("\n      async function ", start + 10);
    const body = app.slice(start, next < 0 ? undefined : next);
    assert.match(body, new RegExp("requestGeneration = \\+\\+" + counter));
    assert.match(body, new RegExp("requestGeneration === " + counter));
    assert.match(body, /if \(!isCurrent\(\)\) return;/);
    assert.match(body, /catch \(error\)/);
    assert.match(body, /if \(isCurrent\(\)/);
  }
});

test("central account mutations cannot render results into a replaced Auth session", () => {
  const start = app.indexOf("async function changeUserAccount");
  const end = app.indexOf("\n      function updateRoleFilter", start);
  const body = app.slice(start, end);
  assert.match(body, /authRevision = window\.MYSHIFT_RUNTIME\.revision/);
  assert.match(body, /if \(!isCurrentAdminContext\(generation, userId, authRevision\)\) return;/);
});


test("central login errors cannot overwrite a newer shared Auth session", () => {
  const start = app.indexOf('$("central-login-form").addEventListener("submit"');
  const end = app.indexOf('$("central-signout-button").addEventListener', start);
  const body = app.slice(start, end);
  assert.match(body, /const authRevision = window\.MYSHIFT_RUNTIME\.revision/);
  assert.match(body, /if \(window\.MYSHIFT_RUNTIME\.revision === authRevision\)/);
  assert.match(body, /status\(error\?\.message \|\| "A bejelentkezés nem sikerült\.", true\)/);
  assert.match(body, /finally \{[\s\S]*?loginInFlight = false/);
});

test("central sign-out cannot close a different account session after a delayed response", () => {
  const start = app.indexOf('$("central-signout-button").addEventListener("click"');
  const end = app.indexOf("window.MYSHIFT_RUNTIME.subscribe", start);
  const body = app.slice(start, end);
  assert.match(body, /const userId = activeUserId, authRevision = window\.MYSHIFT_RUNTIME\.revision/);
  assert.match(body, /if \(!window\.MYSHIFT_RUNTIME\.user && window\.MYSHIFT_RUNTIME\.revision > authRevision\)/);
  assert.match(body, /window\.MYSHIFT_RUNTIME\.user\?\.id === userId/);
});

test("central user and invitation loaders reject out-of-order responses within the same admin session", () => {
  assert.match(app, /let userListGeneration = 0;/);
  assert.match(app, /let invitationListGeneration = 0;/);
  for (const [name, counter, refreshId] of [
    ["loadUsers", "userListGeneration", "central-user-refresh"],
    ["loadInvitations", "invitationListGeneration", "central-invitation-refresh"]
  ]) {
    const start = app.indexOf("async function " + name + "()");
    const next = app.indexOf("\n      async function ", start + 10);
    const body = app.slice(start, next < 0 ? undefined : next);
    assert.match(body, new RegExp("generation = \\+\\+" + counter));
    assert.ok(body.includes("generation !== " + counter + " || !isCurrentAdminContext"), name + " must reject older responses");
    assert.ok(body.includes("generation === " + counter + " && isCurrentAdminContext"), name + " must guard cleanup");
    assert.match(body, new RegExp('\\$\\("' + refreshId + '"\\)\\.disabled = false'));
    assert.match(body, /finally/);
  }
});


test("KÖZPONTI dashboard and organization rendering delegate RPC normalization to policy",()=>{
 const app=fs.readFileSync(path.join(__dirname,"central.js"),"utf8");
 assert.match(app,/normalizeDashboardStats\(data\)/);
 assert.match(app,/getOrganizationOverviewMeta\(org\)/);
 assert.doesNotMatch(app,/Number\(org\.(?:total_memberships|active_memberships|pending_invitations)\)/);
});

test("KÖZPONTI account cards use centralized account status metadata",()=>{
 const app=fs.readFileSync(path.join(__dirname,"central.js"),"utf8");
 assert.match(app,/getAccountStatusMeta\(key,fallback\)/);
 assert.match(app,/accountMeta\(user\.account_status_key,user\.account_status\)/);
});


test("KÖZPONTI user and invitation views share the normalized platform-user overview",()=>{
 const policy=fs.readFileSync(path.join(__dirname,"central-access-policy.js"),"utf8");
 const app=fs.readFileSync(path.join(__dirname,"central.js"),"utf8");
 assert.match(policy,/function normalizePlatformUserOverview\(data\)/);
 assert.match(app,/const users = window\.MYSHIFT_CENTRAL_ACCESS\.normalizePlatformUserOverview\(data\)/);
 assert.equal((app.match(/normalizePlatformUserOverview\(data\)/g)||[]).length,2);
 assert.match(app,/normalizePlatformInvitationOverview\(users\)/);
});


test("KÖZPONTI role options and invitation ordering are delegated to the access policy",()=>{
 const policy=fs.readFileSync(path.join(__dirname,"central-access-policy.js"),"utf8");
 const app=fs.readFileSync(path.join(__dirname,"central.js"),"utf8");
 assert.match(policy,/function getPlatformUserRoleOptions\(users\)/);
 assert.match(policy,/function normalizePlatformInvitationOverview\(users\)/);
 assert.match(policy,/function getInvitationStatusKey\(value\)/);
 assert.match(app,/getPlatformUserRoleOptions\(users\)/);
 assert.match(app,/normalizePlatformInvitationOverview\(users\)/);
 assert.match(app,/getInvitationStatusKey\(rawStatus\)/);
 assert.doesNotMatch(app,/const rank = \{pending:0,accepted:1,expired:2,revoked:3\}/);
});


test("KÖZPONTI user role and dashboard tile definitions are delegated to policy",()=>{
 const policy=fs.readFileSync(path.join(__dirname,"central-access-policy.js"),"utf8");
 const app=fs.readFileSync(path.join(__dirname,"central.js"),"utf8");
 assert.match(policy,/function getPlatformUserMembershipRoles\(memberships\)/);
 assert.match(policy,/function getDashboardStatDefinitions\(\)/);
 assert.match(app,/getPlatformUserMembershipRoles\(memberships\)/);
 assert.match(app,/getDashboardStatDefinitions\(\)/);
 assert.doesNotMatch(app,/const roleValues = \[\.\.\.new Set\(memberships\.map/);
});


test("KÖZPONTI DOM element lookup delegates to the shared DOM namespace",()=>{
 const worker=fs.readFileSync(path.join(__dirname,"service-worker.js"),"utf8");
 const runtimeAt=html.indexOf('<script src="../shared/runtime.js"></script>');
 const domAt=html.indexOf('<script src="../shared/dom.js"></script>');
 const appAt=html.indexOf('<script src="./central.js"></script>');
 assert.ok(runtimeAt>=0&&domAt>runtimeAt&&appAt>domAt);
 assert.match(app,/const \$ = id => window\.MYSHIFT_DOM\.getElementById\(id\)/);
 assert.ok(worker.includes('"../shared/dom.js"'));
 assert.match(worker,/const CACHE_VERSION = "v21"/);
});


test("KÖZPONTI selector-list queries delegate to the shared DOM namespace",()=>{
 const app=fs.readFileSync(path.join(__dirname,"central.js"),"utf8");
 const worker=fs.readFileSync(path.join(__dirname,"service-worker.js"),"utf8");
 assert.match(app,/const queryAll = selector => window.MYSHIFT_DOM.querySelectorAll\(selector\)/);
 assert.doesNotMatch(app,/document\.querySelectorAll\(/);
 assert.ok(worker.includes('"../shared/dom.js"'));
 assert.match(worker,/CACHE_VERSION = "v21"/);
});


test("platform account changes use the dedicated server-side Edge Function, never company membership writes",()=>{
  const start=app.indexOf("async function changeUserAccount");
  const end=app.indexOf("\n      function updateRoleFilter",start);
  assert.notEqual(start,-1,"central account mutation handler must exist");
  assert.notEqual(end,-1,"central account mutation handler boundary must exist");
  const body=app.slice(start,end);
  assert.match(body,/functions\.invoke\("manage-platform-user-account"/);
  assert.match(body,/body:\{public_id:publicId,action\}/);
  assert.match(body,/isCurrentAdminContext\(generation, userId, authRevision\)/);
  assert.doesNotMatch(body, /\.from\(\s*["']organization_members["']/);
  assert.doesNotMatch(body, /\.from\(\s*["']organizations["']/);
});

test("central UI policy protects platform-admin and deleted accounts from suspend/restore actions",()=>{
  assert.match(accessPolicy,/function getPlatformUserAccountAction\(user\)/);
  assert.match(accessPolicy,/user\.is_platform_admin===true/);
  assert.match(accessPolicy,/user\.account_status_key==="deleted"/);
  assert.match(app,/getPlatformUserAccountAction\(user\)/);
});

const platformAccountFunction = fs.readFileSync(path.join(root, "..", "..", "supabase", "functions", "manage-platform-user-account", "index.ts"), "utf8");

test("platform account Edge Function verifies caller identity and platform-admin authority before service-role access",()=>{
  const actorCheck=platformAccountFunction.indexOf("await userClient.auth.getUser(token)");
  const permissionCheck=platformAccountFunction.indexOf('rpc("myshift_is_platform_admin")');
  const serviceRole=platformAccountFunction.indexOf("createClient(supabaseUrl, serviceRoleKey");
  assert.ok(actorCheck>=0&&permissionCheck>actorCheck&&serviceRole>permissionCheck);
  assert.match(platformAccountFunction,/isPlatformAdmin !== true/);
  assert.match(platformAccountFunction,/targetUserId === actor\.id/);
  assert.match(platformAccountFunction,/if \(protectedAdmin\)/);
});

test("platform account restore cannot clear an unrelated Auth ban and audit failure triggers rollback",()=>{
  assert.match(platformAccountFunction,/Never clear a ban that was not created by this platform suspension workflow/);
  assert.match(platformAccountFunction,/platformSuspended[\s\S]*?auditedBanUntil[\s\S]*?previousBan/);
  assert.match(platformAccountFunction,/action === "restore" && !platformSuspended && wasSuspended/);
  assert.match(platformAccountFunction,/if \(auditError\)[\s\S]*?updateUserById\(targetUserId, \{ ban_duration: rollbackDuration \}\)/);
  assert.match(platformAccountFunction,/myshift_platform_audit_log/);
});


const membershipReadScope = fs.readFileSync(path.join(root, "..", "..", "supabase", "migrations", "20261206160000_myshift_186_suspended_membership_manager_read_scope.sql"), "utf8");
const apiSuspensionGate = fs.readFileSync(path.join(root, "..", "..", "supabase", "migrations", "20261206195500_myshift_198_global_account_suspension_gate.sql"), "utf8");
const storageSuspensionGate = fs.readFileSync(path.join(root, "..", "..", "supabase", "migrations", "20261207172100_myshift_storage_global_account_suspension.sql"), "utf8");
const invitationAuthGate = fs.readFileSync(path.join(root, "..", "..", "supabase", "migrations", "20261209220000_myshift_209_invitation_accept_active_auth_gate.sql"), "utf8");

test("company membership suspension narrows personal reads while preserving authorized manager oversight",()=>{
  assert.match(membershipReadScope,/user_id = \(SELECT auth\.uid\(\)\)[\s\S]*?myshift_is_active_org_member/);
  assert.match(membershipReadScope,/myshift_is_org_owner\(organization_id\)/);
  assert.match(membershipReadScope,/myshift_is_org_manager\(organization_id\)/);
  assert.match(membershipReadScope,/myshift_is_org_admin\(organization_id\)/);
  assert.match(membershipReadScope,/myshift_is_org_accountant\(organization_id\)/);
  assert.match(membershipReadScope,/myshift_is_project_manager\(project_id\)/);
});

test("global account suspension blocks existing JWTs at PostgREST and independently gates Storage",()=>{
  assert.match(apiSuspensionGate,/auth\.uid\(\)/);
  assert.match(apiSuspensionGate,/v_banned_until > pg_catalog\.now\(\)/);
  assert.match(apiSuspensionGate,/v_deleted_at IS NOT NULL/);
  assert.match(apiSuspensionGate,/pgrst\.db_pre_request = 'private\.myshift_api_pre_request'/);
  assert.match(storageSuspensionGate,/CREATE OR REPLACE FUNCTION private\.myshift_storage_account_active/);
  assert.match(storageSuspensionGate,/u\.banned_until <= pg_catalog\.now\(\)/);
  assert.match(storageSuspensionGate,/ALTER POLICY "MYSHIFT JOB FILE: private object read"[\s\S]*?myshift_storage_account_active/);
  assert.match(storageSuspensionGate,/ALTER POLICY "MYSHIFT JOB FILE: private object upload"[\s\S]*?myshift_storage_account_active/);
  assert.match(storageSuspensionGate,/ALTER POLICY "MYSHIFT JOB FILE: uploader or company admin delete object"[\s\S]*?myshift_storage_account_active/);
});


test("platform suspension and restoration remain separate from company membership state",()=>{
  const actorCheck=platformAccountFunction.indexOf('rpc("myshift_is_platform_admin")');
  const targetRead=platformAccountFunction.indexOf("admin.auth.admin.getUserById(targetUserId)");
  const authMutation=platformAccountFunction.indexOf("admin.auth.admin.updateUserById(");
  const auditWrite=platformAccountFunction.indexOf('from("myshift_platform_audit_log").insert');
  assert.ok(actorCheck>=0&&targetRead>actorCheck&&authMutation>targetRead&&auditWrite>authMutation);
  assert.match(platformAccountFunction,/const banDuration = action === "suspend" \? "876000h" : "none"/);
  assert.doesNotMatch(platformAccountFunction,/from\(\s*["']organization_members["']\s*\)/);
  assert.doesNotMatch(platformAccountFunction,/from\(\s*["']organization_invitations["']\s*\)/);
  assert.match(platformAccountFunction,/action === "restore" && !platformSuspended && wasSuspended/);
  assert.match(platformAccountFunction,/account_status: action === "suspend" \? "suspended" : "active"/);
});

test("company invitation reactivation is blocked while the global Auth account remains suspended",()=>{
  const acceptanceStart=invitationAuthGate.indexOf("CREATE OR REPLACE FUNCTION public.myshift_accept_company_invitation");
  const acceptanceEnd=invitationAuthGate.indexOf("$function$;",acceptanceStart);
  const body=invitationAuthGate.slice(acceptanceStart,acceptanceEnd);
  assert.match(body,/FROM auth\.users[\s\S]*?FOR UPDATE/);
  assert.match(body,/v_auth_user\.banned_until IS NOT NULL AND v_auth_user\.banned_until > pg_catalog\.clock_timestamp\(\)/);
  assert.ok(body.indexOf("v_auth_user.banned_until")<body.indexOf("UPDATE public.organization_members"));
  assert.ok(body.indexOf("v_auth_user.banned_until")<body.indexOf("INSERT INTO public.organization_members"));
  assert.match(body,/v_auth_user\.deleted_at IS NOT NULL/);
  assert.match(apiSuspensionGate,/v_banned_until > pg_catalog\.now\(\)/);
});


const accountDeletionFunction = fs.readFileSync(path.join(root, "..", "..", "supabase", "functions", "delete-myshift-account", "index.ts"), "utf8");
const accountDeletionRollback = fs.readFileSync(path.join(root, "..", "..", "supabase", "functions", "delete-myshift-account", "rollback.ts"), "utf8");

test("self-service account deletion rejects suspended and already deleted Auth accounts before membership changes",()=>{
  const authRead=accountDeletionFunction.indexOf("admin.auth.admin.getUserById(userData.user.id)");
  const deletedGuard=accountDeletionFunction.indexOf("if (currentAuthData.user.deleted_at)");
  const suspendedGuard=accountDeletionFunction.indexOf("if (bannedUntil &&");
  const membershipWrite=accountDeletionFunction.indexOf('.from("organization_members")\n      .update({ status: "suspended" })');
  assert.ok(authRead>=0&&deletedGuard>authRead&&suspendedGuard>deletedGuard&&membershipWrite>suspendedGuard);
  assert.match(accountDeletionFunction,/A törölt MYSHIFT-fiók nem indíthat fióktörlést/);
  assert.match(accountDeletionFunction,/A felfüggesztett MYSHIFT-fiók nem indíthat fióktörlést/);
});

test("self-service account deletion preserves protected leadership and rolls back only memberships changed by this request",()=>{
  assert.match(accountDeletionFunction,/protectedMemberships\.length > 0/);
  assert.match(accountDeletionFunction,/\.eq\("status", "active"\)[\s\S]*?\.select\("id"\)/);
  assert.match(accountDeletionFunction,/const suspendedMembershipIds =/);
  assert.match(accountDeletionFunction,/\.in\("id", suspendedMembershipIds\)[\s\S]*?\.eq\("status", "suspended"\)/);
  assert.match(accountDeletionFunction,/if \(revokeError\) \{\s*await restoreAfterDeletionFailure\(\)/);
  assert.match(accountDeletionFunction,/if \(accountDeleteError\) \{\s*await restoreAfterDeletionFailure\(\)/);
  assert.match(accountDeletionFunction,/deleteUser\(userData\.user\.id, true\)/);
  assert.match(accountDeletionFunction,/Keep company history intact/);
});


test("self-service deletion closes the Auth gate before suspending memberships to serialize invitation acceptance",()=>{
  const authGate=accountDeletionFunction.indexOf('ban_duration: "876000h"');
  const membershipWrite=accountDeletionFunction.indexOf('.from("organization_members")\n      .update({ status: "suspended" })');
  const revoke=accountDeletionFunction.indexOf('admin.auth.admin.signOut(token, "global")');
  const softDelete=accountDeletionFunction.indexOf("admin.auth.admin.deleteUser(userData.user.id, true)");
  assert.ok(authGate>=0&&membershipWrite>authGate&&revoke>membershipWrite&&softDelete>revoke);
  assert.match(accountDeletionFunction,/async \(\) => \{\s*const \{ error \} = await admin\.auth\.admin\.updateUserById\(userData\.user\.id, \{\s*ban_duration: "none"/);
  assert.match(accountDeletionFunction,/if \(suspendMembershipsError\) \{\s*await restoreAccountBanAfterFailure\(\)/);
  assert.match(accountDeletionFunction,/restoreDeletionGateAfterFailure\(restoreMembershipsAfterFailure, restoreAccountBanAfterFailure\)/);
  assert.match(accountDeletionRollback,/await restoreMemberships\(\)[\s\S]*?await restoreAccountBan\(\)/);
  assert.match(accountDeletionFunction,/if \(revokeError\) \{\s*await restoreAfterDeletionFailure\(\)/);
  assert.match(accountDeletionFunction,/if \(accountDeleteError\) \{\s*await restoreAfterDeletionFailure\(\)/);
});

test("KÖZPONTI platform-admin authorization stays isolated from company membership policy",()=>{
  assert.ok(html.includes("./central-access-policy.js"));
  assert.ok(app.includes("MYSHIFT_CENTRAL_ACCESS"));
  assert.ok(!html.includes("../shared/company-membership-policy.js"));
  assert.ok(!app.includes("MYSHIFT_COMPANY_MEMBERSHIP_POLICY"));
  assert.ok(accessPolicy.includes("function isAcceptedPlatformAdminResult"));
});


test("KÖZPONTI does not access browser personal-data stores",()=>{
 assert.doesNotMatch(app,/\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b/);
 assert.doesNotMatch(app,/myshift_sajat_owner_v1|myshift_sajat_job_file_v1|myshift_sajat_auto_backups_v1/);
});


test("KÖZPONTI Service Worker precaches only central and shared runtime assets",()=>{
 const worker=fs.readFileSync(path.join(__dirname,"service-worker.js"),"utf8");
 for(const forbidden of [
  "../sajat/index.html",
  "../sajat/personal-app-lock.js",
  "../sajat/indexeddb-migration.js",
  "../ceges/index.html",
  "../ceges/company.js",
  "../ceges/company-bootstrap.js"
 ]){
  assert.equal(worker.includes(forbidden),false,"KÖZPONTI cache must not include "+forbidden);
 }
 assert.match(worker,/"\.\/central\.js"/);
 assert.match(worker,/"\.\/central-access-policy\.js"/);
 assert.match(worker,/"\.\.\/shared\/runtime\.js"/);
});


test("central access reset re-enables controls after stale requests are invalidated",()=>{
  const start=app.indexOf("function showSignedOut(message");
  const end=app.indexOf("\n      function isCurrentAuthRevision",start);
  assert.notEqual(start,-1,"signed-out reset function must exist");
  assert.notEqual(end,-1,"signed-out reset function boundary must exist");
  const body=app.slice(start,end);
  assert.match(body,/syncLoginButton\(\)/,"login button readiness must be recalculated after access reset");
  for(const id of ["central-refresh","central-user-refresh","central-invitation-refresh","central-signout-button"]){
    assert.match(body,new RegExp(id+"[\\s\\S]*?disabled = false|"+id+"[\\s\\S]*?disabled=false"),id+" must be re-enabled");
  }
  assert.match(body,/adminDataGeneration\+\+/);
  assert.match(body,/userListGeneration\+\+/);
  assert.match(body,/invitationListGeneration\+\+/);
});

test("KÖZPONTI startup does not treat a transient getSession failure as sign-out and retries when the app returns online",()=>{
  const retryStart=app.indexOf("let initializationRetryInFlight = false;");
  assert.ok(retryStart>=0,"central startup retry handler must exist");
  const startup=app.slice(retryStart);
  assert.match(startup,/window\.addEventListener\("online", retryCentralInitialization\)/);
  assert.match(startup,/window\.addEventListener\("pageshow", retryCentralInitialization\)/);
  assert.match(startup,/document\.addEventListener\("visibilitychange"/);
  assert.match(startup,/if \(!window\.MYSHIFT_RUNTIME\.ready\)/);
  assert.doesNotMatch(startup,/showSignedOut\("A biztonságos kapcsolat nem érhető el\."/);
});


test("KÖZPONTI kézi belépés aktív marad a háttérben futó session- és jogosultságellenőrzés alatt",()=>{
  const start=app.indexOf("async function applySession(state)");
  const end=app.indexOf('queryAll("[data-central-tab]").forEach',start);
  const handler=app.slice(start,end);
  assert.doesNotMatch(handler,/central-login-button"\)\.disabled = true/);
  assert.match(app,/function syncLoginButton\(\)/);
  assert.match(app,/button\.disabled = loginInFlight \|\| !form\.checkValidity\(\)/);
  assert.match(app,/\$\("central-email"\)\.addEventListener\("input", syncLoginButton\)/);
  assert.match(app,/\$\("central-password"\)\.addEventListener\("input", syncLoginButton\)/);
  assert.match(app,/loginInFlight = true;[\s\S]*?await window\.MYSHIFT_RUNTIME\.signIn\(email, password\)[\s\S]*?finally \{[\s\S]*?loginInFlight = false/);
});

test("KÖZPONTI Belépés gomb csak hiányos űrlapnál vagy aktív belépési kérés közben tiltott",()=>{
  assert.match(html,/id="central-login-button" type="submit"/);
  assert.match(html,/id="central-email" type="email"[^>]*required/);
  assert.match(html,/id="central-password" type="password"[^>]*required/);
  const css=fs.readFileSync(path.join(root,"central.css"),"utf8");
  assert.match(css,/\.central-primary:not\(:disabled\)/);
  assert.match(css,/\.central-primary:disabled/);
});
