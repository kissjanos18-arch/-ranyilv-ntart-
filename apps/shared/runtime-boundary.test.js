"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = __dirname;
const runtime = fs.readFileSync(path.join(root, "runtime.js"), "utf8");
const personal = fs.readFileSync(path.join(root, "..", "sajat", "index.html"), "utf8");
const personalBootstrap = fs.readFileSync(path.join(root, "..", "sajat", "personal-bootstrap.js"), "utf8");
const company = fs.readFileSync(path.join(root, "..", "ceges", "index.html"), "utf8");
const centralHtml = fs.readFileSync(path.join(root, "..", "kozponti", "index.html"), "utf8");
const companyBootstrap = fs.readFileSync(path.join(root, "..", "ceges", "company-bootstrap.js"), "utf8");
const companyWorker = fs.readFileSync(path.join(root, "..", "ceges", "service-worker.js"), "utf8");
const companyApp = fs.readFileSync(path.join(root, "..", "ceges", "company.js"), "utf8");
const personalCloudSync = fs.readFileSync(path.join(root, "..", "sajat", "cloud-sync-engine.js"), "utf8");
const central = fs.readFileSync(path.join(root, "..", "kozponti", "central.js"), "utf8");

test("shared runtime exposes authentication infrastructure only", () => {
  for (const method of ["initialize", "subscribe", "signIn", "signUp", "resetPasswordForEmail", "updateUser", "signOut", "getClient"]) {
    assert.match(runtime, new RegExp(method));
  }
  assert.doesNotMatch(runtime, /myshift_is_platform_admin|organization_members|myshift_platform_|cloud-sync|localStorage|sessionStorage|indexedDB/);
});

test("shared runtime protects newer auth events from stale session responses", () => {
  assert.match(runtime, /sessionRevision/);
  assert.match(runtime, /revisionAtStart/);
  assert.match(runtime, /state\.sessionRevision===revisionAtStart/);
});

test("all three PWA entry points load the same shared auth runtime", () => {
  assert.ok(personal.includes("../shared/runtime.js"));
  assert.ok(company.includes("../shared/runtime.js"));
  assert.ok(centralHtml.includes("../shared/runtime.js"));
});

test("shared runtime publishes immutable API and supports listener unsubscribe", () => {
  assert.match(runtime, /window\.MYSHIFT_RUNTIME=Object\.freeze/);
  assert.match(runtime, /return \(\)=>listeners\.delete\(listener\)/);
});


function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function createRuntimeHarness(auth, appClass = "myshift-app-sajat") {
  let clientOptions;
  const window = {
    supabase: {
      createClient: (_url, _key, options) => {
        clientOptions = options || {};
        return { auth: {
          ...auth,
          onAuthStateChange: (callback) => { window.authCallback = callback; }
        } };
      }
    }
  };
  const document = { documentElement: { classList: { contains: value => value === appClass } } };
  vm.runInNewContext(runtime, { window, document, console });
  return { window, runtime: window.MYSHIFT_RUNTIME, get clientOptions() { return clientOptions; } };
}

test("initialize ignores a stale getSession response after a newer auth event", async () => {
  const pending = deferred();
  const harness = createRuntimeHarness({
    getSession: () => pending.promise
  });
  const initialization = harness.runtime.initialize();
  const freshSession = { user: { id: "fresh-user" } };
  harness.window.authCallback("SIGNED_IN", freshSession);
  pending.resolve({ data: { session: { user: { id: "stale-user" } } }, error: null });
  await initialization;
  assert.equal(harness.runtime.user.id, "fresh-user");
  assert.equal(harness.runtime.session.user.id, "fresh-user");
});

test("signIn does not overwrite a newer auth event with its delayed response", async () => {
  const pending = deferred();
  const harness = createRuntimeHarness({
    signInWithPassword: () => pending.promise
  });
  const signIn = harness.runtime.signIn("user@example.test", "secret");
  const freshSession = { user: { id: "newer-user" } };
  harness.window.authCallback("SIGNED_IN", freshSession);
  pending.resolve({ data: { session: { user: { id: "older-response" } } }, error: null });
  await signIn;
  assert.equal(harness.runtime.user.id, "newer-user");
});

test("signOut clears the shared session when auth provider emits no event", async () => {
  const harness = createRuntimeHarness({
    signOut: async () => ({ error: null })
  });
  harness.runtime.getClient();
  harness.window.authCallback("SIGNED_IN", { user: { id: "signed-in-user" } });
  await harness.runtime.signOut();
  assert.equal(harness.runtime.user, null);
  assert.equal(harness.runtime.session, null);
});


