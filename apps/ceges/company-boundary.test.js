"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = __dirname;
const entry = fs.readFileSync(path.join(root, "index.html"), "utf8");
const workspace = fs.readFileSync(path.join(root, "company-workspace.html"), "utf8");
const moduleSource = fs.readFileSync(path.join(root, "company.js"), "utf8");
const domainUtils = fs.readFileSync(path.join(root, "company-domain-utils.js"), "utf8");
const bootstrap = fs.readFileSync(path.join(root, "company-bootstrap.js"), "utf8");
const personal = fs.readFileSync(path.join(root, "..", "sajat", "index.html"), "utf8");

const ids = new Set(
  [...(entry + "\n" + workspace).matchAll(/\bid=["']([^"']+)["']/g)]
    .map(match => match[1])
);
const declaredFunctions = new Set(
  [...(moduleSource + "\n" + domainUtils).matchAll(/(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g)]
    .map(match => match[1])
);
const globalFunctions = new Set(
  [...moduleSource.matchAll(/window\.([A-Za-z_$][\w$]*)\s*=/g)]
    .map(match => match[1])
);
const inlineHandlers = new Set(
  [...workspace.matchAll(/\bon(?:click|change|input|submit|keydown)\s*=\s*["'][^"']*?\b((?:myshiftCompany|showPage)[A-Za-z0-9_$]*)\s*\(/g)]
    .map(match => match[1])
);
const personalCompanyFunctions = new Set(
  [...personal.matchAll(/\bfunction\s+(myshiftCompany[A-Za-z0-9_$]*)\s*\(/g)]
    .map(match => match[1])
);

test("all inline company handlers resolve in the standalone module", () => {
  const missing = [...inlineHandlers].filter(name =>
    name !== "showPage" && !declaredFunctions.has(name) && !globalFunctions.has(name)
  );
  assert.deepEqual(missing, []);
});

test("company module DOM references exist in the standalone shell", () => {
  const referenced = new Set(
    [...moduleSource.matchAll(/\$\(\s*["']([^"']+)["']\s*\)/g)]
      .map(match => match[1])
  );
  const missing = [...referenced].filter(id => !ids.has(id));
  assert.deepEqual(missing, []);
});

test("SAJÁT entry no longer contains legacy company function declarations", () => {
  assert.deepEqual([...personalCompanyFunctions], []);
  assert.doesNotMatch(personal, /\bmyshiftCompany[A-Za-z0-9_$]*\s*\(/);
});

test("CÉGES mobile navigation closes its expanded group after route selection",()=>{
 assert.match(bootstrap,/function syncMobileActiveGroup\(page,expandActiveGroup=true,closeGroups=false\)/);
 assert.match(bootstrap,/const shouldOpen=expandActiveGroup&&active/);
 assert.match(bootstrap,/syncMobileActiveGroup\(pageButton\.dataset\.page,!mobile,mobile\)/);
 assert.match(bootstrap,/function showPage\(page\)[\s\S]*?syncMobileActiveGroup\(page,!mobile,mobile\)/);
});
test("CÉGES pages use the shared page-description slot and unified design layer",()=>{
 assert.ok(entry.includes("./company-design-system.css"));
  assert.ok(entry.includes("./company-premium-pages.css"));
   assert.ok(entry.includes("./company-enterprise-dashboard.css?v=56"));
  assert.ok(!entry.includes("company-enterprise-final.css"));
  assert.ok(!entry.includes("company-premium-identity.css"));
  assert.ok(!entry.includes("company-premium-experience.css"));
  assert.ok(!entry.includes("company-premium-layout.css"));
  assert.ok(!entry.includes("company-premium-command.css"));
  assert.ok(!entry.includes("company-enterprise-system.css"));
  assert.ok(!entry.includes("company-enterprise-overhaul.css"));
 assert.ok(workspace.includes('id="companyWorkspacePageDescription"'));
 assert.match(moduleSource,/companyWorkspacePageDescription/);
 const design=fs.readFileSync(path.join(root,"company-design-system.css"),"utf8");
 assert.match(design,/company-workspace-page-description/);
  const premiumPages=fs.readFileSync(path.join(root,"company-premium-pages.css"),"utf8");
  assert.match(premiumPages,/company-calendar-month-panel/);
  assert.match(premiumPages,/company-project-map-layout/);
  assert.match(premiumPages,/company-members-list/);
  assert.match(premiumPages,/company-notification-list/);
  assert.match(premiumPages,/company-jobfile-workspace/);
 assert.match(design,/timeline-page-head/);
 assert.match(design,/company-employee-home-card/);
 const finalDesign=fs.readFileSync(path.join(root,"company-enterprise-final.css"),"utf8");
 const dashboardDesign=fs.readFileSync(path.join(root,"company-enterprise-dashboard.css"),"utf8");
 assert.ok(dashboardDesign.includes("--ce-shell-width:174px"));
 assert.ok(dashboardDesign.includes("CÉGES") || dashboardDesign.includes("MYSHIFT"));
 assert.ok(dashboardDesign.includes("body.myshift-company-active nav.glass-nav"));
 assert.match(dashboardDesign,/company-shell-header/);
 assert.match(dashboardDesign,/company-home-hero/);
});
test("company bootstrap does not retain the removed empty workspace-switcher stub", () => {
  assert.doesNotMatch(bootstrap, /function\s+myshiftCloseWorkspaceSwitcher\s*\(/);
});

test("company module does not reference the removed personal workspace switcher", () => {
  assert.doesNotMatch(moduleSource, /workspaceSwitcherDialog|myshiftCloseWorkspaceSwitcher/);
});

test("shared invitation and membership policies load before company capabilities and bootstrap", () => {
  const policy = fs.readFileSync(path.join(root, "company-permissions.js"), "utf8");
  const invitationAt = entry.indexOf("../shared/company-invitation-utils.js");
  const membershipAt = entry.indexOf("../shared/company-membership-policy.js");
  const permissionsAt = entry.indexOf("./company-permissions.js");
  const bootstrapAt = entry.indexOf("./company-bootstrap.js");
  const worker = fs.readFileSync(path.join(root, "service-worker.js"), "utf8");
  assert.ok(invitationAt >= 0 && membershipAt > invitationAt);
  assert.ok(permissionsAt > membershipAt && bootstrapAt > permissionsAt);
  assert.ok(worker.includes("../shared/company-invitation-utils.js"));
  assert.ok(worker.includes("../shared/company-membership-policy.js"));
  assert.ok(policy.includes("MYSHIFT_COMPANY_MEMBERSHIP_POLICY"));
  assert.ok(policy.includes("MYSHIFT_COMPANY_INVITATION_UTILS"));
  assert.ok(policy.includes("myshiftCompanyResolveCapabilities"));
  assert.ok(moduleSource.includes("myshiftCompanyGetCapabilities"));
});

test("company report calculations load before bootstrap and are reused by payroll UI and CSV", () => {
  const reportUtils = fs.readFileSync(path.join(root, "company-report-utils.js"), "utf8");
  assert.ok(entry.includes("./company-report-utils.js"));
  assert.ok(entry.indexOf("./company-report-utils.js") < entry.indexOf("./company-bootstrap.js"));
  assert.ok(reportUtils.includes("myshiftCompanyCalculatePayroll"));
  assert.match(moduleSource, /myshiftCompanyCalculatePayroll\(\{/);
  assert.match(moduleSource, /clampAdjustments:true,clampSettings:true/);
});

test("daily, yearly and statistics reports share the isolated aggregate module", () => {
  const aggregateModule = fs.readFileSync(path.join(root, "company-report-aggregates.js"), "utf8");
  assert.ok(entry.includes("./company-report-aggregates.js"));
  assert.ok(entry.indexOf("./company-report-aggregates.js") < entry.indexOf("./company-bootstrap.js"));
  assert.ok(aggregateModule.includes("myshiftCompanySummarizeWorkEntries"));
  assert.match(moduleSource, /myshiftCompanySummarizeWorkEntries\(rows,myshiftCompanyCategoryToDb,mins\)/);
  assert.match(moduleSource, /report\.byMonthWork/);
  assert.match(moduleSource, /report\.byMember/);
  assert.match(moduleSource, /report\.byProject/);
});

test("standalone company entry loads the shared runtime and its own module", () => {
  assert.match(entry, /\.\.\/shared\/runtime\.js/);
  assert.match(entry, /\.\.\/shared\/dom\.js/);
  assert.match(entry, /\.\/company-bootstrap\.js/);
  assert.match(bootstrap, /script\.src="\.\/company\.js"/);
  assert.match(bootstrap, /MYSHIFT_RUNTIME\.subscribe\(myshiftCompanyApplySession\)/);
});

test("company async cleanup cannot unlock or reset controls owned by a newer workspace", () => {
  assert.match(moduleSource, /let myshiftCompanyAccessCheckGeneration=0;/);
  assert.match(moduleSource, /if\(accessCheckGeneration===myshiftCompanyAccessCheckGeneration\)myshiftCompanyAccessCheckRunning=false;/);
  assert.match(moduleSource, /let myshiftCompanyAcceptGeneration=0;/);
  assert.match(moduleSource, /if\(acceptGeneration===myshiftCompanyAcceptGeneration\)myshiftCompanyAcceptInFlight=false;/);
  const approvalStart = moduleSource.indexOf("async function myshiftCompanySetWorkApprovalRequired(");
  const approvalEnd = moduleSource.indexOf("\nlet myshiftCompanyAuditAccess", approvalStart);
  const approvalBody = moduleSource.slice(approvalStart, approvalEnd);
  assert.match(approvalBody, /finally\{\s*if\(isCurrent\(\)\)control\.disabled=false;/);
  const workStart = moduleSource.indexOf("async function myshiftCompanySaveWorkEntry(");
  const workEnd = moduleSource.indexOf("\nasync function myshiftCompanyLoadWorkEntries", workStart);
  const workBody = moduleSource.slice(workStart, workEnd);
  assert.match(workBody, /finally\{if\(isCurrent\(\)&&button\)/);
  const scheduleStart = moduleSource.indexOf("async function myshiftCompanySaveSchedule(");
  const scheduleEnd = moduleSource.indexOf("\nasync function myshiftCompanyDeleteSchedule", scheduleStart);
  const scheduleBody = moduleSource.slice(scheduleStart, scheduleEnd);
  assert.match(scheduleBody, /finally\{if\(isCurrent\(\)&&button\)button\.disabled=false;/);
});

test("company workspace creation cannot continue or report errors in a newer Auth session", () => {
  const start = moduleSource.indexOf("async function myshiftCreateCompanyWorkspace(");
  const next = moduleSource.indexOf("\nasync function ", start + 10);
  const body = moduleSource.slice(start, next < 0 ? undefined : next);
  assert.match(body, /const userId=myshiftCloudUser\.id;/);
  assert.match(body, /const authRevision=window\.MYSHIFT_RUNTIME\?\.revision;/);
  assert.match(body, /const isCurrent=\(\)=>myshiftCloudUser\?\.id===userId&&window\.MYSHIFT_RUNTIME\?\.user\?\.id===userId&&window\.MYSHIFT_RUNTIME\?\.isCurrentRevision\(authRevision,authRevision\)===true;/);
  assert.match(body, /if\(!isCurrent\(\)\)return;[\s\S]*?await myshiftSupabase\.rpc\("myshift_create_initial_organization"/);
  assert.match(body, /await myshiftSupabase\.rpc\("myshift_create_initial_organization"[\s\S]*?if\(!isCurrent\(\)\)return;/);
  assert.match(body, /catch\(error\)\{\s*if\(!isCurrent\(\)\)return;/);
  assert.match(body, /finally\{\s*if\(isCurrent\(\)&&button\)/);
});

test("company selected organization uses its own namespace and preserves legacy fallback", () => {
  assert.match(moduleSource, /myshift_ceges_org_/);
  assert.match(moduleSource, /myshift_company_org_/);
  assert.ok(moduleSource.includes("localStorage.getItem(legacySavedKey)"));
  assert.ok(moduleSource.includes("localStorage.setItem(savedKey,legacySaved)"));
  assert.ok(moduleSource.includes('localStorage.setItem("myshift_ceges_org_"+myshiftCloudUser.id,organizationId)'));
  assert.ok(!moduleSource.includes("localStorage.removeItem(legacySavedKey)"));
});

test("personal app no longer writes the company organization preference", () => {
  assert.doesNotMatch(personal, /localStorage\.setItem\(\s*["']myshift_company_org_/);
});

test("company local storage is limited to the user-scoped organization preference", () => {
  const storageKeys = [...moduleSource.matchAll(/localStorage\.(?:getItem|setItem|removeItem)\(\s*(?:savedKey|legacySavedKey|["\x27]([^"\x27]+)["\x27])/g)]
    .map(match => match[1] || "user-scoped organization preference");
  assert.ok(storageKeys.length > 0);
  assert.doesNotMatch(moduleSource, /localStorage\.(?:getItem|setItem|removeItem)\(\s*["\x27](?:works|drives|projects|settings|myshift_garage_vehicles_v1|myshift_local_owner_v1|myshift_cloud_baseline_v1)["\x27]/);
  assert.doesNotMatch(moduleSource, /indexedDB\.(?:open|deleteDatabase)\s*\(/);
});

test("company organization changes invalidate stale in-flight workspace work", () => {
  assert.match(moduleSource, /let myshiftCompanyWorkspaceGeneration=0;/);
  assert.match(moduleSource, /function myshiftCompanyIsCurrentWorkspace\(generation,organizationId,userId,authRevision\)/);
  assert.match(moduleSource, /generation===myshiftCompanyWorkspaceGeneration/);
  assert.match(moduleSource, /window\.MYSHIFT_RUNTIME\?\.user\?\.id===userId/);
  assert.match(moduleSource, /window\.MYSHIFT_RUNTIME\?\.isCurrentRevision\(authRevision,authRevision\)===true/);
  assert.match(moduleSource, /const workspaceGeneration=\+\+myshiftCompanyWorkspaceGeneration/);
  assert.match(moduleSource, /if\(!await myshiftCompanyVerifyActiveAccess\(workspaceGeneration\)\|\|!isCurrent\(\)\)return false;/);
});

test("company access verification cannot revoke a newer selected organization", () => {
  assert.match(moduleSource, /async function myshiftCompanyVerifyActiveAccess\(expectedGeneration=myshiftCompanyWorkspaceGeneration\)/);
  assert.match(moduleSource, /if\(!myshiftCompanyIsCurrentWorkspace\(expectedGeneration,organizationId,userId,authRevision\)\)return false;/);
  assert.match(moduleSource, /if\(!isCurrent\(\)\)return;/);
});

test("saved company organization is a preference and is revalidated against active membership", () => {
  assert.ok(moduleSource.includes("myshiftCompanyMemberships.some(item=>item.organization_id===preferredOrganizationId)"));
  assert.match(moduleSource, /async function myshiftCompanyVerifyActiveAccess\(/);
  assert.match(moduleSource, /organization_members/);
});

test("new company bootstrap supersedes an older in-flight bootstrap", () => {
  assert.match(moduleSource, /async function myshiftCompanyBootstrap\(preferredOrganizationId=""\)\{\s*\/\/ Az új bootstrap mindig felülírja/);
  assert.match(moduleSource, /const sessionGeneration=\+\+myshiftCompanySessionGeneration;\s*const bootstrapAuthRevision=window\.MYSHIFT_RUNTIME\?\.revision;\s*myshiftCompanyBootstrapRunning=true;/);
  assert.doesNotMatch(moduleSource, /async function myshiftCompanyBootstrap\(preferredOrganizationId=""\)\{\s*if\(myshiftCompanyBootstrapRunning\)return;/);
});

test("late audit-log responses cannot render into a different company workspace", () => {
  assert.match(moduleSource, /async function myshiftCompanyLoadAudit\(organizationId\)\{[\s\S]*?const workspaceGeneration=myshiftCompanyWorkspaceGeneration;/);
  assert.match(moduleSource, /const isCurrent=\(\)=>myshiftCompanyIsCurrentWorkspace\(workspaceGeneration,organizationId,userId,authRevision\);/);
  assert.match(moduleSource, /const \{data,error\}=await myshiftSupabase\.from\("organization_audit_log"\)[\s\S]*?if\(!isCurrent\(\)\)return;/);
});

for (const loaderName of [
  "myshiftCompanyLoadWorkEntries",
  "myshiftCompanyLoadCalendar",
  "myshiftCompanyLoadMembers",
  "myshiftCompanyLoadCalendarMembers",
  "myshiftCompanyLoadWorkEntryProjects"
]) {
  test(loaderName + " rejects stale organization and session responses", () => {
    const start = moduleSource.indexOf("async function " + loaderName + "(");
    assert.notEqual(start, -1, "loader must exist");
    const next = moduleSource.indexOf("\nasync function ", start + 10);
    const body = moduleSource.slice(start, next < 0 ? undefined : next);
    assert.match(body, /const workspaceGeneration=myshiftCompanyWorkspaceGeneration;/);
    assert.match(body, /const isCurrent=\(\)=>myshiftCompanyIsCurrentWorkspace\(workspaceGeneration,organizationId,userId,authRevision\);/);
    assert.match(body, /if\(!isCurrent\(\)\)return;/);
  });
}

for (const loaderName of [
  "myshiftCompanyLoadWorkGroups",
  "myshiftCompanyLoadProjects",
  "myshiftCompanyLoadTimeline"
]) {
  test(loaderName + " cannot render stale workspace results", () => {
    const start = moduleSource.indexOf("async function " + loaderName + "(");
    assert.notEqual(start, -1, "loader must exist");
    const next = moduleSource.indexOf("\nasync function ", start + 10);
    const body = moduleSource.slice(start, next < 0 ? undefined : next);
    assert.match(body, /const workspaceGeneration=myshiftCompanyWorkspaceGeneration/);
    assert.match(body, /const isCurrent=\(\)=>myshiftCompanyIsCurrentWorkspace/);
    assert.match(body, /if\(!isCurrent\(\)\)return;/);
  });
}

for (const loaderName of [
  "myshiftCompanyLoadDailyReport",
  "myshiftCompanyLoadStatistics",
  "myshiftCompanyLoadYearlyReport",
  "myshiftCompanyLoadMonthlyReport",
  "myshiftCompanyLoadPayrollReport",
  "myshiftCompanyLoadMyPayroll",
  "myshiftCompanyLoadNotifications",
  "myshiftCompanyLoadInspectionExpiryDashboard"
]) {
  test(loaderName + " rejects stale workspace results after asynchronous reads", () => {
    const start = moduleSource.indexOf("async function " + loaderName + "(");
    assert.notEqual(start, -1, "loader must exist");
    const next = moduleSource.indexOf("\nasync function ", start + 10);
    const body = moduleSource.slice(start, next < 0 ? undefined : next);
    assert.match(body, /const workspaceGeneration=myshiftCompanyWorkspaceGeneration/);
    assert.match(body, /const isCurrent=\(\)=>myshiftCompanyIsCurrentWorkspace/);
    assert.match(body, /if\(!isCurrent\(\)\)return;/);
    assert.match(body, /await[\s\S]*?if\(!isCurrent\(\)\)return;/);
  });
}

for (const loaderName of [
  "myshiftCompanyLoadVehicles",
  "myshiftCompanyLoadVehicleHistory",
  "myshiftCompanyLoadEmployeeProfile",
  "myshiftCompanyLoadSchedule",
  "myshiftCompanyJobFileLoad",
  "myshiftCompanyJobFileLoadData",
  "myshiftCompanyVaultLoad"
]) {
  test(loaderName + " rejects stale company workspace responses", () => {
    const start = moduleSource.indexOf("async function " + loaderName + "(");
    assert.notEqual(start, -1, "loader must exist");
    const next = moduleSource.indexOf("\nasync function ", start + 10);
    const body = moduleSource.slice(start, next < 0 ? undefined : next);
    assert.match(body, /const workspaceGeneration=myshiftCompanyWorkspaceGeneration/);
    assert.match(body, /const isCurrent=\(\)=>myshiftCompanyIsCurrentWorkspace/);
    assert.match(body, /await[\s\S]*?if\(!isCurrent\(\)\)return;/);
  });
}

for (const mutationName of [
  "myshiftCompanySaveVehicle",
  "myshiftCompanyToggleVehicle",
  "myshiftCompanyDeleteVehicle",
  "myshiftCompanySaveSchedule",
  "myshiftCompanyDeleteSchedule",
  "myshiftCompanySaveDrive",
  "myshiftCompanyDeleteDrive"
]) {
  test(mutationName + " stops stale company workspace mutations", () => {
    const start = moduleSource.indexOf("async function " + mutationName + "(");
    assert.notEqual(start, -1, "mutation must exist");
    const next = moduleSource.indexOf("\nasync function ", start + 10);
    const body = moduleSource.slice(start, next < 0 ? undefined : next);
    assert.match(body, /const workspaceGeneration=myshiftCompanyWorkspaceGeneration/);
    assert.match(body, /const isCurrent=\(\)=>myshiftCompanyIsCurrentWorkspace/);
    assert.match(body, /if\(!isCurrent\(\)\)return;/);
    assert.match(body, /await[\s\S]*?if\(!isCurrent\(\)\)return;/);
  });
}

for (const mutationName of [
  "myshiftCompanyJobFileAddFolder",
  "myshiftCompanyJobFileDeleteFolder",
  "myshiftCompanyJobFileAddNote",
  "myshiftCompanyJobFileUpload",
  "myshiftCompanyJobFileEditNote",
  "myshiftCompanyJobFileDelete"
]) {
  test(mutationName + " rejects stale company workspace mutations", () => {
    const start = moduleSource.indexOf("async function " + mutationName + "(");
    assert.notEqual(start, -1, "document mutation must exist");
    const next = moduleSource.indexOf("\nasync function ", start + 10);
    const body = moduleSource.slice(start, next < 0 ? undefined : next);
    assert.match(body, /const workspaceGeneration=myshiftCompanyWorkspaceGeneration/);
    assert.match(body, /const isCurrent=\(\)=>myshiftCompanyIsCurrentWorkspace/);
    assert.match(body, /if\(!isCurrent\(\)\)return;/);
    assert.match(body, /await[\s\S]*?if\(!isCurrent\(\)\)return;/);
    assert.match(body, /catch\(error\)\{if\(!isCurrent\(\)\)return;/);
  });
}

for (const mutationName of ["myshiftCompanyVaultPreview","myshiftCompanyVaultDownload","myshiftCompanySendInvite","myshiftCompanyUpdateMember","myshiftCompanyCreateWorkGroup","myshiftCompanyAssignWorkGroup","myshiftCompanyRenameWorkGroup","myshiftCompanyDeleteWorkGroup"]) {
  test(mutationName + " ignores stale company workspace responses", () => {
    const start = moduleSource.indexOf("async function " + mutationName + "(");
    assert.notEqual(start, -1, "company action must exist");
    const next = moduleSource.indexOf("\nasync function ", start + 10);
    const body = moduleSource.slice(start, next < 0 ? undefined : next);
    assert.match(body, /const workspaceGeneration=myshiftCompanyWorkspaceGeneration/);
    assert.match(body, /const isCurrent=\(\)=>myshiftCompanyIsCurrentWorkspace/);
    assert.match(body, /if\(!isCurrent\(\)\)return;/);
    assert.match(body, /catch\(error\)\{if\(!isCurrent\(\)\)return;/);
    assert.match(body, /await[\s\S]*?if\(!isCurrent\(\)\)return;/);
  });
}

for (const mutationName of ["myshiftCompanyProjectCreate","myshiftCompanyProjectSave","myshiftCompanyProjectSetStatus","myshiftCompanyProjectDelete","myshiftCompanyProjectAddMember","myshiftCompanyProjectRemoveMember","myshiftCompanySavePayrollMember","myshiftCompanyProjectSaveLocation"]) {
  test(mutationName + " ignores stale company workspace responses", () => {
    const start = moduleSource.indexOf("async function " + mutationName + "(");
    assert.notEqual(start, -1, "company mutation must exist");
    const next = moduleSource.indexOf("\nasync function ", start + 10);
    const body = moduleSource.slice(start, next < 0 ? undefined : next);
    assert.match(body, /const workspaceGeneration=myshiftCompanyWorkspaceGeneration/);
    assert.match(body, /const isCurrent=\(\)=>myshiftCompanyIsCurrentWorkspace/);
    assert.match(body, /if\(!isCurrent\(\)\)return;/);
    if (/catch\(error\)/.test(body)) assert.match(body, /catch\(error\)\{if\(!isCurrent\(\)\)return;/);
    assert.match(body, /await[\s\S]*?if\(!isCurrent\(\)\)return;/);
  });
}

for (const guardedAction of ["myshiftCompanyLoadEmployeeProfile","myshiftCompanyAcceptPendingInvite"]) {
  test(guardedAction + " rejects stale company workspace responses", () => {
    const start = moduleSource.indexOf("async function " + guardedAction + "(");
    assert.notEqual(start, -1, "company action must exist");
    const next = moduleSource.indexOf("\nasync function ", start + 10);
    const body = moduleSource.slice(start, next < 0 ? undefined : next);
    assert.match(body, /const workspaceGeneration=myshiftCompanyWorkspaceGeneration/);
    assert.match(body, /const isCurrent=\(\)=>myshiftCompanyIsCurrentWorkspace/);
    assert.match(body, /if\(!isCurrent\(\)\)return;/);
    assert.match(body, /await[\s\S]*?if\(!isCurrent\(\)\)return;/);
    if (/catch\(error\)/.test(body)) assert.match(body, /catch\(error\)\{if\(!isCurrent\(\)\)return;/);
  });
}
test("employee profile handles request errors only inside the error branch", () => {
  const start = moduleSource.indexOf("async function myshiftCompanyLoadEmployeeProfile(");
  const next = moduleSource.indexOf("\nasync function ", start + 10);
  const body = moduleSource.slice(start, next < 0 ? undefined : next);
  assert.match(body, /if\(!isCurrent\(\)\)return;\s*if\(workResult\.error\|\|driveResult\.error\)\{/);
  assert.match(body, /\.eq\("organization_id",organizationId\)/);
});

for (const guardedAction of ["myshiftCompanySetWorkApprovalRequired","myshiftCompanyRevokeInvitation","myshiftCompanySetOwnerCapability","myshiftCompanySaveWorkEntry","myshiftCompanyReviewWorkEntry","myshiftCompanyEditWorkEntry","myshiftCompanyRequestEntryEdit","myshiftCompanyReviewEditRequest","myshiftCompanyMarkNotificationRead","myshiftCompanyMarkAllNotificationsRead","myshiftCompanyDeleteNotification","myshiftCompanyDeleteReadNotifications"]) {
  test(guardedAction + " rejects stale company workspace responses", () => {
    const start = moduleSource.indexOf("async function " + guardedAction + "(");
    assert.notEqual(start, -1, "company action must exist");
    const next = moduleSource.indexOf("\nasync function ", start + 10);
    const body = moduleSource.slice(start, next < 0 ? undefined : next);
    assert.match(body, /const workspaceGeneration=myshiftCompanyWorkspaceGeneration/);
    assert.match(body, /const isCurrent=\(\)=>myshiftCompanyIsCurrentWorkspace/);
    assert.match(body, /if\(!isCurrent\(\)\)return;/);
    assert.match(body, /await[\s\S]*?if\(!isCurrent\(\)\)return;/);
    if (/catch\(error\)/.test(body)) assert.match(body, /catch\(error\)\{if\(!isCurrent\(\)\)return;/);
  });
}
test("company work-entry create and edit writes remain bound to the captured organization and employee",()=>{
  const saveStart=moduleSource.indexOf("async function myshiftCompanySaveWorkEntry(");
  const saveEnd=moduleSource.indexOf("\nasync function ",saveStart+10);
  const save=moduleSource.slice(saveStart,saveEnd);
  assert.match(save,/organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser\?\.id/);
  assert.match(save,/const payload=\{organization_id:organizationId,user_id:sessionUserId,created_by:sessionUserId/);
  assert.match(save,/from\("organization_work_entries"\)\.insert\(payload\)/);
  assert.match(save,/\.eq\("organization_id",organizationId\)\.eq\("user_id",sessionUserId\)\.eq\("work_date",date\)/);
  const editStart=moduleSource.indexOf("async function myshiftCompanyEditWorkEntry(");
  const editEnd=moduleSource.indexOf("\nasync function ",editStart+10);
  const edit=moduleSource.slice(editStart,editEnd);
  assert.match(edit,/\.eq\("id",entryId\)\.eq\("organization_id",organizationId\)/);
  assert.match(edit,/\.update\(updatePayload\)\.eq\("id",entryId\)\.eq\("organization_id",organizationId\)/);
  assert.match(edit,/entry\.user_id!==myshiftCloudUser\?\.id/);
});

test("company work-entry form prevents native submit before checking workspace generation", () => {
  const start = moduleSource.indexOf("async function myshiftCompanySaveWorkEntry(");
  const next = moduleSource.indexOf("\nasync function ", start + 10);
  const body = moduleSource.slice(start, next < 0 ? undefined : next);
  assert.ok(body.indexOf("event?.preventDefault();") < body.indexOf("if(!isCurrent())return;"));
});

test("company work-entry and edit responses are checked before handling server errors", () => {
  for (const action of ["myshiftCompanySaveWorkEntry", "myshiftCompanyEditWorkEntry"]) {
    const start = moduleSource.indexOf("async function " + action + "(");
    const next = moduleSource.indexOf("\nasync function ", start + 10);
    const body = moduleSource.slice(start, next < 0 ? undefined : next);
    assert.match(body, /const \{error\}=await myshiftSupabase\.from\("organization_work_entries"\)\.(?:insert|update)/);
    assert.match(body, /const \{error\}=await myshiftSupabase\.from\("organization_work_entries"\)[\s\S]*?if\(!isCurrent\(\)\)return;\s*if\(error\)/);
  }
});

test("GPS drive start binds a new session to its originating company workspace", () => {
  const start = moduleSource.indexOf("async function myshiftCompanyStartGpsDrive(");
  const next = moduleSource.indexOf("\nasync function ", start + 10);
  const body = moduleSource.slice(start, next < 0 ? undefined : next);
  assert.match(body, /const audit=\{generation:myshiftCompanyWorkspaceGeneration,organizationId:myshiftCompanyOrganizationId,userId:myshiftCloudUser\?\.id/);
  assert.match(body, /organization_id:audit\.organizationId,user_id:audit\.userId,created_by:audit\.userId/);
  assert.match(body, /if\(!isCurrent\(\)\)return;if\(error\)throw error/);
  assert.match(body, /myshiftCompanyGpsPersistPoint\(pos,audit\)/);
});
test("company drive list discards delayed results after workspace or Auth changes", () => {
  const start = moduleSource.indexOf("async function myshiftCompanyLoadDrives(");
  const next = moduleSource.indexOf("\nfunction myshiftCompanyRenderDriveCalendar", start);
  const body = moduleSource.slice(start, next);
  assert.match(body, /const audit=\{generation:myshiftCompanyWorkspaceGeneration,organizationId:myshiftCompanyOrganizationId,userId:myshiftCloudUser\?\.id,authRevision:window\.MYSHIFT_RUNTIME\?\.revision\}/);
  assert.match(body, /const isCurrent=\(\)=>myshiftCompanyIsCurrentWorkspace\(audit\.generation,audit\.organizationId,audit\.userId,audit\.authRevision\)/);
  assert.match(body, /\.eq\("organization_id",audit\.organizationId\)/);
  assert.match(body, /await myshiftFetchAllRows\([\s\S]*?if\(!isCurrent\(\)\)return;/);
  assert.match(body, /await myshiftSupabase\.from\("organization_projects"\)[\s\S]*?if\(!isCurrent\(\)\)return;/);
  assert.doesNotMatch(body, /\.eq\("organization_id",myshiftCompanyOrganizationId\)/);
});

test("GPS restore keeps every delayed recovery and point read inside its originating workspace", () => {
  const start = moduleSource.indexOf("async function myshiftCompanyGpsRestore(");
  const next = moduleSource.indexOf("\nasync function ", start + 10);
  const body = moduleSource.slice(start, next < 0 ? undefined : next);
  assert.match(body, /const audit=\{generation:myshiftCompanyWorkspaceGeneration,organizationId:myshiftCompanyOrganizationId,userId:myshiftCloudUser\.id,authRevision:window\.MYSHIFT_RUNTIME\?\.revision\}/);
  assert.match(body, /\.eq\("organization_id",audit\.organizationId\)\.eq\("user_id",audit\.userId\)/);
  assert.match(body, /myshiftCompanyGpsFinalizeDrive\(pending,audit\)/);
  assert.match(body, /myshiftCompanyGpsLoadPoints\(data\.id,audit\)/);
  assert.match(body, /myshiftCompanyGpsLoadPoints\(failedPending\.id,audit\)/);
  assert.match(body, /catch\(error\)\{\s*if\(!isCurrent\(\)\)return;/);
  const pointsStart = moduleSource.indexOf("async function myshiftCompanyGpsLoadPoints(");
  const pointsEnd = moduleSource.indexOf("\nasync function ", pointsStart + 10);
  const points = moduleSource.slice(pointsStart, pointsEnd < 0 ? undefined : pointsEnd);
  assert.match(points, /await myshiftFetchAllRows\([\s\S]*?if\(audit&&!myshiftCompanyIsCurrentWorkspace/);
});

test("GPS point persistence checks the originating workspace before and after insert", () => {
  const start = moduleSource.indexOf("async function myshiftCompanyGpsPersistPoint(");
  const next = moduleSource.indexOf("\nasync function ", start + 10);
  const body = moduleSource.slice(start, next < 0 ? undefined : next);
  assert.match(body, /myshiftCompanyIsCurrentWorkspace\(audit\.generation,audit\.organizationId,audit\.userId,audit\.authRevision\)/);
  assert.match(body, /organization_id:audit\.organizationId,user_id:audit\.userId/);
  assert.match(body, /await myshiftSupabase\.from\("organization_drive_gps_points"\)[\s\S]*?if\(!myshiftCompanyIsCurrentWorkspace/);
});
test("GPS stop clears the captured audit after a completed session without points", () => {
  const start = moduleSource.indexOf("async function myshiftCompanyStopGpsDrive(");
  const next = moduleSource.indexOf("\n\n/* MYSHIFT Céges", start);
  const body = moduleSource.slice(start, next < 0 ? undefined : next);
  assert.match(body, /if\(!session\.drive_record_pending\)\{[\s\S]*?myshiftCompanyGpsWorkspaceAudit=null;/);
  assert.match(body, /myshiftCompanyGpsWorkspaceAudit=null;[\s\S]*?await myshiftCompanyLoadDrives\(\);if\(!isCurrent\(\)\)return;/);
  assert.match(body, /if\(cancelled\)\{[\s\S]*?myshiftCompanyGpsWorkspaceAudit=null;/);
});

test("GPS stop updates only the originating organization session", () => {
  const start = moduleSource.indexOf("async function myshiftCompanyStopGpsDrive(");
  const next = moduleSource.indexOf("\nasync function ", start + 10);
  const body = moduleSource.slice(start, next < 0 ? undefined : next);
  assert.match(body, /const audit=myshiftCompanyGpsWorkspaceAudit/);
  assert.match(body, /if\(!isCurrent\(\)\)return/);
  assert.match(body, /\.eq\("id",session\.id\)\.eq\("organization_id",audit\.organizationId\)\.eq\("user_id",audit\.userId\)/);
  assert.match(body, /myshiftCompanyGpsFinalizeDrive\(session,audit\)/);
});
test("GPS finalization rejects a stale workspace before and after its RPC", () => {
  const start = moduleSource.indexOf("async function myshiftCompanyGpsFinalizeDrive(");
  const next = moduleSource.indexOf("\nasync function ", start + 10);
  const body = moduleSource.slice(start, next < 0 ? undefined : next);
  assert.match(body, /if\(!audit\|\|!myshiftCompanyIsCurrentWorkspace/);
  assert.match(body, /await myshiftSupabase\.rpc\("myshift_company_finalize_gps_drive"/);
  assert.match(body, /if\(!myshiftCompanyIsCurrentWorkspace\(audit\.generation,audit\.organizationId,audit\.userId,audit\.authRevision\)\)return;if\(error\)/);
});
test("vehicle inspection notifications stay within the captured company workspace", () => {
  const start = moduleSource.indexOf("async function myshiftCompanyCheckInspectionAlerts(");
  const next = moduleSource.indexOf("\nasync function ", start + 10);
  const body = moduleSource.slice(start, next < 0 ? undefined : next);
  assert.match(body, /const audit=\{generation:myshiftCompanyWorkspaceGeneration,organizationId:myshiftCompanyOrganizationId/);
  assert.match(body, /\.eq\("organization_id",org\)/);
  assert.match(body, /await myshiftSupabase\.rpc\("myshift_company_create_notifications"/);
  assert.match(body, /if\(!isCurrent\(\)\)return;await myshiftCompanyRefreshNotificationBadge\(\)/);
});

test("CÉGES shell stylesheets preserve both original cascade positions and offline availability",()=>{
 const baseLink=entry.indexOf('<link rel="stylesheet" href="./company-base.css">');
 const shellLink=entry.indexOf('<link rel="stylesheet" href="./company-shell.css">');
 assert.ok(baseLink>=0&&shellLink>baseLink,"both stylesheets must preserve source order");
 assert.doesNotMatch(entry,/<style\s*>/i);
 const base=fs.readFileSync(path.join(root,"company-base.css"),"utf8");
 const shell=fs.readFileSync(path.join(root,"company-shell.css"),"utf8");
 const worker=fs.readFileSync(path.join(root,"service-worker.js"),"utf8");
 assert.match(base,/:root\s*\{/);
 assert.match(shell,/:root\s*\{/);
 assert.match(base,/company-app-header/);
 assert.match(shell,/company-shell-main/);
 assert.match(shell,/position:fixed!important;top:0!important;left:174px!important;right:0!important/);
 assert.match(shell,/margin:76px 0 0 174px!important/);
  assert.match(shell,/safe-area-inset-top/);
 assert.match(worker,/"\.\/company-base\.css"/);
 assert.match(worker,/"\.\/company-shell\.css"/);
 assert.match(worker,/"\.\/company-design-system\.css"/);
  assert.match(worker,/"\.\/company-premium-layout\.css"/);
 assert.match(worker,/CACHE_VERSION\s*=\s*"v62"/);
});

test("CÉGES dashboard module is app-scoped, precached, and uses organization-scoped live data",()=>{
 const dashboard=fs.readFileSync(path.join(root,"company-dashboard.js"),"utf8");
 const worker=fs.readFileSync(path.join(root,"service-worker.js"),"utf8");
 const entry=fs.readFileSync(path.join(root,"index.html"),"utf8");
 assert.ok(worker.includes('"./company-dashboard.js"'));
 assert.ok(entry.includes('company-approved-dashboard.css?v=58'));
 assert.match(dashboard,/from\("organization_members"\)/);
 assert.match(dashboard,/from\("organization_vehicles"\)/);
 assert.match(dashboard,/from\("organization_projects"\)/);
 assert.match(dashboard,/from\("organization_work_entries"\)/);
 assert.match(dashboard,/from\("organization_notifications"\)/);
 assert.match(dashboard,/\.eq\("organization_id",org\)/);
 assert.ok(dashboard.includes("ceDashMemberCount"));
});
 
test("CÉGES PWA service worker installation is isolated from the application bootstrap",()=>{
 const installer=fs.readFileSync(path.join(root,"company-pwa-install.js"),"utf8");
 const worker=fs.readFileSync(path.join(root,"service-worker.js"),"utf8");
 assert.ok(entry.includes('<script src="./company-bootstrap.js"></script>'));
 assert.ok(entry.includes('<script src="./company-pwa-install.js"></script>'));
 assert.ok(entry.indexOf('<script src="./company-bootstrap.js"></script>')<entry.indexOf('<script src="./company-pwa-install.js"></script>'));
 assert.ok(!bootstrap.includes("navigator.serviceWorker.register"));
 assert.ok(installer.includes('window.addEventListener("load"'));
 assert.ok(installer.includes('navigator.serviceWorker.register("./service-worker.js", {scope:"./"})'));
 assert.ok(installer.includes("MYSHIFT CÉGES Service Worker"));
 assert.ok(worker.includes('"./company-pwa-install.js"'));
   assert.ok(worker.includes('const CACHE_VERSION = "v62"'));

});


test("company session handler rejects stale and non-current shared Auth revisions", () => {
  assert.match(bootstrap, /let myshiftCompanyLastAuthRevision=-1;/);
  assert.ok(bootstrap.includes("isCurrentRevision(revision,myshiftCompanyLastAuthRevision)"));
  assert.match(bootstrap, /myshiftCompanyLastAuthRevision=revision;/);
});

test("company bootstrap invalidates membership reads when the shared Auth revision changes", () => {
  assert.match(moduleSource, /const bootstrapAuthRevision=window\.MYSHIFT_RUNTIME\?\.revision;/);
  assert.match(moduleSource, /window\.MYSHIFT_RUNTIME\?\.user\?\.id!==bootstrapUserId/);
  assert.match(moduleSource, /window\.MYSHIFT_RUNTIME\?\.isCurrentRevision\(bootstrapAuthRevision,bootstrapAuthRevision\)/);
});


test("company login and signup errors cannot overwrite a newer shared Auth session",()=>{
 assert.match(bootstrap,/const authRevision=window\.MYSHIFT_RUNTIME\.revision;[\s\S]*?catch\(error\)\{if\(!window\.MYSHIFT_RUNTIME\.isCurrentRevision\(authRevision,authRevision\)\)return;/);
 assert.match(bootstrap,/else if\(window\.MYSHIFT_RUNTIME\.isCurrentRevision\(authRevision,authRevision\)\)myshiftCloudStatus/);
});

test("company sign-out cannot close a different account session after a delayed response",()=>{
 const start=bootstrap.indexOf("async function myshiftCompanySignOut()");
 const end=bootstrap.indexOf("\n    function myshiftCompanyApplySession",start);
 const body=bootstrap.slice(start,end);
 assert.match(body,/const userId=myshiftCloudUser\?\.id\|\|\"\",authRevision=window\.MYSHIFT_RUNTIME\.revision/);
 assert.match(body,/if\(!window\.MYSHIFT_RUNTIME\.user&&window\.MYSHIFT_RUNTIME\.revision>authRevision\)/);
 assert.match(body,/window\.MYSHIFT_RUNTIME\.user\?\.id===userId/);
});


test("project save rechecks workspace ownership after geocoding before updating the project",()=>{
 const start=moduleSource.indexOf("async function myshiftCompanyProjectSave(");
 const next=moduleSource.indexOf("\nasync function ",start+10);
 const body=moduleSource.slice(start,next<0?undefined:next);
 assert.match(body,/await myshiftCompanyProjectGeocodeAddress\(address\):null;\s*if\(!isCurrent\(\)\)return;\s*const latitude=/);
});
test("job-file deletion rechecks workspace ownership after storage removal before deleting metadata",()=>{
 const start=moduleSource.indexOf("async function myshiftCompanyJobFileDelete(");
 const next=moduleSource.indexOf("\nasync function ",start+10);
 const body=moduleSource.slice(start,next<0?undefined:next);
 assert.match(body,/storage\.from\(MYSHIFT_COMPANY_JOBFILE_BUCKET\)\.remove\(\[file\.storage_path\]\);\s*if\(!isCurrent\(\)\)return;/);
 assert.match(body,/if\(!isCurrent\(\)\)return;\s*const \{error\}=await myshiftSupabase\.from\("organization_job_files"\)\.delete\(\)/);
});
test("job-file upload binds storage and compensating cleanup to the originating organization",()=>{
 const start=moduleSource.indexOf("async function myshiftCompanyJobFileUpload(");
 const next=moduleSource.indexOf("\nasync function ",start+10);
 const body=moduleSource.slice(start,next<0?undefined:next);
 assert.match(body,/const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser\?\.id,authRevision=window\.MYSHIFT_RUNTIME\?\.revision;/);
 assert.match(body,/const isCurrent=\(\)=>myshiftCompanyIsCurrentWorkspace\(workspaceGeneration,organizationId,sessionUserId,authRevision\);/);
 assert.ok(body.includes('const id=myshiftCompanyJobFileUuid(),path=organizationId+"/"+project.id+"/"+id;'));
 assert.match(body,/await myshiftSupabase\.from\("organization_job_files"\)\.insert\([\s\S]*?if\(!isCurrent\(\)\)\{await myshiftSupabase\.from\("organization_job_files"\)\.delete\(\)\.eq\("id",id\)\.eq\("organization_id",organizationId\);return;\}/);
 assert.match(body,/await myshiftSupabase\.storage\.from\(MYSHIFT_COMPANY_JOBFILE_BUCKET\)\.upload\(path,file,[\s\S]*?if\(!isCurrent\(\)\)\{await myshiftSupabase\.storage\.from\(MYSHIFT_COMPANY_JOBFILE_BUCKET\)\.remove\(\[path\]\);await myshiftSupabase\.from\("organization_job_files"\)\.delete\(\)\.eq\("id",id\)\.eq\("organization_id",organizationId\);return;\}/);
});
test("timeline renderer discards delayed results after workspace, account, or Auth changes",()=>{
 const body=moduleSource.slice(moduleSource.indexOf("async function myshiftCompanyRenderTimeline("),moduleSource.indexOf("\nasync function ",moduleSource.indexOf("async function myshiftCompanyRenderTimeline(")+10));
 assert.match(body,/const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser\?\.id,authRevision=window\.MYSHIFT_RUNTIME\?\.revision/);
 assert.match(body,/const isCurrent=\(\)=>myshiftCompanyIsCurrentWorkspace\(workspaceGeneration,organizationId,sessionUserId,authRevision\)/);
 assert.match(body,/await myshiftFetchAllRows\([\s\S]*?\.eq\("organization_id",organizationId\)[\s\S]*?if\(!isCurrent\(\)\)return;/);
 assert.match(body,/members=\[\.\.\.myshiftCompanyTimelineMembers\]/);
});

test("CÉGES minden kritikus módosító útvonala eredeti munkaterület-auditot követel",()=>{
 const standard=[
  "myshiftCompanySetWorkApprovalRequired","myshiftCompanyRevokeInvitation","myshiftCompanySendInvite",
  "myshiftCompanyAcceptPendingInvite","myshiftCompanySetOwnerCapability","myshiftCompanyUpdateMember",
  "myshiftCompanySaveWorkEntry","myshiftCompanyReviewWorkEntry","myshiftCompanyEditWorkEntry",
  "myshiftCompanyRequestEntryEdit","myshiftCompanyReviewEditRequest","myshiftCompanyCreateWorkGroup",
  "myshiftCompanyAssignWorkGroup","myshiftCompanyRenameWorkGroup","myshiftCompanyDeleteWorkGroup",
  "myshiftCompanyProjectCreate","myshiftCompanyProjectSave","myshiftCompanyProjectSetStatus",
  "myshiftCompanyProjectDelete","myshiftCompanyProjectAddMember","myshiftCompanyProjectRemoveMember",
  "myshiftCompanySavePayrollMember","myshiftCompanySaveDrive","myshiftCompanyDeleteDrive",
  "myshiftCompanyMarkNotificationRead","myshiftCompanyMarkAllNotificationsRead",
  "myshiftCompanyDeleteNotification","myshiftCompanyDeleteReadNotifications",
  "myshiftCompanySaveVehicle","myshiftCompanyToggleVehicle","myshiftCompanyDeleteVehicle",
  "myshiftCompanySaveSchedule","myshiftCompanyDeleteSchedule","myshiftCompanyJobFileAddFolder",
  "myshiftCompanyJobFileDeleteFolder","myshiftCompanyJobFileAddNote","myshiftCompanyJobFileUpload",
  "myshiftCompanyJobFileEditNote","myshiftCompanyJobFileDelete","myshiftCompanyProjectSaveLocation"
 ];
 const custom=[
  "myshiftCompanyStartGpsDrive","myshiftCompanyStopGpsDrive",
  "myshiftCompanyGpsFinalizeDrive","myshiftCompanyGpsPersistPoint",
  "myshiftCompanyCheckInspectionAlerts"
 ];
 const bodyOf=name=>{
  const start=moduleSource.indexOf("async function "+name+"(");
  assert.ok(start>=0,"missing critical CÉGES operation: "+name);
  const next=moduleSource.indexOf("\nasync function ",start+10);
  return moduleSource.slice(start,next<0?undefined:next);
 };
 for(const name of standard){
  const body=bodyOf(name);
  assert.match(body,/const workspaceGeneration=myshiftCompanyWorkspaceGeneration/,"missing generation snapshot: "+name);
  assert.match(body,/const isCurrent=\(\)=>myshiftCompanyIsCurrentWorkspace\(workspaceGeneration,organizationId,sessionUserId,authRevision\)/,"missing workspace predicate: "+name);
  assert.match(body,/if\(!isCurrent\(\)\)return/,"missing early guard: "+name);
  assert.match(body,/await[\s\S]*?if\(!isCurrent\(\)\)return/,"missing post-await guard: "+name);
 }
 for(const name of custom){
  const body=bodyOf(name);
  assert.match(body,/audit/,"missing immutable workspace audit: "+name);
  assert.match(body,/myshiftCompanyIsCurrentWorkspace/,"missing current workspace check: "+name);
  if(name==="myshiftCompanyGpsFinalizeDrive"){
   assert.match(body,/if\(!audit\|\|!myshiftCompanyIsCurrentWorkspace/);
   assert.match(body,/await myshiftSupabase\.rpc[\s\S]*?if\(!myshiftCompanyIsCurrentWorkspace/);
  }else if(name==="myshiftCompanyGpsPersistPoint"){
   assert.match(body,/if\(!session\|\|!audit\|\|!myshiftCompanyIsCurrentWorkspace/);
   assert.match(body,/await myshiftSupabase\.from\("organization_drive_gps_points"\)\.insert[\s\S]*?if\(!myshiftCompanyIsCurrentWorkspace/);
  }else{
   assert.match(body,/isCurrent=\(\)=>/);
   assert.match(body,/if\(!isCurrent\(\)\)return/);
   assert.match(body,/await[\s\S]*?if\(!isCurrent\(\)\)return/);
  }
 }
});

test("notification read mutations discard stale workspace errors before showing alerts",()=>{
 for(const name of ["myshiftCompanyMarkNotificationRead","myshiftCompanyMarkAllNotificationsRead"]){
  const start=moduleSource.indexOf("async function "+name+"(");
  const next=moduleSource.indexOf("\nasync function ",start+10);
  const body=moduleSource.slice(start,next<0?undefined:next);
  const awaitAt=body.indexOf("await myshiftSupabase.from(\"organization_notifications\").update");
  const guardAt=body.indexOf("if(!isCurrent())return;",awaitAt);
  const errorAt=body.indexOf("if(error){alert(error.message);return;}",awaitAt);
  assert.ok(awaitAt>=0&&guardAt>awaitAt&&errorAt>guardAt,name+" must reject stale workspace responses before rendering errors");
 }
});

test("CÉGES work and notification RPC errors are discarded after workspace changes",()=>{
 const cases=[
  ["myshiftCompanyReviewWorkEntry","myshift_review_pending_work_entry_safe","A döntés mentése nem sikerült"],
  ["myshiftCompanyRequestEntryEdit","myshift_request_work_entry_edit","A javítási kérelem elküldése nem sikerült"],
  ["myshiftCompanyReviewEditRequest","myshift_review_work_entry_edit_request","A döntés mentése nem sikerült"],
  ["myshiftCompanyDeleteNotification","myshift_company_delete_notification","Az értesítés törlése nem sikerült"]
 ];
 for(const [name,rpc,message] of cases){
  const start=moduleSource.indexOf("async function "+name+"(");
  const next=moduleSource.indexOf("\nasync function ",start+10);
  const body=moduleSource.slice(start,next<0?undefined:next);
  const callAt=body.indexOf('rpc("'+rpc+'"');
  const guardAt=body.indexOf("if(!isCurrent())return;",callAt);
  const errorAt=body.indexOf('if(error){alert("'+message,callAt);
  assert.ok(callAt>=0&&guardAt>callAt&&errorAt>guardAt,name+" must reject stale responses before displaying an RPC error");
 }
});

test("owner capability controls are restored only while the originating workspace remains current",()=>{
 const start=moduleSource.indexOf("async function myshiftCompanySetOwnerCapability(");
 const next=moduleSource.indexOf("\nasync function ",start+10);
 const body=moduleSource.slice(start,next<0?undefined:next);
 assert.match(body,/target\.querySelectorAll\("\.company-owner-capability input"\)\.forEach\(input=>input\.disabled=true\)/);
 assert.match(body,/finally\{\s*if\(isCurrent\(\)&&target\)target\.querySelectorAll\("\.company-owner-capability input"\)\.forEach\(input=>input\.disabled=false\);\s*\}/);
});


test("CÉGES domain helpers are loaded before the workspace module and cached offline",()=>{
 const helperTag=entry.indexOf('<script src="./company-domain-utils.js"></script>');
 const bootstrapTag=entry.indexOf('<script src="./company-bootstrap.js"></script>');
 assert.ok(helperTag>=0&&bootstrapTag>helperTag,"domain helpers must load before bootstrap injects company.js");
 assert.match(moduleSource,/myshiftCompanyEntryMinutes\(/);
 assert.doesNotMatch(moduleSource,/function myshiftCompanyCategoryToDb\(/);
 assert.match(fs.readFileSync(path.join(root,"service-worker.js"),"utf8"),/"\.\/company-domain-utils\.js"/);
});

test("company invitation lifecycle and protected-member decisions are delegated to permission policy",()=>{
 const policy=fs.readFileSync(path.join(__dirname,"company-permissions.js"),"utf8");
 const company=fs.readFileSync(path.join(__dirname,"company.js"),"utf8");
 for(const api of ["myshiftCompanyGetInvitationState","myshiftCompanyCanManageMember"])assert.ok(policy.includes(api),api+" exported");
 for(const api of ["myshiftCompanyGetInvitationState","myshiftCompanyCanManageMember"])assert.ok(company.includes(api+"("),api+" used by company UI");
 assert.ok(company.includes("myshiftCompanyResolveCapabilities(callerMembership,{}).manageMembers"));
});

test("CÉGES approval and project-manager decisions are delegated to permission policy",()=>{
 const company=fs.readFileSync(path.join(__dirname,"company.js"),"utf8");
 for(const api of ["myshiftCompanyCanApproveWorkEntry","myshiftCompanyCanReadEditRequests","myshiftCompanyCanReviewEditRequest","myshiftCompanyCanManageProjectAssignments","myshiftCompanyCanAssignProjectRole","myshiftCompanyCanRemoveProjectAssignment"])assert.ok(company.includes(api+"("),api+" must be used");
});

test("group leader approval UI requires the server-scoped active work-group member list",()=>{
 const app=fs.readFileSync(path.join(__dirname,"company.js"),"utf8");
 const scopeCall=app.indexOf('myshiftSupabase.rpc("myshift_company_work_scope_members"');
 const approvalCall=app.indexOf("myshiftCompanyCanApproveWorkEntry(approvalMembership,e");
 assert.ok(scopeCall>=0&&approvalCall>scopeCall,"group scope must be loaded before approval actions are rendered");
 assert.match(app,/groupMember:groupMemberIds\.has\(e\.user_id\)/);
 assert.match(app,/groupScopeError=scopeError/);
 assert.match(app,/if\(isApprovalGroupLeader&&groupScopeError\)/);
});

test("project assignment removal delegates to the shared permission policy",()=>{
 const app=fs.readFileSync(path.join(root,"company.js"),"utf8");
 const start=app.indexOf("async function myshiftCompanyProjectRemoveMember");
 const end=app.indexOf("async function ",start+20);
 const handler=app.slice(start,end<0?undefined:end);
 assert.match(handler,/myshiftCompanyCanRemoveProjectAssignment\(myshiftCompanyProjectMembership\(\),assignment\.project_role/);
 assert.doesNotMatch(handler,/!myshiftCompanyProjectIsAdmin\(\)&&!\(isManager&&assignment\.project_role/);
});

test("project assignment UI exposes project-manager role selection only to company admins",()=>{
 const app=fs.readFileSync(path.join(root,"company.js"),"utf8");
 assert.match(app,/\+\(isAdmin\?'<select id="companyProjectRole_/);
 assert.match(app,/const userId=\$\("companyProjectMember_"\+projectId\)\?\.value,role=isAdmin\?/);
 assert.match(app,/myshiftCompanyCanAssignProjectRole\(myshiftCompanyProjectMembership\(\),\{projectManagerAccess:isManager,requestedRole:role\}\)/);
});

test("JOB FILE tables revoke broad default SQL privileges while preserving authenticated DML",()=>{
 const migration=fs.readFileSync(path.join(root,"..","..","supabase","migrations","20261208000000_myshift_210_job_file_table_privilege_lockdown.sql"),"utf8");
 assert.match(migration,/REVOKE ALL PRIVILEGES ON TABLE[\s\S]*organization_job_folders,[\s\S]*organization_job_files[\s\S]*FROM PUBLIC, anon, authenticated/);
 assert.match(migration,/GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE[\s\S]*organization_job_folders,[\s\S]*organization_job_files[\s\S]*TO authenticated/);
 assert.doesNotMatch(migration,/GRANT[^;]*(?:TRUNCATE|TRIGGER|REFERENCES)/i);
});


test("JOB FILE UI delegates project access and management to the isolated permission policy",()=>{
 const policy=fs.readFileSync(path.join(__dirname,"company-permissions.js"),"utf8");
 const app=fs.readFileSync(path.join(__dirname,"company.js"),"utf8");
 for(const api of ["myshiftCompanyCanAccessProjectFiles","myshiftCompanyCanManageProjectFiles"])assert.ok(policy.includes(api),api+" must be exported by the policy module");
 assert.match(app,/myshiftCompanyCanAccessProjectFiles\(myshiftCompanyProjectMembership\(\),projectId,myshiftCompanyProjectAssignments/);
 assert.match(app,/myshiftCompanyCanManageProjectFiles\(myshiftCompanyProjectMembership\(\),projectId,myshiftCompanyProjectAssignments/);
 assert.match(app,/\.eq\("organization_id",orgId\)\.eq\("project_id",project\.id\)/);
});


test("project map work-entry query is restricted to the RLS-visible project list",()=>{
 const start=moduleSource.indexOf("async function myshiftCompanyProjectLoadWorkEntries()");
 const end=moduleSource.indexOf("\nlet myshiftCompanyLocationMap",start);
 const body=moduleSource.slice(start,end);
 assert.match(body,/accessibleProjectIds=\[\.\.\.new Set\(/);
 assert.match(body,/project\?\.organization_id===organizationId&&project\?\.id/);
 assert.match(body,/if\(!accessibleProjectIds\.length\)\{myshiftCompanyProjectMapWorkEntries=\[\];return;\}/);
 assert.match(body,/\.eq\("organization_id",organizationId\)\.in\("project_id",accessibleProjectIds\)/);
 assert.match(body,/filter\(entry=>accessibleProjectIds\.includes\(entry\.project_id\)\)/);
});


test("company bootstrap uses the shared Auth revision guard for every stale membership response", () => {
  assert.doesNotMatch(moduleSource, /window\.MYSHIFT_RUNTIME\?\.revision!==bootstrapAuthRevision/);
  assert.match(moduleSource, /!window\.MYSHIFT_RUNTIME\?\.isCurrentRevision\(bootstrapAuthRevision,bootstrapAuthRevision\)/);
  assert.match(bootstrap, /catch\(error\)\{if\(!window\.MYSHIFT_RUNTIME\.isCurrentRevision\(authRevision,authRevision\)\)return;/);
});


test("shared DOM helpers are loaded before the company app, precached, and covered by focused tests",()=>{
 const sharedDom=fs.readFileSync(path.join(root,"..","shared","dom.js"),"utf8");
 const worker=fs.readFileSync(path.join(root,"service-worker.js"),"utf8");
 const workflow=fs.readFileSync(path.join(root,"..","..",".github","workflows","myshift-three-pwa-syntax.yml"),"utf8");
 const domScriptAt=entry.indexOf('<script src="../shared/dom.js"></script>');
 const bootstrapAt=entry.indexOf('<script src="./company-bootstrap.js"></script>');
 assert.ok(domScriptAt>=0&&domScriptAt<bootstrapAt,"shared DOM helpers must load before the company bootstrap");
 assert.match(sharedDom,/async function fetchAllRows\(queryFactory,pageSize=1000\)/);
 assert.match(sharedDom,/global\.MYSHIFT_DOM=Object\.freeze\(\{getElementById,querySelectorAll,fetchAllRows,escapeHtml\}\)/);
 assert.match(moduleSource,/const \$=window\.MYSHIFT_DOM\.getElementById/);
 assert.match(moduleSource,/const myshiftFetchAllRows=window\.MYSHIFT_DOM\.fetchAllRows/);
 assert.match(sharedDom,/!Number\.isSafeInteger\(pageSize\)\|\|pageSize<1/);
 assert.ok(worker.includes('"../shared/dom.js"'),"company service worker must precache shared DOM helpers");
 assert.match(worker,/CACHE_VERSION\s*=\s*"v62"/);
 assert.ok(workflow.includes("node --test apps/shared/dom.test.js"),"shared DOM unit tests must run in CI");
});


test("company invitation policy delegates to the shared module loaded before permissions",()=>{
 const shared=fs.readFileSync(path.join(root,"..","shared","company-invitation-utils.js"),"utf8");
 const permissions=fs.readFileSync(path.join(root,"company-permissions.js"),"utf8");
 const worker=fs.readFileSync(path.join(root,"service-worker.js"),"utf8");
 const sharedAt=entry.indexOf('<script src="../shared/company-invitation-utils.js"></script>');
 const policyAt=entry.indexOf('<script src="./company-permissions.js"></script>');
 assert.ok(sharedAt>=0&&policyAt>sharedAt);
 assert.match(permissions,/root\.MYSHIFT_COMPANY_INVITATION_UTILS\.getInvitationStatus\(invitation,now\)/);
 assert.match(shared,/function getInvitationStatus\(invitation,now\)/);
 assert.ok(worker.includes('"../shared/company-invitation-utils.js"'));
 assert.match(worker,/CACHE_VERSION\s*=\s*"v62"/);
});


test("company protected-member policy delegates to the shared company policy",()=>{
 const shared=fs.readFileSync(path.join(root,"..","shared","company-invitation-utils.js"),"utf8");
 const permissions=fs.readFileSync(path.join(root,"company-permissions.js"),"utf8");
 assert.match(permissions,/root\.MYSHIFT_COMPANY_INVITATION_UTILS\.isProtectedMember\(target\)/);
 assert.match(shared,/function isProtectedMember\(member\)/);
});


test("CÉGES selector-list queries delegate to the shared DOM namespace",()=>{
 const app=fs.readFileSync(path.join(__dirname,"company.js"),"utf8");
 const entry=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const worker=fs.readFileSync(path.join(__dirname,"service-worker.js"),"utf8");
 assert.match(app,/const queryAll=selector=>window.MYSHIFT_DOM.querySelectorAll\(selector\)/);
 assert.doesNotMatch(app,/document\.querySelectorAll\(/);
 assert.ok(entry.includes('<script src="../shared/dom.js"></script>'));
 assert.ok(worker.includes('"../shared/dom.js"'));
 assert.match(worker,/CACHE_VERSION\s*=\s*"v62"/);
});


const invitationEdge = fs.readFileSync(path.join(root, "..", "..", "supabase", "functions", "manage-company-invitation", "index.ts"), "utf8");
const invitationAcceptanceSql = fs.readFileSync(path.join(root, "..", "..", "supabase", "sql", "MYSHIFT_207_Felfuggesztett_ceges_tagsag_meghivasos_ujraaktivalasa.sql"), "utf8");

test("company invitation Edge Function rejects banned and deleted accounts before any invitation action",()=>{
  const actorCheck=invitationEdge.indexOf("await userClient.auth.getUser(token)");
  const adminAccountCheck=invitationEdge.indexOf("await admin.auth.admin.getUserById(actor.id)");
  const deletedCheck=invitationEdge.indexOf("if (currentAuthData.user.deleted_at)");
  const bannedCheck=invitationEdge.indexOf("if (bannedUntil && new Date(bannedUntil).getTime() > Date.now())");
  const actionParse=invitationEdge.indexOf('const action = String(body?.action || "")');
  const acceptRpc=invitationEdge.indexOf('admin.rpc("myshift_accept_company_invitation"');
  assert.ok(actorCheck>=0&&adminAccountCheck>actorCheck);
  assert.ok(deletedCheck>adminAccountCheck&&bannedCheck>deletedCheck);
  assert.ok(actionParse>bannedCheck&&acceptRpc>actionParse);
  assert.match(invitationEdge,/A felfüggesztett MYSHIFT-fiók nem használhat meghívásokat/);
  assert.match(invitationEdge,/A törölt MYSHIFT-fiók nem használhat meghívásokat/);
});

test("invitation acceptance cannot elevate or reactivate protected company roles",()=>{
  assert.match(invitationAcceptanceSql,/COALESCE\(auth\.role\(\), ''\) <> 'service_role'/);
  assert.match(invitationAcceptanceSql,/v_existing_member\.role IN \('admin', 'company_admin', 'company_owner'\)/);
  assert.match(invitationAcceptanceSql,/v_existing_member\.permissions ->> 'company_owner'/);
  assert.match(invitationAcceptanceSql,/v_existing_member\.role IS DISTINCT FROM v_invitation\.role/);
  assert.match(invitationAcceptanceSql,/SET status = 'active'[\s\S]*?WHERE id = v_existing_member\.id[\s\S]*?AND status = 'suspended'/);
  assert.match(invitationAcceptanceSql,/pg_catalog\.lower\(v_invitation\.email\)[\s\S]*?pg_catalog\.lower\(pg_catalog\.btrim\(p_email\)\)/);
});


const invitationLifecycleSql = fs.readFileSync(path.join(root, "..", "..", "supabase", "migrations", "20261206130000_myshift_184_invitation_revocation_membership_notifications.sql"), "utf8");

test("invitation revocation serializes concurrent changes and rejects terminal invitation states",()=>{
  const start=invitationLifecycleSql.indexOf("CREATE OR REPLACE FUNCTION public.myshift_revoke_company_invitation");
  const end=invitationLifecycleSql.indexOf("$function$;",start);
  const body=invitationLifecycleSql.slice(start,end);
  assert.match(body,/auth\.uid\(\) IS NULL/);
  assert.match(body,/WHERE id = p_invitation_id\s+FOR UPDATE/);
  assert.match(body,/myshift_is_org_manager\(v_invitation\.organization_id\)/);
  assert.match(body,/v_invitation\.accepted_at IS NOT NULL[\s\S]*?v_invitation\.revoked_at IS NOT NULL[\s\S]*?v_invitation\.expires_at <= pg_catalog\.now\(\)/);
  assert.match(body,/SET revoked_at = pg_catalog\.now\(\)/);
  assert.match(invitationLifecycleSql,/REVOKE DELETE ON TABLE public\.organization_invitations FROM authenticated/);
});

test("membership status notifications are idempotent and do not leak to ordinary members",()=>{
  const start=invitationLifecycleSql.indexOf("CREATE OR REPLACE FUNCTION public.myshift_notify_company_membership_status");
  const end=invitationLifecycleSql.indexOf("$function$;",start);
  const body=invitationLifecycleSql.slice(start,end);
  assert.match(body,/OLD\.status IS NOT DISTINCT FROM NEW\.status/);
  assert.match(body,/OLD\.status = 'active' AND NEW\.status = 'suspended'/);
  assert.match(body,/OLD\.status = 'suspended' AND NEW\.status = 'active'/);
  assert.match(body,/m\.status = 'active'/);
  assert.match(body,/m\.role IN \('admin','company_admin','company_owner'\)/);
  assert.match(body,/ON CONFLICT \(organization_id, recipient_user_id, source_key\) DO NOTHING/);
  assert.match(invitationLifecycleSql,/notification_type IN \('company_membership_suspended','company_membership_reactivated'\)/);
  assert.match(invitationLifecycleSql,/recipient_user_id = \(SELECT auth\.uid\(\)\)/);
  assert.match(invitationLifecycleSql,/myshift_is_organization_restore_context\(NEW\.organization_id\)/);
});


const invitationAuthGate = fs.readFileSync(path.join(root, "..", "..", "supabase", "migrations", "20261209220000_myshift_209_invitation_accept_active_auth_gate.sql"), "utf8");

test("invitation acceptance locks and validates the canonical Auth account before membership writes",()=>{
  const start=invitationAuthGate.indexOf("CREATE OR REPLACE FUNCTION public.myshift_accept_company_invitation");
  const end=invitationAuthGate.indexOf("$function$;",start);
  const body=invitationAuthGate.slice(start,end);
  const authLock=body.indexOf("FROM auth.users");
  const invitationLock=body.indexOf("FROM public.organization_invitations");
  const memberWrite=body.indexOf("UPDATE public.organization_members");
  const memberInsert=body.indexOf("INSERT INTO public.organization_members");
  assert.ok(authLock>=0&&body.indexOf("FOR UPDATE",authLock)>authLock);
  assert.match(body,/v_auth_user\.deleted_at IS NOT NULL/);
  assert.match(body,/v_auth_user\.banned_until > pg_catalog\.clock_timestamp\(\)/);
  assert.match(body,/v_auth_user\.email_confirmed_at IS NULL/);
  assert.match(body,/pg_catalog\.lower\(v_auth_user\.email\)[\s\S]*?pg_catalog\.lower\(pg_catalog\.btrim\(p_email\)\)/);
  assert.ok(invitationLock>authLock);
  assert.ok(memberWrite>invitationLock&&memberInsert>invitationLock);
  assert.match(body,/v_now := pg_catalog\.clock_timestamp\(\)/);
});

test("company payroll CSV export stays bound to the workspace and auth session that started it",()=>{
  const start=moduleSource.indexOf("async function myshiftCompanyExportPayrollCsv(");
  const end=moduleSource.indexOf("\nasync function ",start+10);
  const body=moduleSource.slice(start,end<0?undefined:end);
  assert.match(body,/const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser\?\.id,authRevision=window\.MYSHIFT_RUNTIME\?\.revision/);
  assert.match(body,/const isCurrent=\(\)=>myshiftCompanyIsCurrentWorkspace\(workspaceGeneration,organizationId,sessionUserId,authRevision\)/);
  assert.match(body,/await myshiftCompanyLoadTimeline\(\);\s*if\(!isCurrent\(\)\)return;/);
  assert.match(body,/\.eq\("organization_id",organizationId\)/);
  assert.match(body,/await Promise\.all\([\s\S]*?if\(!isCurrent\(\)\)return;/);
  assert.match(body,/await myshiftFetchAllRows|while\(true\)/);
  assert.match(body,/if\(!isCurrent\(\)\)return;\s*const filename=/);
  assert.match(body,/catch\(error\)\{\s*if\(!isCurrent\(\)\)return;/);
});

test("company project map work-entry results cannot overwrite a newly selected workspace",()=>{
  const start=moduleSource.indexOf("async function myshiftCompanyProjectLoadWorkEntries(");
  const end=moduleSource.indexOf("\nasync function ",start+10);
  const body=moduleSource.slice(start,end<0?undefined:end);
  assert.match(body,/const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId/);
  assert.match(body,/project\?\.organization_id===organizationId/);
  assert.match(body,/\.eq\("organization_id",organizationId\)/);
  assert.match(body,/await myshiftFetchAllRows\([\s\S]*?if\(!isCurrent\(\)\)return;\s*if\(error\)throw error;/);
});

test("company notification badge ignores responses from a previous workspace or Auth session",()=>{
  const start=moduleSource.indexOf("async function myshiftCompanyRefreshNotificationBadge(");
  const end=moduleSource.indexOf("\nfunction ",start+10);
  const body=moduleSource.slice(start,end<0?undefined:end);
  assert.match(body,/const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,userId=myshiftCloudUser\?\.id,authRevision=window\.MYSHIFT_RUNTIME\?\.revision/);
  assert.match(body,/const isCurrent=\(\)=>myshiftCompanyIsCurrentWorkspace\(workspaceGeneration,organizationId,userId,authRevision\)/);
  assert.match(body,/\.eq\("organization_id",org\)\.eq\("recipient_user_id",user\)/);
  assert.match(body,/await myshiftSupabase\.from\("organization_notifications"\)[\s\S]*?if\(!isCurrent\(\)\)return;/);
});

test("CÉGES napi jelentés második lekérdezése is az eredeti munkaterülethez kötött és eldobja az elavult választ",()=>{
 const start=moduleSource.indexOf("async function myshiftCompanyLoadDailyReport()");
 const end=moduleSource.indexOf("\nfunction myshiftCompanyDailyReportMove",start);
 const body=moduleSource.slice(start,end);
 assert.match(body,/if\(!isCurrent\(\)\|\|!input\|\|!target\|\|!summary\|\|!myshiftSupabase\|\|!myshiftCloudUser\|\|!organizationId\)return/);
 assert.match(body,/\.eq\("organization_id",organizationId\)\.eq\("work_date",date\)/);
 assert.match(body,/\.eq\("organization_id",organizationId\)\.in\("id",pids\);if\(!isCurrent\(\)\)return;if\(p\.error\)/);
});

test("CÉGES éves, havi, statisztikai és bérjelentések a rögzített munkaterületet és munkamenetet használják",()=>{
 const cases=[
  ["myshiftCompanyLoadStatistics","async function myshiftCompanyLoadYearlyReport("],
  ["myshiftCompanyLoadYearlyReport","function myshiftCompanyMonthlyReportMove("],
  ["myshiftCompanyLoadMonthlyReport","function myshiftCompanyCanManagePayroll("],
  ["myshiftCompanyLoadPayrollReport","function myshiftCompanyMyPayrollMove("],
  ["myshiftCompanyLoadMyPayroll","async function myshiftCompanySavePayrollMember("]
 ];
 for(const [name,nextMarker] of cases){
  const start=moduleSource.indexOf("async function "+name+"(");
  const end=moduleSource.indexOf(nextMarker,start+10);
  assert.ok(start>=0&&end>start,name+" function boundary");
  const body=moduleSource.slice(start,end);
  assert.match(body,/organizationId=myshiftCompanyOrganizationId,userId=myshiftCloudUser\?\.id/);
  assert.match(body,/if\(!isCurrent\(\)\|\|/);
  assert.doesNotMatch(body,/\.eq\("organization_id",myshiftCompanyOrganizationId\)/);
  assert.doesNotMatch(body,/\.eq\("user_id",myshiftCloudUser\.id\)/);
 }
});

test("CÉGES naptár- és projektválasztó-betöltések a rögzített szervezethez és felhasználóhoz kötöttek",()=>{
 const cases=[
  ["myshiftCompanyLoadCalendarMembers","function myshiftCompanyCalendarMemberChanged("],
  ["myshiftCompanyLoadCalendar","function myshiftCompanyWorkLocationChanged("],
  ["myshiftCompanyLoadWorkEntryProjects","async function myshiftCompanyLoadWorkEntries("]
 ];
 for(const [name,nextMarker] of cases){
  const start=moduleSource.indexOf("async function "+name+"(");
  const end=moduleSource.indexOf(nextMarker,start+10);
  assert.ok(start>=0&&end>start,name+" function boundary");
  const body=moduleSource.slice(start,end);
  assert.match(body,/organizationId=myshiftCompanyOrganizationId/);
  assert.match(body,/userId=myshiftCloudUser\?\.id/);
  assert.match(body,/if\(!isCurrent\(\)\)return/);
  assert.doesNotMatch(body,/\.eq\("organization_id",myshiftCompanyOrganizationId\)/);
  assert.doesNotMatch(body,/\.eq\("user_id",myshiftCloudUser\.id\)/);
 }
});


test("CÉGES vezetési napló, járműlista és járműelőzmények a rögzített munkaterülethez kötöttek",()=>{
 const cases=[
  ["myshiftCompanyLoadDrives","function myshiftCompanyRenderDriveCalendar"],
  ["myshiftCompanyLoadVehicles","function myshiftCompanyRenderVehicleOptions"],
  ["myshiftCompanyLoadVehicleHistory","async function myshiftCompanyLoadSchedule"]
 ];
 for(const [name,next] of cases){
  const start=moduleSource.indexOf("async function "+name+"(");
  const end=moduleSource.indexOf(next,start+10);
  assert.ok(start>=0&&end>start,name+" function boundary");
  const body=moduleSource.slice(start,end);
  if(name==="myshiftCompanyLoadDrives"){
   assert.match(body,/const audit=\{generation:myshiftCompanyWorkspaceGeneration,organizationId:myshiftCompanyOrganizationId,userId:myshiftCloudUser\?\.id,authRevision:window\.MYSHIFT_RUNTIME\?\.revision\}/);
   assert.match(body,/myshiftCompanyIsCurrentWorkspace\(audit\.generation,audit\.organizationId,audit\.userId,audit\.authRevision\)/);
  }else{
   assert.match(body,/workspaceGeneration=myshiftCompanyWorkspaceGeneration/);
   assert.match(body,/myshiftCompanyIsCurrentWorkspace\(workspaceGeneration,organizationId,sessionUserId,authRevision\)/);
  }
  assert.match(body,/if\(!isCurrent\(\)\)return/);
  if(name==="myshiftCompanyLoadVehicleHistory")assert.match(body,/\.eq\("organization_id",organizationId\)/);
 }
 const drives=moduleSource.slice(moduleSource.indexOf("async function myshiftCompanyLoadDrives("),moduleSource.indexOf("\nfunction myshiftCompanyRenderDriveCalendar"));
 assert.match(drives,/if\(x\.user_id===audit\.userId\)/);
 assert.doesNotMatch(drives,/x\.user_id===myshiftCloudUser\.id/);
});


test("CÉGES munkacsoport-betöltés csak az eredeti aktív munkaterületben frissíthet",()=>{
 const start=moduleSource.indexOf("async function myshiftCompanyLoadWorkGroups(");
 const next=moduleSource.indexOf("\nasync function ",start+10);
 const body=moduleSource.slice(start,next);
 assert.match(body,/workspaceGeneration=myshiftCompanyWorkspaceGeneration,orgId=myshiftCompanyOrganizationId,userId=myshiftCloudUser\?\.id,authRevision=window\.MYSHIFT_RUNTIME\?\.revision/);
 assert.match(body,/if\(!target\|\|!orgId\|\|!userId\|\|!myshiftSupabase\|\|!isCurrent\(\)\)return/);
 assert.match(body,/await myshiftSupabase\.rpc\("myshift_company_work_groups_overview",\{p_organization_id:orgId\}\)[\s\S]*?if\(!isCurrent\(\)\)return/);
});

test("CÉGES műszakbeosztás a rögzített szervezetet és felhasználót használja",()=>{
 const start=moduleSource.indexOf("async function myshiftCompanyLoadSchedule(");
 const next=moduleSource.indexOf("\nasync function ",start+10);
 const body=moduleSource.slice(start,next);
 assert.match(body,/workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser\?\.id,authRevision=window\.MYSHIFT_RUNTIME\?\.revision/);
 assert.match(body,/status=\$\("companyScheduleStatus"\),orgId=organizationId/);
 assert.match(body,/if\(!host\|\|!myshiftSupabase\|\|!sessionUserId\|\|!orgId\|\|!isCurrent\(\)\)/);
 assert.match(body,/memberSelect\.value=uniqueMembers\.some\(m=>m\.user_id===previous\)\?previous:sessionUserId/);
 assert.doesNotMatch(body,/\.eq\("organization_id",myshiftCompanyOrganizationId\)/);
});

test("CÉGES munkatárslista a betöltést indító felhasználóhoz és szervezethez kötött",()=>{
 const start=moduleSource.indexOf("async function myshiftCompanyLoadMembers(");
 const next=moduleSource.indexOf("\nasync function ",start+10);
 const body=moduleSource.slice(start,next);
 assert.match(body,/const organizationId=myshiftCompanyOrganizationId/);
 assert.match(body,/const userId=myshiftCloudUser\?\.id\|\|""/);
 assert.match(body,/const target=\$\("companyMembersList"\),orgId=organizationId/);
 assert.match(body,/const self=m\.user_id===userId/);
 assert.doesNotMatch(body,/myshiftCompanyCanManageMember\(callerMembership,m,\{userId:myshiftCloudUser/);
});


test("CÉGES munkacsoport-módosítások a rögzített szervezet azonosítóját küldik",()=>{
 for(const name of ["myshiftCompanyCreateWorkGroup","myshiftCompanyAssignWorkGroup","myshiftCompanyRenameWorkGroup","myshiftCompanyDeleteWorkGroup"]){
  const start=moduleSource.indexOf("async function "+name+"(");
  const next=moduleSource.indexOf("\nasync function ",start+10);
  const body=moduleSource.slice(start,next<0?undefined:next);
  assert.match(body,/organizationId=myshiftCompanyOrganizationId/);
  assert.match(body,/p_organization_id:organizationId/);
  assert.doesNotMatch(body,/p_organization_id:myshiftCompanyOrganizationId/);
  assert.match(body,/if\(!isCurrent\(\)\)return/);
 }
});

test("CÉGES jármű-, műszak- és vezetési módosítások nem szivárognak át munkaterületváltáskor",()=>{
 const cases=[
  ["myshiftCompanyToggleVehicle",/\.eq\("organization_id",organizationId\)/],
  ["myshiftCompanyDeleteVehicle",/\.eq\("organization_id",organizationId\)/],
  ["myshiftCompanyDeleteSchedule",/\.eq\("organization_id",organizationId\)/],
  ["myshiftCompanySaveDrive",/organization_id:organizationId,user_id:sessionUserId,created_by:sessionUserId/],
  ["myshiftCompanyDeleteDrive",/\.eq\("organization_id",organizationId\)\.eq\("user_id",sessionUserId\)/]
 ];
 for(const [name,pattern] of cases){
  const start=moduleSource.indexOf("async function "+name+"(");
  const next=moduleSource.indexOf("\nasync function ",start+10);
  const body=moduleSource.slice(start,next<0?undefined:next);
  assert.match(body,/workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser\?\.id,authRevision=window\.MYSHIFT_RUNTIME\?\.revision/);
  assert.match(body,pattern);
  assert.match(body,/if\(!isCurrent\(\)\)return/);
 }
});

test("CÉGES műszaki lejárati panel rögzített szervezetből olvas és ellenőrzi a munkamenetet",()=>{
 const start=moduleSource.indexOf("async function myshiftCompanyLoadInspectionExpiryDashboard(");
 const next=moduleSource.indexOf("\nasync function ",start+10);
 const body=moduleSource.slice(start,next<0?undefined:next);
 assert.match(body,/organizationId=myshiftCompanyOrganizationId,userId=myshiftCloudUser\?\.id/);
 assert.match(body,/if\(!host\|\|!myshiftSupabase\|\|!organizationId\|\|!userId\|\|!isCurrent\(\)\)return/);
 assert.match(body,/\.eq\("organization_id",organizationId\)/);
 assert.match(body,/if\(!isCurrent\(\)\)return/);
});


test("CÉGES projektműveletek a rögzített szervezeti és felhasználói azonosítót használják",()=>{
 for(const name of ["myshiftCompanyProjectCreate","myshiftCompanyProjectSave","myshiftCompanyProjectSetStatus","myshiftCompanyProjectDelete","myshiftCompanyProjectAddMember","myshiftCompanyProjectRemoveMember"]){
  const start=moduleSource.indexOf("async function "+name+"("),next=moduleSource.indexOf("\nasync function ",start+10);
  const body=moduleSource.slice(start,next<0?undefined:next);
  assert.match(body,/organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser\?\.id/);
  assert.match(body,/if\(!isCurrent\(\)\)return/);
  assert.doesNotMatch(body,/organization_id:myshiftCompanyOrganizationId|p_organization_id:myshiftCompanyOrganizationId|\.eq\("organization_id",myshiftCompanyOrganizationId\)|created_by:myshiftCloudUser\.id/);
  assert.doesNotMatch(body.slice(body.indexOf("await ")),/myshiftCloudUser\.id|myshiftCloudUser\?\.id/);
 }
});

test("CÉGES projektfájl-műveletek a rögzített szervezethez és felhasználóhoz kötöttek",()=>{
 for(const name of ["myshiftCompanyJobFileAddFolder","myshiftCompanyJobFileDeleteFolder","myshiftCompanyJobFileAddNote","myshiftCompanyJobFileEditNote","myshiftCompanyJobFileDelete"]){
  const start=moduleSource.indexOf("async function "+name+"("),next=moduleSource.indexOf("\nasync function ",start+10);
  const body=moduleSource.slice(start,next<0?undefined:next);
  assert.match(body,/organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser\?\.id/);
  assert.match(body,/if\(!isCurrent\(\)\)return/);
  assert.equal((body.match(/myshiftCompanyOrganizationId/g)||[]).length,1);
  assert.doesNotMatch(body.slice(body.indexOf("await ")),/myshiftCloudUser\.id|myshiftCloudUser\?\.id/);
 }
});

test("CÉGES értesítések és munkatársi adatlap a rögzített felhasználóhoz kötöttek",()=>{
 for(const name of ["myshiftCompanyMarkNotificationRead","myshiftCompanyMarkAllNotificationsRead","myshiftCompanyLoadEmployeeProfile"]){
  const start=moduleSource.indexOf("async function "+name+"("),next=moduleSource.indexOf("\nasync function ",start+10);
  const body=moduleSource.slice(start,next<0?undefined:next);
  assert.match(body,/sessionUserId=myshiftCloudUser\?\.id/);
  assert.match(body,/if\(!isCurrent\(\)\)return/);
  assert.doesNotMatch(body.slice(body.indexOf("await ")),/myshiftCloudUser\.id|myshiftCloudUser\?\.id/);
 }
});


test("CÉGES projektlista, projektfájlok és értesítések betöltése nem keverhet munkaterületeket",()=>{
 const cases=[
  ["myshiftCompanyLoadProjects",/orgId=myshiftCompanyOrganizationId,userId=myshiftCloudUser\?\.id/],
  ["myshiftCompanyJobFileLoad",/organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser\?\.id/],
  ["myshiftCompanyJobFileLoadData",/organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser\?\.id/],
  ["myshiftCompanyLoadNotifications",/organizationId=myshiftCompanyOrganizationId,userId=myshiftCloudUser\?\.id/]
 ];
 for(const [name,capture] of cases){
  const start=moduleSource.indexOf("async function "+name+"("),next=moduleSource.indexOf("\nasync function ",start+10);
  const body=moduleSource.slice(start,next<0?undefined:next);
  assert.match(body,capture);
  assert.match(body,/if\(!isCurrent\(\)\)return/);
 }
 const projects=moduleSource.slice(moduleSource.indexOf("async function myshiftCompanyLoadProjects("),moduleSource.indexOf("\nasync function ",moduleSource.indexOf("async function myshiftCompanyLoadProjects(")+10));
 assert.doesNotMatch(projects,/a\.user_id===myshiftCloudUser\.id/);
 const files=moduleSource.slice(moduleSource.indexOf("async function myshiftCompanyJobFileLoadData("),moduleSource.indexOf("\nasync function ",moduleSource.indexOf("async function myshiftCompanyJobFileLoadData(")+10));
 assert.match(files,/project\.organization_id!==orgId/);
 assert.match(files,/\.eq\("organization_id",orgId\)/);
 const notifications=moduleSource.slice(moduleSource.indexOf("async function myshiftCompanyLoadNotifications("),moduleSource.indexOf("\nasync function ",moduleSource.indexOf("async function myshiftCompanyLoadNotifications(")+10));
 assert.match(notifications,/org=organizationId,user=userId/);
});


test("CÉGES JOB FILE rövid aláírt link-élettartamot és projektváltás elleni védelmet használ",()=>{
 const previewStart=moduleSource.indexOf("async function myshiftCompanyJobFilePreview(");
 const previewEnd=moduleSource.indexOf("\nfunction myshiftCompanyJobFileClosePreview(",previewStart);
 const preview=moduleSource.slice(previewStart,previewEnd);
 assert.match(preview,/createSignedUrl\(file\.storage_path,120\)/);
 assert.match(preview,/myshiftCompanyJobFileProjectId===projectId/);
 assert.match(preview,/file\.project_id!==projectId/);
 assert.match(preview,/if\(!isCurrent\(\)\).*myshiftCompanyJobFileClosePreview/);

 const downloadStart=moduleSource.indexOf("async function myshiftCompanyJobFileDownload(");
 const downloadEnd=moduleSource.indexOf("\nasync function ",downloadStart+10);
 const download=moduleSource.slice(downloadStart,downloadEnd);
 assert.match(download,/createSignedUrl\(file\.storage_path,60\)/);
 assert.match(download,/myshiftCompanyJobFileProjectId===projectId/);
 assert.match(download,/file\?\.project_id===projectId/);
 assert.match(download,/if\(!isCurrent\(\)\)\{try\{popup\.close\(\)/);

 const vaultPreviewStart=moduleSource.indexOf("async function myshiftCompanyVaultPreview(");
 const vaultPreviewEnd=moduleSource.indexOf("\nasync function ",vaultPreviewStart+10);
 const vaultPreview=moduleSource.slice(vaultPreviewStart,vaultPreviewEnd);
 assert.match(vaultPreview,/createSignedUrl\(file\.storage_path,300\)/);
 const vaultDownloadStart=moduleSource.indexOf("async function myshiftCompanyVaultDownload(");
 const vaultDownloadEnd=moduleSource.indexOf("\nfunction ",vaultDownloadStart+10);
 const vaultDownload=moduleSource.slice(vaultDownloadStart,vaultDownloadEnd);
 assert.match(vaultDownload,/createSignedUrl\(file\.storage_path,120\)/);
});


test("CÉGES keeps its organization preference namespace separate from SAJÁT owner storage",()=>{
 assert.doesNotMatch(moduleSource,/myshift_sajat_owner_v1|myshift_sajat_job_file_v1|myshift_sajat_auto_backups_v1/);
 assert.match(moduleSource,/myshift_ceges_org_/);
});


test("CÉGES Service Worker precaches only company and shared runtime assets",()=>{
 const serviceWorker=fs.readFileSync(path.join(root,"service-worker.js"),"utf8");
 const shellMatch=serviceWorker.match(/const APP_SHELL\s*=\s*(\[[\s\S]*?\]);/);
 assert.ok(shellMatch,"CÉGES Service Worker must declare its own app shell");
 const shell=Function("return "+shellMatch[1])();
 assert.ok(shell.includes("./index.html"));
 assert.ok(shell.includes("./company.js"));
 assert.ok(shell.includes("../shared/runtime.js"));
 for(const forbidden of [
  "../sajat/index.html",
  "../sajat/personal-app-lock.js",
  "../sajat/indexeddb-migration.js",
  "../ceges/index.html",
  "../kozponti/index.html",
  "../kozponti/central.js",
  "../kozponti/central-access-policy.js"
 ]) assert.ok(!shell.includes(forbidden),"CÉGES cache must not include "+forbidden);
 assert.match(serviceWorker,/const CACHE_PREFIX\s*=\s*"myshift-ceges-pwa-"/);
});


test("CÉGES navigation uses a desktop sidebar and a fixed SAJÁT-style mobile bottom bar", () => {
  const shellCss = fs.readFileSync(path.join(root, "company-shell.css"), "utf8");
  assert.match(entry, /<head>[\s\S]*<link rel="stylesheet" href="\.\/company-shell\.css">[\s\S]*<\/head>/);
  assert.match(entry, /<nav class="glass-nav"/);
  assert.match(shellCss, /@media\(min-width:761px\)/);
  assert.match(shellCss, /@media\(max-width:760px\)/);
  assert.match(shellCss, /position:fixed!important;left:0!important;right:0!important;top:auto!important;bottom:0!important/);
  assert.match(shellCss, /nav\.glass-nav>\.nav-group\.mobile-open\{display:flex!important\}/);
  assert.match(shellCss, /padding:12px 12px calc\(104px \+ env\(safe-area-inset-bottom\)\)/);
  assert.doesNotMatch(shellCss, /grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});

test("CÉGES service worker cache version advances when shell navigation assets change", () => {
  const serviceWorker = fs.readFileSync(path.join(root, "service-worker.js"), "utf8");
  assert.match(serviceWorker, /const CACHE_VERSION = "v62"/);
  assert.ok(serviceWorker.includes("./company-shell.css"));
});


test("company shell hides inactive panels and the authentication card after sign-in", () => {
  const shellCss = fs.readFileSync(path.join(root, "company-shell.css"), "utf8");
  assert.ok(shellCss.includes(".hidden{display:none!important}") || (shellCss.includes(".hidden") && shellCss.includes("display:none!important")));
  assert.ok(moduleSource.includes('$("companyAuthPanel")?.classList.add("hidden")'));
  assert.ok(moduleSource.includes('queryAll(".page").forEach(section=>{'));
  assert.ok(moduleSource.includes('section.classList.add("hidden")'));
  assert.ok(moduleSource.includes('myshiftCompanyShowPage("home")'));
});

test("company navigation permission selectors target the actual glass navigation", () => {
  assert.ok(moduleSource.includes('querySelector("nav.glass-nav .garage-nav-group")'));
  assert.ok(moduleSource.includes('querySelector(\'nav.glass-nav button[data-page="inspection-expiries"]\')'));
  assert.ok(!moduleSource.includes(".company-shell-nav"));
});


test("CÉGES full premium visual system is loaded after existing styles and isolated to the company app",()=>{
 const premium=fs.readFileSync(path.join(root,"company-full-premium.css"),"utf8");
 const entry=fs.readFileSync(path.join(root,"index.html"),"utf8");
 const serviceWorker=fs.readFileSync(path.join(root,"service-worker.js"),"utf8");
 assert.match(entry,/company-mobile-command\.css[\s\S]*company-full-premium\.css\?v=62/);
 assert.ok(serviceWorker.includes('"./company-full-premium.css"'));
 assert.match(premium,/body\.myshift-company-active/);
 assert.match(premium,/@media\(max-width:760px\)/);
 assert.match(premium,/@media\(min-width:1500px\)/);
 assert.match(premium,/company-project-detail-dialog/);
 assert.match(premium,/company-audit-toolbar/);
 assert.doesNotMatch(premium,/(^|[,}])\s*(?:html|body|:root)\s*\{/m);
});