test("delayed signOut response cannot clear a newer signed-in session", async () => {
  const pending = deferred();
  const harness = createRuntimeHarness({
    signOut: () => pending.promise
  });
  harness.runtime.getClient();
  harness.window.authCallback("SIGNED_IN", { user: { id: "old-user" } });
  const signOut = harness.runtime.signOut();
  harness.window.authCallback("SIGNED_IN", { user: { id: "new-user" } });
  pending.resolve({ error: null });
  await signOut;
  assert.equal(harness.runtime.user.id, "new-user");
});

test("unsubscribe prevents later shared runtime notifications", () => {
  const harness = createRuntimeHarness({});
  harness.runtime.getClient();
  let calls = 0;
  const unsubscribe = harness.runtime.subscribe(() => { calls++; });
  unsubscribe();
  harness.window.authCallback("SIGNED_IN", { user: { id: "user-1" } });
  assert.equal(calls, 0);
});


test("company and central applications delegate auth operations to the shared runtime", () => {
  for (const source of [companyBootstrap, central]) {
    assert.match(source, /MYSHIFT_RUNTIME\.signIn/);
    assert.match(source, /MYSHIFT_RUNTIME\.signOut/);
    assert.match(source, /MYSHIFT_RUNTIME\.subscribe/);
    assert.doesNotMatch(source, /createClient\s*\(|signInWithPassword\s*\(|auth\.signOut\s*\(|onAuthStateChange\s*\(/);
  }
  assert.match(companyBootstrap, /MYSHIFT_RUNTIME\.initialize/);
  assert.match(central, /MYSHIFT_RUNTIME\.initialize/);
});

test("all three PWAs use explicit persistent and isolated Auth storage keys", () => {
  for (const [appClass, expectedKey] of [
    ["myshift-app-sajat", "sb-xhyhubjhpcnhnolbeguj-auth-token"],
    ["myshift-app-ceges", "myshift-company-auth-token"],
    ["myshift-app-kozponti", "myshift-central-auth-token"]
  ]) {
    const harness = createRuntimeHarness({}, appClass);
    harness.runtime.getClient();
    assert.equal(harness.clientOptions.auth.storageKey, expectedKey);
    assert.equal(harness.clientOptions.auth.persistSession, true);
    assert.equal(harness.clientOptions.auth.autoRefreshToken, true);
    assert.equal(harness.clientOptions.auth.detectSessionInUrl, true);
  }
});

test("shared runtime owns the only Supabase client construction", () => {
  assert.equal((runtime.match(/createClient\s*\(/g) || []).length, 1);
  assert.match(runtime, /createClient\(config\.supabaseUrl,config\.supabasePublishableKey,clientOptions\)/);
  assert.match(runtime, /onAuthStateChange\(\(event,session\)=>publish\(session,event\)\)/);
});


test("all three applications delegate authentication to the shared runtime", () => {
  for (const source of [personal, companyBootstrap, central]) {
    assert.doesNotMatch(source, /createClient\s*\(|signInWithPassword\s*\(|auth\.signOut\s*\(|onAuthStateChange\s*\(/);
    assert.match(source, /MYSHIFT_RUNTIME\.subscribe/);
    assert.match(source, /MYSHIFT_RUNTIME\.initialize/);
  }
  for (const method of ["signIn", "signUp", "signOut"]) {
    assert.ok(personal.includes("MYSHIFT_RUNTIME." + method));
    assert.ok(companyBootstrap.includes("MYSHIFT_RUNTIME." + method));
  }
  for (const method of ["signIn", "signOut"]) {
    assert.ok(central.includes("MYSHIFT_RUNTIME." + method));
  }
  assert.doesNotMatch(central, /MYSHIFT_RUNTIME\\.signUp/);
});

test("each PWA declares a distinct application kind", () => {
  assert.match(personalBootstrap, /MYSHIFT_APP_KIND\s*=\s*["']sajat["']/);
  assert.match(companyBootstrap, /MYSHIFT_APP_KIND\s*=\s*["']company["']/);
  assert.match(central, /MYSHIFT_APP_KIND\s*=\s*["']central["']/);
});


test("personal cloud session subscriber rejects stale shared Auth revisions", () => {
  assert.match(personal, /myshiftCloudLastAuthRevision=-1/);
  assert.ok(personal.includes("MYSHIFT_RUNTIME.isCurrentRevision(revision,myshiftCloudLastAuthRevision)"));
  assert.match(personal, /window\.MYSHIFT_RUNTIME\.revision===revision&&myshiftCloudLastAuthRevision===revision/);
});

test("personal cloud bootstrap discards initialization work after an Auth revision change", () => {
  assert.match(personal, /initialAuthRevision=initialState\?\.revision/);
  assert.match(personal, /initialAuthRevision===window\.MYSHIFT_RUNTIME\.revision&&initialAuthRevision===myshiftCloudLastAuthRevision/);
  assert.match(personal, /initialAuthRevision===window\.MYSHIFT_RUNTIME\.revision&&initialAuthRevision===myshiftCloudLastAuthRevision&&myshiftCloudUser\?\.id===session\.user\.id/);
  assert.match(personal, /document\.addEventListener\("visibilitychange"/);
});


test("each PWA initializes its application identity before shared Auth and app logic", () => {
  const personalBootstrapAt = personal.indexOf('<script src="./personal-bootstrap.js"></script>');
  const personalRuntimeAt = personal.indexOf('<script src="../shared/runtime.js"></script>');
  const personalLifecycleAt = personal.indexOf('<script src="migration-lifecycle.js"></script>');
  const personalShellAt = personal.indexOf('<script src="./personal-shell.js"></script>');
  assert.ok(personalBootstrapAt >= 0 && personalBootstrapAt < personalRuntimeAt);
  assert.ok(personalRuntimeAt < personalLifecycleAt && personalLifecycleAt < personalShellAt);

  const companyRuntimeAt = company.indexOf('<script src="../shared/runtime.js"></script>');
  const companyBootstrapAt = company.indexOf('<script src="./company-bootstrap.js"></script>');
  const companyInstallerAt = company.indexOf('<script src="./company-pwa-install.js"></script>');
  assert.ok(companyRuntimeAt >= 0 && companyRuntimeAt < companyBootstrapAt);
  assert.ok(companyBootstrapAt < companyInstallerAt);
  assert.match(companyBootstrap, /script\.src="\.\/company\.js"/);
  assert.match(companyBootstrap, /script\.onload=async\(\)=>\{[\s\S]*?MYSHIFT_RUNTIME\.subscribe\(myshiftCompanyApplySession\)[\s\S]*?MYSHIFT_RUNTIME\.initialize\(\)/);

  const centralRuntimeAt = centralHtml.indexOf('<script src="../shared/runtime.js"></script>');
  const centralAppAt = centralHtml.indexOf('<script src="./central.js"></script>');
  const centralInstallerAt = centralHtml.indexOf('<script src="./central-pwa-install.js"></script>');
  assert.ok(centralRuntimeAt >= 0 && centralRuntimeAt < centralAppAt);
  assert.ok(centralAppAt < centralInstallerAt);
});

test("app-specific bootstrap modules do not initialize shared Auth before their entry point is ready", () => {
  assert.doesNotMatch(personalBootstrap, /MYSHIFT_RUNTIME|createClient\s*\(/);
  assert.doesNotMatch(companyBootstrap, /createClient\s*\(|auth\.getSession\s*\(/);
  assert.match(companyBootstrap, /window\.MYSHIFT_RUNTIME\.initialize\(\)/);
  assert.match(central, /window\.MYSHIFT_RUNTIME\.initialize\(\)/);
});

test("shared Auth runtime cannot access application tables, storage, or RPCs while platform administration stays central",()=>{
 assert.doesNotMatch(runtime,/\.from\s*\(|\.rpc\s*\(|\.storage\b|myshift_platform_|organization_members|organization_invitations|organization_projects/);
 for(const rpc of ["myshift_platform_dashboard_stats","myshift_platform_organizations_overview","myshift_platform_users_overview","myshift_is_platform_admin"]){
  assert.ok(central.includes('.rpc("'+rpc+'"'),"Central application must own "+rpc);
  assert.ok(!runtime.includes(rpc),"Shared Auth runtime must not contain "+rpc);
 }
});

test("the obsolete shared Supabase helper cannot reintroduce app authorization or duplicate clients",()=>{
 assert.equal(fs.existsSync(path.join(root,"supabase-runtime.js")),false,"the unreferenced legacy helper must stay removed");
 for(const source of [personal,company,centralHtml,personalBootstrap,companyBootstrap,central]){
  assert.doesNotMatch(source,/supabase-runtime\.js/);
 }
 assert.equal((runtime.match(/createClient\s*\(/g)||[]).length,1);
});


test("all three PWAs use the shared runtime for current Auth revision decisions", () => {
  for (const source of [personal, companyBootstrap, central]) {
    assert.ok(source.includes("isCurrentRevision("));
  }
  assert.ok(runtime.includes("function isCurrentRevision(revision,lastRevision)"));
});

test("shared runtime revision helper accepts only the current safe and non-stale revision", () => {
  const harness = createRuntimeHarness({});
  harness.runtime.getClient();
  harness.window.authCallback("SIGNED_IN", { user: { id: "revision-user" } });
  const revision = harness.runtime.revision;
  assert.equal(harness.runtime.isCurrentRevision(revision, revision - 1), true);
  assert.equal(harness.runtime.isCurrentRevision(revision - 1, revision - 1), false);
  assert.equal(harness.runtime.isCurrentRevision(revision + 1, revision - 1), false);
  assert.equal(harness.runtime.isCurrentRevision(String(revision), revision - 1), false);
  assert.equal(harness.runtime.isCurrentRevision(NaN, revision - 1), false);
});


test("company lazy-loaded workspace and application script remain available offline",()=>{
 assert.match(companyBootstrap,/fetch\("\.\/company-workspace\.html",\{cache:"no-cache"\}\)/);
 assert.match(companyBootstrap,/script\.src="\.\/company\.js"/);
 assert.match(companyBootstrap,/script\.onload=async\(\)=>\{[\s\S]*?MYSHIFT_RUNTIME\.subscribe\(myshiftCompanyApplySession\)[\s\S]*?MYSHIFT_RUNTIME\.initialize\(\)/);
 assert.match(companyBootstrap,/script\.onerror=/);
 const shellStart=companyWorker.indexOf("const APP_SHELL");
 const shellEnd=companyWorker.indexOf("];",shellStart);
 const assets=new Set([...companyWorker.slice(shellStart,shellEnd).matchAll(/"([^"]+)"/g)].map(match=>match[1]));
 assert.ok(assets.has("./company-workspace.html"),"company workspace fragment must be precached");
 assert.ok(assets.has("./company.js"),"dynamically loaded company application must be precached");
});


test("account switching fails closed while shared legacy IndexedDB databases remain active",()=>{
 const archiveStart=personal.indexOf('const sourceNames=["myshift_auto_backups_v1","myshift_job_file_v1"]');
 const archiveDone=personal.indexOf('archived.code!=="owner-archive-persisted-and-verified"');
 const blocked=personal.indexOf("A régi mentési és JOB FILE adatbázisok még közös néven érhetők el.");
 const ownerArchive=personal.indexOf("ownerRoute.storage.setItem(localArchiveKey,localArchivePayload)");
 assert.ok(archiveStart>=0,"legacy shared IndexedDB stores must be detected");
 assert.ok(archiveDone>archiveStart,"the owner archive must be verified before refusing the switch");
 assert.ok(blocked>archiveDone,"the account switch must fail closed after archive verification");
 assert.ok(ownerArchive>blocked,"the account switch must stop before reaching the local owner archive while shared stores remain active");
});

test("account switching archives owner-scoped state without deleting shared legacy keys",()=>{
 const archiveAt=personal.indexOf("const ownerKeys=ownerRoute.storage.listKeys()");
 const payloadAt=personal.indexOf("ownerStorage:ownerState",archiveAt);
 const writeAt=personal.indexOf("ownerRoute.storage.setItem(localArchiveKey,localArchivePayload)",payloadAt);
 const verifyAt=personal.indexOf("ownerRoute.storage.getItem(localArchiveKey)!==localArchivePayload",writeAt);
 assert.ok(archiveAt>=0,"all current owner-scoped keys must be captured before archive creation");
 assert.ok(payloadAt>archiveAt,"the owner archive must include the complete owner storage inventory");
 assert.ok(writeAt>payloadAt,"the archive must be written through the authenticated owner adapter");
 assert.ok(verifyAt>writeAt,"the owner archive write must be read back and verified");
 assert.match(personal,/ownerKeys\.some\(key=>ownerRoute\.storage\.getItem\(key\)!==ownerState\[key\]\)/);
 assert.match(personal,/currentOwnerKeys\.length!==ownerKeys\.length/);
 assert.doesNotMatch(personal,/localStateKeys=\[[^;]*myshift_drive_active_v1/);
 assert.doesNotMatch(personal,/localStateKeys\.forEach\(key=>localStorage\.removeItem/);
});
 
test("company and central browser storage cannot access personal work data stores",()=>{
 assert.match(companyApp,/const savedKey="myshift_ceges_org_"\+myshiftCloudUser\.id/);
 assert.match(companyApp,/const legacySavedKey="myshift_company_org_"\+myshiftCloudUser\.id/);
 assert.doesNotMatch(companyApp,/\bindexedDB\b/);
 assert.doesNotMatch(companyApp,/localStorage\.(?:getItem|setItem|removeItem)\(["'](?:works|drives|projects|settings|myshift_job_file_v1|myshift_auto_backups_v1)["']/);
 assert.doesNotMatch(central,/\b(?:localStorage|sessionStorage|indexedDB)\b/);
 assert.match(personal,/const myshiftCloudOwnerKey="myshift_local_owner_v1"/);
 assert.match(personalCloudSync,/\.eq\("user_id",userId\)/);
 assert.match(personalCloudSync,/\.insert\(\{user_id:userId,data:snapshot/);
});


test("company and central PWAs use separate Supabase Auth storage keys while personal keeps legacy continuity", () => {
  const personalHarness = createRuntimeHarness({}, "myshift-app-sajat");
  personalHarness.runtime.getClient();
  assert.equal(Object.keys(personalHarness.clientOptions).length, 0);
  const companyHarness = createRuntimeHarness({}, "myshift-app-ceges");
  companyHarness.runtime.getClient();
  assert.equal(companyHarness.clientOptions.auth.storageKey, "myshift-company-auth-token");
  assert.equal(companyHarness.clientOptions.auth.persistSession, true);
  assert.equal(companyHarness.clientOptions.auth.autoRefreshToken, true);
  assert.equal(companyHarness.clientOptions.auth.detectSessionInUrl, true);
  const centralHarness = createRuntimeHarness({}, "myshift-app-kozponti");
  centralHarness.runtime.getClient();
  assert.equal(centralHarness.clientOptions.auth.storageKey, "myshift-central-auth-token");
  assert.equal(centralHarness.clientOptions.auth.persistSession, true);
  assert.equal(centralHarness.clientOptions.auth.autoRefreshToken, true);
  assert.equal(centralHarness.clientOptions.auth.detectSessionInUrl, true);
  assert.notEqual(companyHarness.clientOptions.auth.storageKey, centralHarness.clientOptions.auth.storageKey);
});

test("shared Auth runtime refuses to start without exactly one recognized PWA identity", () => {
  const window = { supabase: { createClient: () => { throw new Error("must not create client"); } } };
  const document = { documentElement: { classList: { contains: () => false } } };
  vm.runInNewContext(runtime, { window, document, console });
  assert.throws(() => window.MYSHIFT_RUNTIME.getClient(), /alkalmazástípus nem azonosítható/);
});


test("company and central entry points fail closed before mounting app-specific code under the wrong PWA identity",()=>{
 assert.match(companyBootstrap,/appKinds\.length!==1\|\|appKinds\[0\]!=="myshift-app-ceges"\|\|!window\.MYSHIFT_RUNTIME/);
 assert.ok(companyBootstrap.indexOf("appKinds.length!==1")<companyBootstrap.indexOf('fetch("./company-workspace.html"'));
 assert.match(central,/appKinds\.length!==1\|\|appKinds\[0\]!=="myshift-app-kozponti"\|\|!window\.MYSHIFT_RUNTIME/);
 assert.ok(central.indexOf("appKinds.length!==1")<central.indexOf("window.MYSHIFT_APP_KIND = \"central\""));
});


test("CÉGES and KÖZPONTI invalidate old Service Worker caches when shared Auth persistence changes",()=>{
 assert.match(companyWorker,/const CACHE_VERSION = "v30"/);
 const centralWorker=fs.readFileSync(path.join(root,"..","kozponti","service-worker.js"),"utf8");
 assert.match(centralWorker,/const CACHE_VERSION = "v19"/);
 for(const worker of [companyWorker,centralWorker]) assert.match(worker,/\.\.\/shared\/runtime\.js/);
});
