"use strict";

const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const test=require("node:test");

const root=__dirname;
const entry=fs.readFileSync(path.join(root,"index.html"),"utf8");
const moduleSource=fs.readFileSync(path.join(root,"personal-shell.js"),"utf8");
const bootstrap=fs.readFileSync(path.join(root,"personal-bootstrap.js"),"utf8");
const appLock=fs.readFileSync(path.join(root,"personal-app-lock.js"),"utf8");
const serviceWorker=fs.readFileSync(path.join(root,"service-worker.js"),"utf8");
const dashboardUtils=fs.readFileSync(path.join(root,"personal-dashboard-utils.js"),"utf8");

test("SAJÁT entry loads the extracted desktop shell script at its original point",()=>{
 const scriptPosition=entry.indexOf('<script src="./personal-shell.js"></script>');
 const mainPosition=entry.indexOf("<main>");
 assert.ok(scriptPosition>=0,"personal-shell.js must be loaded by the SAJÁT entry");
 assert.ok(mainPosition>scriptPosition,"desktop shell script must run before main content");
 assert.doesNotMatch(entry,/Desktop sidebar stays permanently expanded/);
});

test("SAJÁT identity bootstrap executes before external runtime scripts",()=>{
 const bootstrapTag=entry.indexOf('<script src="./personal-bootstrap.js"></script>');
 const runtimeTag=entry.indexOf('<script src="../shared/runtime.js"></script>');
 assert.ok(bootstrapTag>=0,"personal bootstrap must be loaded");
 assert.ok(runtimeTag>bootstrapTag,"personal identity must be set before shared runtime");
 assert.match(bootstrap,/window\.MYSHIFT_APP_KIND = "sajat"/);
 assert.doesNotMatch(bootstrap,/myshift_sajat_last_workspace_v1/);
 assert.doesNotMatch(bootstrap,/myshift_company_org_|myshift_platform/);
});

test("desktop shell keeps its desktop-only and navigation-group behavior",()=>{
 assert.match(moduleSource,/nav\.glass-nav/);
 assert.match(moduleSource,/min-width: 761px/);
 assert.match(moduleSource,/\.nav-group/);
 assert.match(moduleSource,/is-collapsed/);
 assert.match(moduleSource,/is-expanded/);
 assert.match(moduleSource,/nav-group-label/);
 assert.match(moduleSource,/removeAttribute\('aria-expanded'\)/);
});

test("SAJÁT service worker precaches the extracted shell module",()=>{
 assert.match(serviceWorker,/\"\.\/personal-shell\.js\"/);
});

test("SAJÁT app lock is loaded at the original end-of-body execution point",()=>{
 const lockTag=entry.indexOf('<script src="./personal-app-lock.js"></script>');
 const bodyEnd=entry.lastIndexOf("</body>");
 assert.ok(lockTag>=0,"personal app lock module must be loaded");
 assert.ok(bodyEnd>lockTag,"personal app lock must run after the page markup");
 assert.doesNotMatch(entry,/<script id="myshift-personal-app-lock">/);
 assert.match(serviceWorker,/"\.\/personal-app-lock\.js"/);
 assert.doesNotMatch(appLock,/myshift_sajat_last_workspace_v1/);
 assert.doesNotMatch(appLock,/myshift-company-active|myshift-platform-active/);
 
 assert.match(appLock,/myshiftSelectWorkspace/);
 assert.match(appLock,/myshiftRestoreWorkspace/);
 assert.doesNotMatch(appLock,/myshift_company_org_|myshift_platform_/);
});

test("SAJÁT app boundary stylesheet is loaded and precached",()=>{
 const css=fs.readFileSync(path.join(root,"personal-app-boundary.css"),"utf8");
 const linkPosition=entry.indexOf('<link rel="stylesheet" href="./personal-app-boundary.css">');
 const bodyEnd=entry.lastIndexOf("</body>");
 assert.ok(linkPosition>=0,"personal boundary stylesheet must be linked");
 assert.ok(bodyEnd>linkPosition,"personal boundary stylesheet must retain its original late-cascade position before body end");
 assert.doesNotMatch(entry,/<style id="myshift-personal-app-boundary">/);
 assert.match(serviceWorker,/"\.\/personal-app-boundary\.css"/);
 assert.match(css,/body\.myshift-app-sajat/);
 assert.match(css,/\.workspace-switch-row/);
 assert.match(css,/#workspaceSwitcherDialog/);
 assert.doesNotMatch(css,/#myshiftHeaderNotificationButton|\.myshift-header-notification-button/);
 assert.match(css,/\[id\^="company"\]/);
 assert.match(css,/\[id\^="platform"\]/);
});

test("SAJÁT typography stylesheet preserves the global type scale and offline loading",()=>{
 const css=fs.readFileSync(path.join(root,"personal-typography.css"),"utf8");
 const link=entry.indexOf('<link rel="stylesheet" href="./personal-typography.css">');
 const nextStyle=entry.indexOf('<style id="myshift-icon-button-polish">');
 assert.ok(link>=0,"typography stylesheet must be linked");
 assert.ok(nextStyle>link,"typography stylesheet must retain its cascade position");
 assert.doesNotMatch(entry,/<style id="myshift-typography-system">/);
 assert.match(serviceWorker,/"\.\/personal-typography\.css"/);
 assert.match(css,/--ms-font-family/);
 assert.match(css,/--ms-type-page-title/);
 assert.match(css,/font-family:var\(--ms-font-family\)!important/);
 assert.match(css,/@media\(max-width:760px\)/);
});

test("SAJÁT navigation stylesheet keeps desktop-only personal navigation density",()=>{
 const css=fs.readFileSync(path.join(root,"personal-navigation.css"),"utf8");
 const link=entry.indexOf('<link rel="stylesheet" href="./personal-navigation.css">');
 const boundary=entry.indexOf('<link rel="stylesheet" href="./personal-app-boundary.css">');
 assert.ok(link>=0,"personal navigation stylesheet must be linked");
 assert.ok(boundary>link,"navigation stylesheet must retain its cascade order before app boundary rules");
 assert.doesNotMatch(entry,/<style id="myshift-personal-navigation-density-v2">/);
 assert.match(serviceWorker,/"\.\/personal-navigation\.css"/);
 assert.match(css,/@media\s*\(min-width:\s*761px\)/);
 assert.match(css,/body\.myshift-app-sajat nav\.glass-nav/);
 assert.match(css,/nav\.glass-nav \.nav-group/);
 assert.match(css,/nav\.glass-nav button/);
 assert.match(css,/Mobile submenu keeps the original popup panel rules/);
});

test("SAJÁT header workspace stylesheet preserves its late cascade position and offline loading",()=>{
 const css=fs.readFileSync(path.join(root,"personal-header-workspace.css"),"utf8");
 const link=entry.indexOf('<link rel="stylesheet" href="./personal-header-workspace.css">');
 const appLock=entry.indexOf('<script src="./personal-app-lock.js"></script>');
 assert.ok(link>=0,"header workspace stylesheet must be linked");
 assert.ok(appLock>link,"header workspace stylesheet must retain its late cascade position");
 assert.doesNotMatch(entry,/<style id="myshift-header-user-workspace-inline-v1">/);
 assert.match(serviceWorker,/const CACHE_VERSION = "v[0-9]+"/);
 assert.match(serviceWorker,/"\.\/personal-header-workspace\.css"/);
 assert.match(css,/Fejléc: emberke \+ név \+ munkaterület egy sorban/);
 assert.match(css,/header \.brand-user/);
 assert.match(css,/header \.workspace-switch-row/);
 assert.match(css,/header \.cloud-connection-status/);
});

test("SAJÁT header notification and connection-status styles preserve cascade and offline loading",()=>{
 const css=fs.readFileSync(path.join(root,"personal-header-notifications.css"),"utf8");
 const link=entry.indexOf('<link rel="stylesheet" href="./personal-header-notifications.css">');
 const workspace=entry.indexOf('<link rel="stylesheet" href="./personal-header-workspace.css">');
 assert.ok(link>=0,"header notification stylesheet must be linked");
 assert.ok(workspace>link,"notification styles must remain before the header workspace refinements");
 assert.doesNotMatch(entry,/<style id="myshift-header-(profile-notifications-v1|avatar-status-fix)">/);
 assert.match(serviceWorker,/const CACHE_VERSION = "v[0-9]+"/);
 assert.match(serviceWorker,/"\.\/personal-header-notifications\.css"/);
 assert.match(css,/header \.brand-user \.myshift-header-notification-button/);
 assert.match(css,/header \.connection-status-group/);
 assert.match(css,/@media\(max-width:760px\)/);
 assert.match(css,/@media\(max-width:600px\)/);
});

test("SAJÁT no longer loads or precaches platform-admin presentation assets",()=>{
 assert.doesNotMatch(entry,/personal-platform-admin\.css/);
 assert.doesNotMatch(serviceWorker,/"\.\/personal-platform-admin\.css"/);
 assert.doesNotMatch(entry,/#platform-admin|\.platform-(?:dashboard|org-|user-)/);
 assert.equal(fs.existsSync(path.join(root,"personal-platform-admin.css")),false,"orphaned platform-admin stylesheet must be removed from SAJÁT");
 assert.match(serviceWorker,/const CACHE_VERSION = "v[0-9]+"/);
});

test("SAJÁT work utilities load after time helpers and before legacy consumers",()=>{
 const moduleTag='<script src="./personal-work-utils.js"></script>';
 const modulePosition=entry.indexOf(moduleTag);
 const timePosition=entry.indexOf('<script src="./personal-time-utils.js"></script>');
 const mainPosition=entry.indexOf("<script>");
 assert.ok(modulePosition>timePosition,"work utilities must follow the time utility module");
 assert.ok(mainPosition>modulePosition,"work utilities must load before their legacy consumers");
 for(const declaration of ["function fmt(n){","function money(n){","function hours(e){","function overtime(e){"]){
  assert.equal(entry.includes(declaration),false,"legacy inline declaration removed: "+declaration);
 }
 assert.ok(/const CACHE_VERSION = "v[0-9]+"/.test(serviceWorker));
 assert.ok(serviceWorker.includes('"./personal-work-utils.js"'));
});

test("SAJÁT time utilities load before the legacy application script and are cached offline",()=>{
 const moduleTag='<script src="./personal-time-utils.js"></script>';
 const modulePosition=entry.indexOf(moduleTag);
 const dataPosition=entry.indexOf('<script src="./personal-data-utils.js"></script>');
 const mainPosition=entry.indexOf("<script>");
 assert.ok(modulePosition>dataPosition,"time utilities must follow the data utility module");
 assert.ok(mainPosition>modulePosition,"time utilities must load before their legacy consumers");
 assert.equal(entry.includes("function timeMinutes(value){"),false);
 assert.equal(entry.includes("function minutesTime(value){"),false);
 assert.ok(/const CACHE_VERSION = "v[0-9]+"/.test(serviceWorker));
 assert.ok(serviceWorker.includes('"./personal-time-utils.js"'));
});

test("SAJÁT paginated data helper loads before the legacy application script and is cached offline",()=>{
 const moduleTag='<script src="./personal-data-utils.js"></script>';
 const modulePosition=entry.indexOf(moduleTag);
 const mainPosition=entry.indexOf("<script>");
 assert.ok(modulePosition>=0,"personal data utility module must be loaded");
 assert.ok(mainPosition>modulePosition,"data utility must load before its legacy consumers");
 assert.equal(entry.includes("async function myshiftFetchAllRows("),false);
 assert.ok(/const CACHE_VERSION = "v[0-9]+"/.test(serviceWorker));
 assert.ok(serviceWorker.includes('"./personal-data-utils.js"'));
});

test("SAJÁT calendar utilities load before the legacy application script and are cached offline",()=>{
 const moduleTag='<script src="./personal-calendar-utils.js"></script>';
 const modulePosition=entry.indexOf(moduleTag);
 const timePosition=entry.indexOf('<script src="./personal-time-utils.js"></script>');
 const mainPosition=entry.indexOf("<script>");
 assert.ok(modulePosition>timePosition,"calendar utilities must follow the time utility module");
 assert.ok(mainPosition>modulePosition,"calendar utilities must load before their legacy consumers");
 assert.equal(entry.includes("function getHungarianEasterSunday(year){"),false);
 assert.match(serviceWorker,/"\.\/personal-calendar-utils\.js"/);
 assert.match(serviceWorker,/const CACHE_VERSION = "v[0-9]+"/);
});

test("SAJÁT dashboard helpers are extracted, loaded, and cached offline",()=>{
 const moduleTag=entry.indexOf('<script src="./personal-dashboard-utils.js"></script>');
 const mainPosition=entry.indexOf("<main>");
 assert.ok(moduleTag>=0,"dashboard utility module must be loaded");
 assert.ok(mainPosition>moduleTag,"dashboard helpers must load before dashboard markup");
 assert.doesNotMatch(entry,/function metricHTML\s*\(/);
 assert.doesNotMatch(entry,/function animateCountUps\s*\(/);
 assert.match(serviceWorker,/"\.\/personal-dashboard-utils\.js"/);
 assert.match(serviceWorker,/const CACHE_VERSION = "v[0-9]+"/);
});

test("SAJÁT yearly heatmap renderer is isolated in the dashboard utility module",()=>{
 assert.match(entry,/function buildYearHeatmap\(year\)\s*\{\s*return window\.MYSHIFT_PERSONAL_DASHBOARD_UTILS\.buildYearHeatmap\(/);
 assert.match(entry,/MYSHIFT_PERSONAL_DASHBOARD_UTILS\.buildYearHeatmap\(/);
 assert.match(dashboardUtils,/function buildYearHeatmap\(year, entries, escapeHtml\)/);
});

test("SAJÁT yearly heatmap renderer is isolated in the dashboard utility module",()=>{
 assert.match(entry,/function buildYearHeatmap\(year\)\s*\{\s*return window\.MYSHIFT_PERSONAL_DASHBOARD_UTILS\.buildYearHeatmap\(/);
 assert.match(dashboardUtils,/function buildYearHeatmap\(year, entries, escapeHtml\)/);
});

test("SAJÁT achievement preview renderer is isolated in the dashboard utility module",()=>{
 assert.match(entry,/function renderAchievementsPreview\(\)\s*\{\s*const host=\$\("achievementPreview"\),toggle=\$\("achievementsEnabled"\);[\s\S]*?MYSHIFT_PERSONAL_DASHBOARD_UTILS\.achievementPreviewHTML\(/);
 assert.match(dashboardUtils,/function achievementPreviewHTML\(enabled, works, drives, hours, fmt\)/);
});

test("SAJÁT watchdog renderer is isolated in the dashboard utility module",()=>{
 assert.match(entry,/function renderWatchdog\(\)\s*\{\s*const host=\$\("watchdogHint"\);if\(!host\)return;\s*host\.innerHTML=window\.MYSHIFT_PERSONAL_DASHBOARD_UTILS\.watchdogHTML\(getWatchdogIssues\(\)\);/);
 assert.match(dashboardUtils,/function watchdogHTML\(issues\)/);
});

test("SAJÁT watchdog issue analysis is isolated in the dashboard utility module",()=>{
 assert.match(entry,/function getWatchdogIssues\(\)\s*\{\s*return window\.MYSHIFT_PERSONAL_DASHBOARD_UTILS\.getWatchdogIssues\(\s*works,drives,hours,duration\s*\);\s*\}/);
 assert.match(dashboardUtils,/function getWatchdogIssues\(works, drives, hours, duration\)/);
});

test("SAJÁT daily timeline renderer delegates its view to the dashboard utility module",()=>{
 assert.match(entry,/function renderDailyTimeline\(\)\s*\{[\s\S]*?MYSHIFT_PERSONAL_DASHBOARD_UTILS\.buildDailyTimelineView\(/);
 assert.match(dashboardUtils,/function buildDailyTimelineView\(date, works, drives, helpers\)/);
});

test("SAJÁT home dashboard aggregation and markup are delegated to dashboard utilities",()=>{
 assert.match(entry,/buildHomeDashboardView\(\s*now,es,works,drives,projects/);
 assert.match(dashboardUtils,/function buildHomeDashboardView\(now, monthEntries, allWorks, drives, projects, helpers\)/);
});

test("SAJÁT yearly dashboard aggregation is delegated to the dashboard utility module",()=>{
 assert.match(entry,/function renderYearly\(\)\s*\{[\s\S]*?MYSHIFT_PERSONAL_DASHBOARD_UTILS\.buildYearlyDashboardView\(/);
 assert.match(dashboardUtils,/function buildYearlyDashboardView\(year, entries, helpers\)/);
});

test("SAJÁT statistics dashboard aggregation is delegated to the dashboard utility module",()=>{
 assert.match(entry,/function renderStatistics\(\)\s*\{[\s\S]*?MYSHIFT_PERSONAL_DASHBOARD_UTILS\.buildStatisticsDashboardView\(/);
 assert.match(dashboardUtils,/function buildStatisticsDashboardView\(month, getMonthEntries, allWorks, drives, helpers\)/);
});

test("SAJÁT monthly report generation delegates to dashboard utilities",()=>{
 assert.match(entry,/function exportStatisticsReport\(\)\s*\{[\s\S]*?MYSHIFT_PERSONAL_DASHBOARD_UTILS\.buildMonthlyReportView\(/);
 assert.match(dashboardUtils,/function buildMonthlyReportView\(month, employeeName, entries, drives, helpers\)/);
});

test("personal app contains no platform-admin company-role override",()=>{
  const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
  assert.doesNotMatch(html,/myshiftIsPlatformAdmin|myshift_platform_update_company_member_role_by_id|myshift_set_org_owner_capability|myshiftCompanySetOwnerCapability/);
   assert.doesNotMatch(html,/canManageMember=canEditMembers/);
   assert.doesNotMatch(html,/myshiftCompanyCanManageWorkGroups/);
});

test("SAJÁT authenticated owner storage session loads after shared Auth and is precached",()=>{
 const runtime=entry.indexOf('<script src="../shared/runtime.js"></script>');
 const ownerStorage=entry.indexOf('<script src="owner-storage.js"></script>');
 const ownerBridge=entry.indexOf('<script src="owner-storage-bridge.js"></script>');
 const ownerSession=entry.indexOf('<script src="owner-storage-session.js"></script>');
 assert.ok(runtime>=0&&ownerStorage>runtime&&ownerBridge>ownerStorage&&ownerSession>ownerBridge);
 assert.ok(serviceWorker.includes("\"./owner-storage-session.js\""));
 assert.ok(serviceWorker.includes("\"./owner-storage-bridge.js\""));
 const ownerRouting=entry.indexOf('<script src="owner-cloud-routing.js"></script>');
 assert.ok(ownerRouting>ownerSession,"read-only cloud routing gate must load after authenticated owner session");
 assert.ok(serviceWorker.includes("\"./owner-cloud-routing.js\""));
});

test("SAJÁT does not load or precache company-only permission utilities",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const worker=fs.readFileSync(path.join(__dirname,"service-worker.js"),"utf8");
 assert.doesNotMatch(html,/company-invitation-utils\.js|company-membership-policy\.js|personal-company-utils\.js/);
 assert.doesNotMatch(worker,/company-invitation-utils\.js|company-membership-policy\.js|personal-company-utils\.js/);
 assert.equal(fs.existsSync(path.join(__dirname,"personal-company-utils.js")),false);
 assert.match(worker,/const CACHE_VERSION = "v[0-9]+"/);
});

test("CÉGES standalone shell retains its shared invitation and membership policies",()=>{
 const company=fs.readFileSync(path.join(root,"..","ceges","index.html"),"utf8");
 const worker=fs.readFileSync(path.join(root,"..","ceges","service-worker.js"),"utf8");
 for(const file of ["company-invitation-utils.js","company-membership-policy.js"]){
  assert.ok(company.includes('../shared/'+file),file+" must remain loaded by CÉGES");
  assert.ok(worker.includes('../shared/'+file),file+" must remain available offline in CÉGES");
 }
});

test("SAJÁT loads the shared DOM namespace before its inline DOM consumers",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const worker=fs.readFileSync(path.join(__dirname,"service-worker.js"),"utf8");
 const runtimeAt=html.indexOf('<script src="../shared/runtime.js"></script>');
 const domAt=html.indexOf('<script src="../shared/dom.js"></script>');
 const inlineAt=html.indexOf('const $=id=>window.MYSHIFT_DOM.getElementById(id);');
 assert.ok(runtimeAt>=0&&domAt>runtimeAt&&domAt<inlineAt);
 assert.match(html,/const myshiftFetchAllRows=\(\.\.\.args\)=>window\.MYSHIFT_DOM\.fetchAllRows\(\.\.\.args\)/);
 assert.match(html,/const queryAll=selector=>window.MYSHIFT_DOM.querySelectorAll\(selector\)/);
 assert.doesNotMatch(html,/document\.querySelectorAll\(/);
 assert.ok(worker.includes('"../shared/dom.js"'));
 assert.match(worker,/const CACHE_VERSION = "v[0-9]+"/);
});


test("SAJÁT pagination delegates to shared DOM loaded before personal data utilities",()=>{
 const sharedDom=fs.readFileSync(path.join(root,"..","shared","dom.js"),"utf8");
 const dataUtils=fs.readFileSync(path.join(root,"personal-data-utils.js"),"utf8");
 const sharedDomTag=entry.indexOf('<script src="../shared/dom.js"></script>');
 const dataUtilsTag=entry.indexOf('<script src="./personal-data-utils.js"></script>');
 assert.ok(sharedDomTag>=0&&dataUtilsTag>sharedDomTag,"shared DOM must load before personal data utilities");
 assert.match(dataUtils,/window\.MYSHIFT_DOM\.fetchAllRows\(\.\.\.args\)/);
 assert.match(dataUtils,/window\.MYSHIFT_PERSONAL_DATA_UTILS = Object\.freeze\(\{ fetchAllRows, escapeHtml \}\)/);
 assert.match(sharedDom,/async function fetchAllRows\(queryFactory,pageSize=1000\)/);
 assert.doesNotMatch(dataUtils,/for\s*\(let from\s*=\s*0/);
});


test("SAJÁT element lookup delegates to shared DOM namespace",()=>{
 const html=fs.readFileSync(path.join(root,"index.html"),"utf8");
 const sharedDom=fs.readFileSync(path.join(root,"..","shared","dom.js"),"utf8");
 assert.match(html,/const \$=id=>window\.MYSHIFT_DOM\.getElementById\(id\)/);
 assert.match(sharedDom,/function getElementById\(id\)/);
 assert.match(sharedDom,/global\.MYSHIFT_DOM=Object\.freeze\(\{getElementById,querySelectorAll,fetchAllRows,escapeHtml\}\)/);
});


test("SAJÁT no longer persists legacy workspace mode or exposes company-mode navigation",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const bootstrap=fs.readFileSync(path.join(__dirname,"personal-bootstrap.js"),"utf8");
 const lock=fs.readFileSync(path.join(__dirname,"personal-app-lock.js"),"utf8");
 const navigation=fs.readFileSync(path.join(__dirname,"personal-navigation.css"),"utf8");
 assert.doesNotMatch(bootstrap,/myshift_sajat_last_workspace_v1/);
 assert.doesNotMatch(lock,/myshift_sajat_last_workspace_v1|myshift-company-active|myshift-platform-active/);
 assert.doesNotMatch(html,/myshift_sajat_last_workspace_v1|myshift-company-active|myshift-platform-active|desktopCompany|selectedGroup/);
 assert.match(html,/<body class="myshift-app-sajat">/);
 assert.match(navigation,/body\.myshift-app-sajat nav\.glass-nav/);
 assert.doesNotMatch(navigation,/myshift-company-active|myshift-platform-active/);
});

test("SAJÁT workspace routing is owned only by the standalone app lock",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const lock=fs.readFileSync(path.join(__dirname,"personal-app-lock.js"),"utf8");
 const worker=fs.readFileSync(path.join(__dirname,"service-worker.js"),"utf8");
 assert.doesNotMatch(html,/function myshiftSelectWorkspace/);
 assert.match(lock,/workspace\s*===\s*"company"[\s\S]*?window\.location\.assign\("\.\.\/ceges\/"\)/);
 assert.match(lock,/if\s*\(\s*workspace\s*!==\s*"personal"\s*\)\s*return/);
 assert.match(worker,/CACHE_VERSION = "v[0-9]+"/);
});


test("SAJÁT cloud sync is independent from legacy company workspace access",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const syncStart=html.indexOf("async function myshiftCloudCheckRemoteCore(context)");
 const syncEnd=html.indexOf("\n}",syncStart)+2;
 const syncSource=html.slice(syncStart,syncEnd);
 assert.ok(!syncSource.includes("myshiftCompanyVerifyActiveAccess"));
 assert.ok(!syncSource.includes("myshiftCurrentWorkspace"));
 assert.ok(!html.includes("function myshiftCurrentWorkspace"));
 assert.ok(!html.includes("async function myshiftCompanyVerifyActiveAccess"));
 assert.ok(!html.includes("MYSHIFT_WORKSPACE_KEY"));
});

test("SAJÁT no longer ships an orphan company notification navigation handler",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 assert.ok(!html.includes("function myshiftCompanyOpenNotifications("));
 const lock=fs.readFileSync(path.join(__dirname,"personal-app-lock.js"),"utf8");
 assert.match(lock,/workspace\s*===\s*"company"[\s\S]*?window\.location\.assign\("\.\.\/ceges\/"\)/);
});


test("SAJÁT no longer ships orphan company organization-selection or approval handlers",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 assert.ok(!html.includes("async function myshiftCompanySelectOrganization("));
 assert.ok(!html.includes("myshiftCompanySetWorkApprovalRequired"));
});

test("SAJÁT owner capture remains explicit and storage migration stays inactive",()=>{
 assert.match(entry,/myshiftCloudCaptureLegacyOwnerStorage\(userId\)/);
 assert.match(entry,/sessionApi\.captureLegacySnapshot\(\)/);
 assert.match(entry,/state\?\.ready\|\|state\.ownerId!==userId/);
 assert.doesNotMatch(entry,/<script[^>]+storage-migration\.js/i);
 assert.match(entry,/<script src="owner-storage-bridge\.js"><\/script>/);
 assert.match(entry,/<script src="owner-storage-session\.js"><\/script>/);
});


test("SAJÁT cloud apply, pull, upload and remote polling require a current owner-bound route",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 assert.match(html,/function myshiftCloudResolveOwnerRoute\(/);
 assert.match(html,/function myshiftCloudRequireOwnerRoute\(/);
 assert.match(html,/function myshiftCloudApply\(data,lifecycleContext=null\)\{const ownerRoute=myshiftCloudRequireOwnerRoute\(\)/);
 const upload=html.slice(html.indexOf("async function myshiftCloudUploadCore("),html.indexOf("async function myshiftCloudPrepareLifecycleSession("));
 assert.match(upload,/const ownerRoute=myshiftCloudResolveOwnerRoute\(uploadUserId\)/);
 assert.match(upload,/ownerRoute\.isCurrent\(\)/);
 const pull=html.slice(html.indexOf("async function myshiftCloudSyncNowCore("),html.indexOf("async function myshiftCloudSyncNow\("));
 assert.match(pull,/const ownerRoute=myshiftCloudResolveOwnerRoute\(syncUserId\)/);
 assert.match(pull,/ownerRoute\.isCurrent\(\)/);
 const poll=html.slice(html.indexOf("async function myshiftCloudCheckRemoteCore("),html.indexOf("async function myshiftCloudCheckRemote\("));
 assert.match(poll,/const ownerRoute=myshiftCloudResolveOwnerRoute\(checkUserId\)/);
 assert.match(poll,/ownerRoute\.isCurrent\(\)/);
});


test("SAJÁT startup does not read personal legacy data before owner verification",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 assert.match(html,/let works=\[\];\s*let drives=\[\];\s*let garageVehicles=\[\];/);
 assert.match(html,/function myshiftCloudHydrateLegacyForOwner\(userId,\{claimUnowned=false\}=\{\}\)/);
 assert.match(html,/ownerBefore!==userId&&!\(claimUnowned&&ownerBefore===null\)/);
 assert.match(html,/keys\.some\(key=>first\[key\]!==second\[key\]\)/);
 assert.match(html,/localStorage\.getItem\(myshiftCloudOwnerKey\)===session\.user\.id\|\|myshiftCloudHasOwnerSnapshot\(session\.user\.id\)\)\{const hydrated=myshiftCloudHydrateLegacyForOwner/);
 assert.match(html,/myshiftCloudHydrateLegacyForOwner\(userId,\{claimUnowned:true\}\)/);
 assert.doesNotMatch(html,/^let works=JSON\.parse\(localStorage\.getItem\("works"\)/m);
 assert.doesNotMatch(html,/^restoreDriveGpsSession\(\);/m);
});


test("SAJÁT auth identity changes clear prior-owner data from memory without deleting local archives",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 assert.match(html,/function myshiftCloudClearInMemoryPersonalData\(\)/);
 assert.match(html,/works=\[\];drives=\[\];projects=\[\];garageVehicles=\[\];personalNotifications=\[\];settings=\{commuteDistance:0,commuteRate:30,kmRate:7\}/);
 assert.match(html,/if\(identityChanged\)\{myshiftCloudReady=false;myshiftCloudCancelPending\(\);myshiftCloudPending=null;myshiftCloudLastRemoteUpdatedAt=null;myshiftCloudBaseline=null;myshiftCloudBaselineOwnerId=null;myshiftCloudClearInMemoryPersonalData\(\);\}/);
 assert.match(html,/navigator\.geolocation\.clearWatch\(driveGpsWatch\)/);
 assert.doesNotMatch(html,/function myshiftCloudClearInMemoryPersonalData\(\)\{[^}]*localStorage\.removeItem/s);
});


test("SAJÁT account-switch archive is owner-scoped and retains shared legacy keys",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const archive=html.slice(html.indexOf("function myshiftCloudArchiveAndSwitch(){"),html.indexOf("async function myshiftCloudUploadWithRetry("));
 assert.match(archive,/const ownerRoute=myshiftCloudResolveOwnerRoute\(userId\)/);
 assert.match(archive,/ownerRoute\.storage\.listKeys\(\)/);
 assert.match(archive,/ownerRoute\.storage\.setItem\(localArchiveKey,localArchivePayload\)/);
 assert.match(archive,/ownerRoute\.storage\.getItem\(localArchiveKey\)!==localArchivePayload/);
 assert.match(archive,/currentOwnerKeys\.length!==ownerKeys\.length/);
 assert.match(archive,/account_archive_v1_/);
 assert.doesNotMatch(archive,/localStorage\.setItem\(localArchiveKey/);
 assert.doesNotMatch(archive,/localStateKeys\.forEach\(key=>localStorage\.removeItem/);
 assert.match(archive,/Legacy\/global keys are retained as read-only migration inputs/);
});
 
test("SAJÁT local business writes require a current authenticated owner but not completed remote sync",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 assert.match(html,/function myshiftCloudCanWriteLocalState\(\)/);
 assert.match(html,/route\.ownerId!==myshiftCloudUser\?\.id/);
 assert.doesNotMatch(html,/function myshiftCloudCanWriteLocalState\(\)\{[\s\S]*?myshiftCloudReady!==true/);
 assert.match(html,/localStorage\.getItem\(myshiftCloudOwnerKey\)===route\.ownerId&&route\.isCurrent\(\)/);
 assert.ok(html.includes("function persist(){"));
 assert.ok(html.includes('myshiftSetSaveIssue("local"'));
 assert.match(html,/function saveSettings\(\)\{\s*if\(!myshiftCloudCanWriteLocalState\(\)\)return myshiftCloudBlockUnownedLocalWrite\(\)/);
 assert.match(html,/function importBackup\(event\)\{\s*if\(!myshiftCloudCanWriteLocalState\(\)\)return myshiftCloudBlockUnownedLocalWrite\(\)/);
 assert.match(html,/function startDriveTracking\(\)\{\s*if\(!myshiftCloudCanWriteLocalState\(\)\)/);
 assert.match(html,/function checkMilestoneCrossing\(previousHours,currentHours\)\{\s*if\(!myshiftCloudCanWriteLocalState\(\)\)return/);
 assert.match(html,/function checkReminder\(\)\{\s*if\(!myshiftCloudCanWriteLocalState\(\)\)return/);
});


test("SAJÁT sync baseline is stored and loaded through the authenticated owner's namespace",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const setBaseline=html.slice(html.indexOf("function myshiftCloudSetBaselineCore("),html.indexOf("function myshiftCloudLoadBaseline("));
 assert.match(setBaseline,/myshiftCloudRequireOwnerRoute\(\)/);
 assert.match(setBaseline,/route\.storage\.setItem\("cloud_baseline_v1"/);
 assert.match(setBaseline,/!route\.isCurrent\(\)\|\|route\.storage\.getItem\("cloud_baseline_v1"\)!==serialized/);
 const loadBaseline=html.slice(html.indexOf("function myshiftCloudLoadBaselineCore("),html.indexOf("const myshiftCloudEqual="));
 const loadWrapper=html.slice(html.indexOf("function myshiftCloudLoadBaseline(){"),html.indexOf("const myshiftCloudEqual="));
 assert.match(loadBaseline,/localStorage\.getItem\(myshiftCloudOwnerKey\)!==route\.ownerId/);
 assert.match(loadBaseline,/route\.storage\.getItem\("cloud_baseline_v1"\)/);
 assert.doesNotMatch(loadBaseline,/localStorage\.getItem\(myshiftCloudBaselineKey\)/);
 assert.match(loadWrapper,/myshiftCloudLifecycle\.runSync\("read",route\.ownerId/);
});


test("SAJÁT owner-scoped personal snapshot is read before legacy state and written before legacy mirrors",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const persist=html.slice(html.indexOf("function myshiftCloudPersistOwnerSnapshotCore("),html.indexOf("function myshiftCloudCanWriteLocalState("));
 assert.match(persist,/const entries=\[\{key:"personal_snapshot_v1",value:snapshot\}\]/);
 assert.match(persist,/route\.storage\.writeBatch\(entries\)/);
 assert.match(persist,/route\.storage\.getItem\("personal_snapshot_v1"\)!==snapshot/);
 const hydrate=html.slice(html.indexOf("function myshiftCloudHydrateLegacyForOwner("),html.indexOf("function myshiftCloudSnapshot("));
 assert.match(hydrate,/route\.storage\.getItem\("personal_snapshot_v1"\)/);
 assert.match(hydrate,/code:"owner-scoped-data-loaded"/);
 assert.ok(hydrate.indexOf('route.storage.getItem("personal_snapshot_v1")')<hydrate.indexOf('const keys=["works"'));
 assert.match(hydrate,/myshiftCloudPersistOwnerSnapshot\(\{allowUnclaimed:claimUnowned&&ownerBefore===null,includeDriveActive:true,driveActiveValue:first\.myshift_drive_active_v1\}\)/);
 const write=html.slice(html.indexOf("function persist(){"),html.indexOf("function monthEntries("));
 assert.match(write,/myshiftCloudPersistOwnerSnapshot\(\)/);
 assert.doesNotMatch(write,/localStorage\.setItem\(/);
 const apply=html.slice(html.indexOf("function myshiftCloudApply("),html.indexOf("function myshiftCloudEnsureDriveIds("));
 assert.match(apply,/myshiftCloudPersistOwnerSnapshot\(\{data\}\)/);
 assert.doesNotMatch(apply,/localStorage\.setItem\(/);
 const settings=html.slice(html.indexOf("function saveSettings(){"),html.indexOf("function changeMonth("));
 assert.match(settings,/myshiftCloudPersistOwnerSnapshot\(\)/);
 assert.doesNotMatch(settings,/localStorage\.setItem\(/);
});

test("SAJÁT cloud apply verifies the owner snapshot before replacing in-memory business state",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const apply=html.slice(html.indexOf("function myshiftCloudApply("),html.indexOf("function myshiftCloudEnsureDriveIds("));
 assert.ok(apply.indexOf("myshiftCloudPersistOwnerSnapshot({data})")<apply.indexOf("works=data.works"));
 assert.match(apply,/myshiftCloudPersistOwnerSnapshot\(\{data\}\)/);
 assert.doesNotMatch(apply,/localStorage\.setItem\(/);
});

test("SAJÁT active GPS session is restored and cleared only through the authenticated owner's namespace",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const save=html.slice(html.indexOf("function driveGpsSaveSession("),html.indexOf("function initDriveGpsMap("));
 assert.match(save,/route\.storage\.setItem\("drive_active_session_v1"/);
 assert.match(html,/driveGpsSession\?JSON\.stringify\(driveGpsSession\):route\.storage\.getItem\("drive_active_session_v1"\)/);
 assert.match(save,/route\.storage\.removeItem\("drive_active_session_v1"\)/);
 const restore=html.slice(html.indexOf("function restoreDriveGpsSession("),html.indexOf("function renderDrives("));
 assert.match(restore,/myshiftCloudResolveOwnerRoute\(\)/);
 assert.match(restore,/route\.storage\.getItem\("drive_active_session_v1"\)/);
 assert.doesNotMatch(restore,/localStorage\.getItem\(driveGpsStoreKey\)/);
 const stop=html.slice(html.indexOf("function stopDriveTracking("),html.indexOf("function restoreDriveGpsSession("));
 assert.match(stop,/if\(!canPersistSession\)\{driveGpsSession=null;myshiftCloudBlockUnownedLocalWrite\(\);renderDriveGps\(\);return;\}/);
 assert.match(stop,/if\(!persist\(\)\)[\s\S]*?driveGpsSession=session;driveGpsSaveSession\(\)/);
 assert.ok(stop.indexOf("if(!persist())")<stop.indexOf("driveGpsSession=null;driveGpsSaveSession()"));
});

test("SAJÁT reminder and milestone preferences are read and written in the owner namespace",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 assert.match(html,/function myshiftCloudReadOwnerValue\(/);
 assert.match(html,/function myshiftCloudWriteOwnerValue\(/);
 assert.match(html,/let lastReminderDate=""/);
 const milestone=html.slice(html.indexOf("function checkMilestoneCrossing("),html.indexOf("let myshiftCalendarSaveInProgress"));
 assert.match(milestone,/storageKey="unlockedWorkhourMilestones"/);
 assert.match(milestone,/myshiftCloudReadOwnerValue\(storageKey,"mp_unlocked_workhour_milestones"\)/);
 assert.match(milestone,/myshiftCloudWriteOwnerValue\(storageKey,JSON\.stringify\(unlocked\),"mp_unlocked_workhour_milestones"\)/);
 const reminder=html.slice(html.indexOf("function checkReminder("),html.indexOf("setInterval(checkReminder"));
 assert.match(reminder,/myshiftCloudWriteOwnerValue\("lastReminderDate",date,"mp_last_reminder_date"\)/);
 assert.doesNotMatch(reminder,/localStorage\.setItem\("mp_last_reminder_date"/);
});

test("SAJÁT automatic backups are tagged and listed only for the current authenticated owner",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const start=html.indexOf("async function myshiftAutoBackupSave("),end=html.indexOf("function persist(",start);
 const backup=html.slice(start,end);
 assert.match(backup,/const route=myshiftCloudResolveOwnerRoute\(\)/);
 assert.match(backup,/ownerId:route\.ownerId/);
 assert.match(backup,/filter\(item=>item\.ownerId===route\.ownerId\)/);
 assert.match(backup,/if\(!route\|\|!route\.isCurrent\(\)\)return false/);
 assert.match(backup,/if\(!route\.isCurrent\(\)\)return;/);
 assert.match(backup,/if\(!route\|\|!route\.isCurrent\(\)\)/);
});

test("SAJÁT failed backup restore rolls back the owner snapshot and active GPS session",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const restore=html.slice(html.indexOf("function importBackup("),html.indexOf("function readValidatedNumber("));
 assert.match(restore,/previousOwnerSnapshot=ownerRoute\.storage\.getItem\("personal_snapshot_v1"\)/);
 assert.match(restore,/previousOwnerDriveSession=ownerRoute\.storage\.getItem\("drive_active_session_v1"\)/);
 assert.match(restore,/ownerRoute\.storage\.setItem\("personal_snapshot_v1",previousOwnerSnapshot\)/);
 assert.match(restore,/ownerRoute\.storage\.setItem\("drive_active_session_v1",previousOwnerDriveSession\)/);
 assert.match(restore,/Owner snapshot rollback readback failed/);
 assert.match(restore,/const saved=persist\(\)/);
 assert.match(restore,/saved\.ok!==true/);
 assert.match(restore,/saved\.ownerId!==ownerRoute\.ownerId/);
 assert.doesNotMatch(restore,/localStorage\.(?:getItem|setItem|removeItem)\(/);
 assert.doesNotMatch(restore,/storageKeys|previousStorage/);
 const settings=html.slice(html.indexOf("function saveSettings(){"),html.indexOf("function changeMonth("));
 assert.match(settings,/const previousSettings=settings/);
 assert.match(settings,/settings=previousSettings;loadSettings\(\)/);
});

test("SAJÁT rehydrates a returning owner's snapshot even when another account left the legacy marker",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 assert.match(html,/function myshiftCloudHasOwnerSnapshot\(userId\)/);
 assert.match(html,/function myshiftCloudAdoptOwnerMarkerCore\(userId,route\)/);
 const hydrate=html.slice(html.indexOf("function myshiftCloudHydrateLegacyForOwner("),html.indexOf("function myshiftCloudSnapshot("));
 assert.match(hydrate,/if\(ownerBefore!==userId&&!\(claimUnowned&&ownerBefore===null\)\)/);
 assert.match(hydrate,/myshiftCloudAdoptOwnerMarker\(userId,route\)/);
 assert.match(html,/localStorage\.getItem\(myshiftCloudOwnerKey\)===userId\|\|myshiftCloudHasOwnerSnapshot\(userId\)/);
 assert.match(html,/localStorage\.getItem\(myshiftCloudOwnerKey\)===nextUserId\|\|myshiftCloudHasOwnerSnapshot\(nextUserId\)/);
 assert.match(html,/localStorage\.getItem\(myshiftCloudOwnerKey\)===session\.user\.id\|\|myshiftCloudHasOwnerSnapshot\(session\.user\.id\)/);
});

test("SAJÁT automatic backups use a separate IndexedDB database per authenticated owner",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const open=html.slice(html.indexOf("function myshiftAutoBackupOpen("),html.indexOf("function myshiftAutoBackupCapture("));
 assert.match(open,/const route=myshiftCloudResolveOwnerRoute\(\)/);
 assert.match(open,/MYSHIFT_AUTO_BACKUP_DB_PREFIX\+encodeURIComponent\(route\.ownerId\)/);
 assert.doesNotMatch(open,/myshift_auto_backups_v1/);
});


test("SAJÁT routine personal data writes never mirror the owner namespace into shared legacy keys",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const persist=html.slice(html.indexOf("function persist(){"),html.indexOf("function monthEntries("));
 assert.match(persist,/myshiftCloudPersistOwnerSnapshot\(\)/);
 assert.doesNotMatch(persist,/localStorage\.setItem\(/);
 const apply=html.slice(html.indexOf("function myshiftCloudApply("),html.indexOf("function myshiftCloudEnsureDriveIds("));
 assert.match(apply,/myshiftCloudPersistOwnerSnapshot\(\{data\}\)/);
 assert.doesNotMatch(apply,/localStorage\.setItem\(/);
 const writeValue=html.slice(html.indexOf("function myshiftCloudWriteOwnerValueCore("),html.indexOf("function myshiftCloudApplySnapshotInMemory("));
 assert.match(writeValue,/route\.storage\.setItem\(key,String\(value\)\)/);
 assert.doesNotMatch(writeValue,/localStorage\.setItem\(/);
 const baseline=html.slice(html.indexOf("function myshiftCloudSetBaselineCore("),html.indexOf("function myshiftCloudLoadBaseline("));
 assert.match(baseline,/route\.storage\.setItem\("cloud_baseline_v1"/);
 assert.doesNotMatch(baseline,/localStorage\.setItem\(/);
 const gps=html.slice(html.indexOf("function driveGpsSaveSession("),html.indexOf("function initDriveGpsMap("));
 assert.match(gps,/route\.storage\.setItem\("drive_active_session_v1"/);
 assert.doesNotMatch(gps,/localStorage\.(?:setItem|removeItem)\(/);
});

test("SAJÁT JOB FILE requires the authenticated owner and selects only that owner's database",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const open=html.slice(html.indexOf("function myshiftJobFileOpen("),html.indexOf("function myshiftJobFileEscape("));
 assert.match(open,/myshiftCloudResolveOwnerRoute\(\)/);
 assert.match(open,/legacyOwner===route\.ownerId\?MYSHIFT_JOBFILE_LEGACY_DB:MYSHIFT_JOBFILE_DB_PREFIX\+encodeURIComponent\(route\.ownerId\)/);
 assert.match(open,/if\(!route\.isCurrent\(\)\)/);
 assert.match(open,/const ownerScopedTarget=databaseName===MYSHIFT_JOBFILE_DB_PREFIX\+encodeURIComponent\(route\.ownerId\)/);
 assert.match(open,/if\(ownerScopedTarget\)[\s\S]*?event\.target\.transaction\.abort\(\)/);
 assert.match(open,/if\(ownerScopedTarget\)[\s\S]*?return;[\s\S]*?createObjectStore/);
 assert.match(html,/const MYSHIFT_JOBFILE_DB_PREFIX="myshift_sajat_job_file_v1:"/);
 assert.match(html,/myshift_job_file_legacy_owner_v1/);
 assert.match(html,/localStorage\.setItem\("myshift_job_file_legacy_owner_v1","__unowned__"\)/);
});


test("SAJÁT settings, import restore, baseline and GPS persistence avoid shared legacy mirrors",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const settings=html.slice(html.indexOf("function saveSettings(){"),html.indexOf("function changeMonth("));
 assert.match(settings,/myshiftCloudPersistOwnerSnapshot\(\)/);
 assert.doesNotMatch(settings,/localStorage\.setItem\(/);
 const restore=html.slice(html.indexOf("function importBackup(event){"),html.indexOf("function readValidatedNumber("));
 assert.doesNotMatch(restore,/localStorage\.setItem\("settings"/);
 const baseline=html.slice(html.indexOf("function myshiftCloudLoadBaselineCore("),html.indexOf("const myshiftCloudEqual="));
 assert.match(baseline,/route\.storage\.getItem\("cloud_baseline_v1"\)/);
 assert.doesNotMatch(baseline,/localStorage\.getItem\(myshiftCloudBaselineKey\)/);
 assert.match(html,/function myshiftCloudLoadBaseline\(\)\{[\s\S]*?runSync\("read",route\.ownerId/);
 const gps=html.slice(html.indexOf("function getTodayGpsBlockReason(){"),html.indexOf("function renderDriveGps("));
 assert.match(gps,/const entries=works/);
 assert.doesNotMatch(gps,/localStorage\.getItem\(/);
});

test("SAJÁT reminder and milestone writes never mirror personal values into shared legacy keys",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const write=html.slice(html.indexOf("function myshiftCloudWriteOwnerValueCore("),html.indexOf("function myshiftCloudApplySnapshotInMemory("));
 assert.match(write,/route\.storage\.setItem\(key,String\(value\)\)/);
 assert.doesNotMatch(write,/localStorage\.setItem\(/);
});

test("SAJÁT local-data detection ignores legacy keys owned by a different account",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const detect=html.slice(html.indexOf("function myshiftCloudHasLocalData("),html.indexOf("function myshiftCloudQueuePreApplyBackup("));
 assert.match(detect,/const route=myshiftCloudResolveOwnerRoute\(\)/);
 assert.match(detect,/localOwner===route\.ownerId/);
 assert.match(detect,/const storedKeys=ownsLegacy\|\|unclaimedLegacy\?/);
 assert.match(detect,/storedKeys\}\)/);
});

test("SAJÁT local-data detection prompts for unclaimed legacy keys but ignores a different owner's keys",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const detect=html.slice(html.indexOf("function myshiftCloudHasLocalData("),html.indexOf("function myshiftCloudQueuePreApplyBackup("));
 assert.match(detect,/legacyOwner===route\.ownerId/);
 assert.match(detect,/unclaimedLegacy=!!route&&legacyOwner===null&&localOwner===null/);
 assert.match(detect,/ownsLegacy\|\|unclaimedLegacy\?legacyKeys/);
});


test("SAJÁT JOB FILE async reads and writes revalidate the captured owner route",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 assert.match(html,/const myshiftJobFileRouteByDatabase=new WeakMap\(\)/);
 assert.match(html,/function myshiftJobFileRequireCurrent\(db\)/);
 assert.match(html,/myshiftJobFileRouteByDatabase\.set\(request\.result,route\)/);
 for(const [name,next] of [["deleteJobFileFolderCore","async function renderJobFileAttachmentsCore"],["renderJobFileAttachmentsCore","async function jobFileAddAttachmentsCore"],["jobFileAddAttachmentsCore","async function downloadJobFileAttachmentCore"],["downloadJobFileAttachmentCore","let jobFilePreviewUrl"],["openJobFilePreviewCore","function closeJobFilePreview"],["deleteJobFileAttachmentCore","function addProject"]]){
  const start=html.indexOf("function "+name+"(");
  const end=html.indexOf(next,start);
  assert.ok(start>=0&&end>start,name+" source range must exist");
  const body=html.slice(start,end);
  assert.match(body,/myshiftJobFileRequireCurrent\(db\)|route\.isCurrent\(\)/,name+" must revalidate its owner route");
 }
});

test("SAJÁT delete-local removes only the deleted owner's namespaced data and tagged backups",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const tagged=html.slice(html.indexOf("async function myshiftCloudDeleteTaggedLegacyBackups("),html.indexOf("async function myshiftCloudDeleteOwnerLocalData("));
 const cleanup=html.slice(html.indexOf("async function myshiftCloudDeleteOwnerLocalData("),html.indexOf("async function myshiftCloudDeleteAccount("));
 assert.match(cleanup,/myshift_sajat_owner_v1:/);
 assert.match(cleanup,/myshift_local_archive_v1:/);
 assert.match(cleanup,/myshift_sajat_auto_backups_v1:/);
 assert.match(cleanup,/myshift_sajat_job_file_v1:/);
 assert.match(cleanup,/legacyPersonalOwner===userId/);
 assert.match(tagged,/item\.ownerId===userId/);
 assert.match(cleanup,/legacyJobFileOwner===userId/);
 assert.match(html,/localCleanup=await myshiftCloudDeleteOwnerLocalData\(deletingUserId\)/);
});

test("SAJÁT account changes close old JOB FILE previews and clear the old file list",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const clear=html.slice(html.indexOf("function myshiftCloudClearInMemoryPersonalData("),html.indexOf("function myshiftCloudHasOwnerSnapshot("));
 assert.match(clear,/closeJobFilePreview\(\)/);
 assert.match(clear,/jobFileSelectedProject=""/);
 assert.match(clear,/jobFileSelectedFolder="__all__"/);
 assert.match(clear,/renderJobFile\(\)/);
 const render=html.slice(html.indexOf("async function renderJobFileAttachmentsCore("),html.indexOf("async function jobFileAddAttachmentsCore("));
 assert.match(render,/myshiftJobFileRequireCurrent\(db\)/);
 assert.match(render,/if\(!route\.isCurrent\(\)\)return/);
});

test("SAJÁT sign-up rehydrates an existing owner snapshot before starting cloud sync",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const signUp=html.slice(html.indexOf("async function myshiftCloudSignUp("),html.indexOf("async function myshiftCloudSignOut("));
 assert.match(signUp,/localStorage\.getItem\(myshiftCloudOwnerKey\)===userId\|\|myshiftCloudHasOwnerSnapshot\(userId\)/);
 assert.ok(signUp.indexOf("myshiftCloudHydrateLegacyForOwner(userId)")<signUp.indexOf("myshiftCloudSyncNow()"));
});


test("SAJÁT entry does not load standalone CÉGES or KÖZPONTI application modules",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const worker=fs.readFileSync(path.join(__dirname,"service-worker.js"),"utf8");
 for(const forbidden of [
  "../ceges/company.js",
  "../ceges/company-bootstrap.js",
  "../ceges/company-workspace.html",
  "../kozponti/central.js",
  "../kozponti/central-access-policy.js"
 ]){
  assert.equal(html.includes(forbidden),false,"SAJÁT HTML must not load "+forbidden);
  assert.equal(worker.includes(forbidden),false,"SAJÁT Service Worker must not precache "+forbidden);
 }
  assert.match(fs.readFileSync(path.join(__dirname,"personal-app-lock.js"),"utf8"),/window\.location\.assign\("\.\.\/ceges\/"\)/);
});


test("SAJÁT does not own the platform-admin panel or call privileged platform RPCs",()=>{
 assert.doesNotMatch(entry,/\bid=["']platform-admin["']/);
 assert.doesNotMatch(entry,/\.rpc\(\s*["']myshift_platform_[a-z0-9_]+["']/i);
 assert.doesNotMatch(entry,/functions\.invoke\(\s*["']manage-platform-user-account["']/);
 assert.doesNotMatch(entry,/["']platform-admin["']\s*:/);
});


test("SAJÁT workspace lock routes company selection to the standalone CÉGES PWA",()=>{
 const lock=fs.readFileSync(path.join(__dirname,"personal-app-lock.js"),"utf8");
 assert.match(lock,/workspace\s*===\s*"company"[\s\S]*?window\.location\.assign\("\.\.\/ceges\/"\)/);
 assert.match(lock,/if\s*\(\s*workspace\s*!==\s*"personal"\s*\)\s*return/);
 assert.match(lock,/page === "company-workspace" \|\| page === "companyPayrollSection"/);
 assert.match(lock,/page === "platform-admin"/);
 assert.match(lock,/startsWith\("platform"\)/);
 assert.match(fs.readFileSync(path.join(__dirname,"service-worker.js"),"utf8"),/\.\/personal-app-lock\.js/);
});


test("SAJÁT shell no longer contains legacy company functions or generated company handlers",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const company=fs.readFileSync(path.join(__dirname,"..","ceges","company.js"),"utf8");
 const legacyNames=[...new Set([...html.matchAll(/(?:async\s+)?function\s+(myshiftCompany[A-Za-z0-9_$]*)\s*\(/g)].map(match=>match[1]))];
 const companyNames=new Set([...company.matchAll(/(?:async\s+)?function\s+(myshiftCompany[A-Za-z0-9_$]*)\s*\(/g)].map(match=>match[1]));
 assert.deepEqual(legacyNames,[],"SAJÁT must not retain CÉGES function declarations");
 assert.doesNotMatch(html,/\bmyshiftCompany[A-Za-z0-9_$]*\b/,"SAJÁT must not retain company-only identifiers or state");
 assert.doesNotMatch(html,/\bMYSHIFT_COMPANY_[A-Za-z0-9_$]*\b/,"SAJÁT must not retain company-only configuration constants");
 assert.ok(company.includes('const MYSHIFT_COMPANY_JOBFILE_BUCKET="myshift-job-files"'),"the standalone CÉGES module must retain its JOB FILE bucket configuration");
 assert.ok(companyNames.has("myshiftCompanyShowPage"),"the standalone CÉGES module must retain its page router");
 assert.ok(companyNames.has("myshiftCompanyLoadMembers"),"the standalone CÉGES module must retain its member workflow");
 const legacyHandlers=[...html.matchAll(/\bon(?:click|change|input|submit|keydown|keyup|focus|blur)\s*=\s*["'][^"']*myshiftCompany[^"']*["']/gi)];
 assert.equal(legacyHandlers.length,0,"SAJÁT must not retain company-only generated inline handlers");
});

test("SAJÁT legacy cleanup leaves no orphaned async tokens",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 assert.doesNotMatch(html,/^[ \t]*async(?:[ \t]+async)*[ \t]*$/m);
});

test("SAJÁT no longer ships legacy platform-admin styles",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const central=fs.readFileSync(path.join(__dirname,"..","kozponti","index.html"),"utf8");
 const styles=[...html.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi)].map(match=>match[0]).join("\n");
 assert.doesNotMatch(styles,/#platform-admin|\.platform-[A-Za-z0-9_-]+|workspace-icon-platform|icon-platform-orbit|myshift-platform-/);
 assert.match(central,/central\.css/,"platform administration must use the standalone KÖZPONTI stylesheet");
});

test("CÉGES company.js DOM references resolve across its shell and mounted workspace",()=>{
 const fs=require("node:fs");
 const path=require("node:path");
 const companyRoot=path.join(__dirname,"..","ceges");
 const shell=fs.readFileSync(path.join(companyRoot,"index.html"),"utf8");
 const workspace=fs.readFileSync(path.join(companyRoot,"company-workspace.html"),"utf8");
 const company=fs.readFileSync(path.join(companyRoot,"company.js"),"utf8");
 const bootstrap=fs.readFileSync(path.join(companyRoot,"company-bootstrap.js"),"utf8");
 const ids=new Set([...shell,...workspace].join("").matchAll(/\bid=["']([^"']+)["']/g).map(match=>match[1]));
 const references=[...new Set([...company.matchAll(/\$\(\s*["']([^"']+)["']\s*\)/g)].map(match=>match[1]))];
 const missing=references.filter(id=>!ids.has(id));
 assert.equal(references.length,243,"the audited static company DOM reference inventory must remain stable until workspace markup extraction is completed");
 assert.deepEqual(missing,[],"every literal company DOM lookup must exist in the shell or mounted workspace markup");
 assert.match(bootstrap,/fetch\(["']\.\/company-workspace\.html(?:\?[^"']*)?["']/,"the standalone bootstrap must load the company workspace markup, including cache-busting query parameters");
 assert.match(bootstrap,/script\.src=["']\.\/company\.js["']/,"the standalone bootstrap must load the company function module");
 assert.match(bootstrap,/mount\.innerHTML=fragment/,"the workspace markup must be mounted before the company module is initialized");
 assert.ok(shell.includes("./company-bootstrap.js"),"the shell must load its standalone bootstrap");
});


test("SAJÁT owner readiness requires all thirteen paths and validates existing-target store names", () => {
  assert.ok(entry.includes("window.MYSHIFT_SAJAT_OWNER_DATA_PATHS=Object.freeze({"));
  assert.ok(entry.includes("getReadiness(ownerId){"));
  for (const key of [
    "works", "drives", "projects", "settings", "garageVehicles",
    "cloudBaseline", "ownerMarker", "autoBackups", "jobFiles",
    "driveActiveSession", "reminders", "milestones", "legacyArchiveCapture"
  ]) {
    assert.match(entry, new RegExp("\\b" + key + ":"));
  }
  assert.ok(entry.includes("ready:paths.length===Object.keys(checks).length"));
  assert.ok(entry.includes('sourceName:"myshift_auto_backups_v1",targetName:targetNames[0],storeName:"snapshots"'));
  assert.ok(entry.includes('sourceName:"myshift_job_file_v1",targetName:targetNames[1],storeName:"files"'));
});

test("SAJÁT migration fails closed unless the prepared copy plan matches both owner-scoped targets",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const copy=html.slice(html.indexOf("async executePreparedCopy(){"),html.indexOf("function myshiftCloudHydrateLegacyForOwner("));
 assert.match(copy,/const ownerTargetNames=\[/);
 assert.match(copy,/myshift_sajat_auto_backups_v1:/);
 assert.match(copy,/myshift_sajat_job_file_v1:/);
 assert.match(copy,/prepared\.plan\.ownerUserId!==userId/);
 assert.match(copy,/prepared\.plan\.databases\.length!==2/);
 assert.match(copy,/row\.targetName!==ownerTargetNames\[index\]/);
 const guard=copy.indexOf("A másolás biztonsági zárolása aktív");
 const beginCopy=copy.indexOf("myshiftCloudLifecycle.beginCopy()");
 const merge=copy.indexOf("executeExistingTargetMerge(");
 const copyEngine=copy.indexOf("copyIndexedDBTargets(");
 assert.ok(guard>=0,"mismatched owner targets must trigger the fail-closed guard");
 assert.ok(beginCopy>=0,"the migration copy phase must be present");
 assert.ok(merge>=0,"the existing-target merge execution path must be present");
 assert.ok(copyEngine>=0,"the new-target copy execution path must be present");
 assert.ok(guard<beginCopy,"the target guard must run before entering the copy phase");
 assert.ok(guard<merge,"the target guard must run before existing-target merge");
 assert.ok(guard<copyEngine,"the target guard must run before database copying");
});


test("SAJÁT fejléc a KÖZPONTI azonos MYSHIFT wordmarkját, alatta a névsort és mellette a harangot mutatja",()=>{
 const html=fs.readFileSync(path.join(root,"index.html"),"utf8");
 const header=html.slice(html.indexOf("<header>"),html.indexOf("</header>"));
 assert.ok(header.includes('<picture class="brand-mark"><img src="myshift-logo.svg"'));
 assert.ok(!header.includes('<div class="brand-name">'));
 assert.ok(header.indexOf('src="myshift-logo.svg"')<header.indexOf('id="heading"'));
 const central=fs.readFileSync(path.join(root,"../kozponti/myshift-logo.svg"),"utf8");
 const personal=fs.readFileSync(path.join(root,"myshift-logo.svg"),"utf8");
 assert.equal(personal,central);
 const css=fs.readFileSync(path.join(root,"personal-header-workspace.css"),"utf8");
 assert.ok(css.includes("width:min(224px,62vw)"));
 assert.ok(css.includes("grid-template-columns:max-content 38px"));
 assert.ok(css.includes("grid-column:2!important"));
 const sw=fs.readFileSync(path.join(root,"service-worker.js"),"utf8");
 assert.match(sw,/const CACHE_VERSION = "v[0-9]+"/);
 assert.ok(sw.includes('"./myshift-logo.svg"'));
});


test("SAJÁT fejléc értesítési ikonja személyes, céges handler nélkül marad",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 assert.ok(html.includes('<button type="button" id="myshiftHeaderNotificationButton" class="myshift-header-notification-button" onclick="openPersonalNotifications()"'));
 assert.match(html,/<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"\/>/);
 assert.doesNotMatch(html,/myshiftCompanyOpenNotifications|companyNotificationBadge/);
 const boundary=fs.readFileSync(path.join(__dirname,"personal-app-boundary.css"),"utf8");
 assert.doesNotMatch(boundary,/#myshiftHeaderNotificationButton/);
 assert.match(boundary,/#workspaceSwitcherDialog/);
 assert.match(boundary,/\.workspace-switch-row/);
});

test("SAJÁT GARAGE edits preserve vehicle IDs and filter history to the selected vehicle",()=>{
 assert.match(entry,/function editGarageVehicle\(id\)/);
 assert.match(entry,/garageVehicles\[index\]=\{\.\.\.garageVehicles\[index\],\.\.\.values\}/);
 assert.match(entry,/drives\.filter\(d=>d\.vehicleId===id\)/);
});
test("SAJÁT vehicle alerts and notifications use the authenticated personal owner route",()=>{
 assert.match(entry,/garageInspectionState/);
 assert.match(entry,/garageRefreshAutomaticNotifications/);
 assert.match(entry,/route\.ownerId!==myshiftCloudUser\?\.id/);
 assert.match(entry,/personalNotifications=Array\.isArray\(data\.personalNotifications\)\?data\.personalNotifications:\[\]/);
 assert.match(entry,/personalNotifications=\[\]/);
 assert.match(entry,/myshiftPersonalNotificationBadge/);
 assert.doesNotMatch(entry,/myshiftCompanyOpenNotifications/);
});

test("garage writes and notification actions fail closed without the current authenticated owner route",()=>{
 assert.match(entry,/function saveGarageVehicle\(\)\{\s*if\(!myshiftCloudCanWriteLocalState\(\)\)/);
 assert.match(entry,/function removeGarageVehicle\(id\)\{if\(!myshiftCloudCanWriteLocalState\(\)\)/);
 assert.match(entry,/function markPersonalNotificationRead\(id\)\{if\(!myshiftCloudCanWriteLocalState\(\)\)/);
 assert.match(entry,/function deletePersonalNotification\(id\)\{if\(!myshiftCloudCanWriteLocalState\(\)\)/);
 assert.match(entry,/garageVehicles=previousVehicles/);
});

test("manual driving records require the current owner and roll back failed save or delete",()=>{
 const saveStart=entry.indexOf("function saveDrive(){"),saveEnd=entry.indexOf("\nfunction garageSafe",saveStart),save=entry.slice(saveStart,saveEnd);
 const removeStart=entry.indexOf("function removeDrive(i){"),removeEnd=entry.indexOf("\n  function saveDrive",removeStart),remove=entry.slice(removeStart,removeEnd);
 assert.match(save,/if\(!myshiftCloudCanWriteLocalState\(\)\)\{myshiftCloudBlockUnownedLocalWrite\(\);return;\}/);
 assert.match(save,/drives\.push\(entry\);[\s\S]*?if\(!persist\(\)\)\{drives\.pop\(\)/);
 assert.match(save,/showSaveFeedback\("Vezetési bejegyzés elmentve"\)/);
 assert.match(remove,/const removed=drives\[i\];[\s\S]*?if\(closed\)[\s\S]*?drives\.splice\(i,1\)\[0\];[\s\S]*?if\(!persist\(\)\)\{drives\.splice\(i,0,removed\)/);
});
test("GPS drive completion keeps its owner-bound session until the drive snapshot is saved and avoids duplicate completion",()=>{
 const start=entry.indexOf("function startDriveTracking(){"),startEnd=entry.indexOf("\nfunction stopDriveTracking",start),startBody=entry.slice(start,startEnd);
 const stop=entry.indexOf("function stopDriveTracking("),stopEnd=entry.indexOf("\nfunction restoreDriveGpsSession",stop),stopBody=entry.slice(stop,stopEnd);
 assert.match(startBody,/driveId:"drive_gps_"/);
 assert.match(stopBody,/const driveId=session\.driveId\|\|\("drive_gps_"/);
 assert.match(stopBody,/drives\.some\(entry=>entry&&entry\.id===driveId\)/);
 assert.match(stopBody,/if\(!persist\(\)\)[\s\S]*?driveGpsSession=session;driveGpsSaveSession\(\)/);
 assert.ok(stopBody.indexOf("if(!persist())")<stopBody.indexOf("driveGpsSession=null;driveGpsSaveSession()"));
});

test("SAJÁT mentési állapot hibát jelez, és a hiba helyére navigál",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 assert.ok(html.includes('id="saveStatus" role="button" tabindex="0"'));
 assert.ok(html.includes('function myshiftSetSaveIssue(kind,message,targetPage=null,targetId=null)'));
 assert.ok(html.includes('status.textContent="● MENTÉSI HIBA"'));
 assert.ok(html.includes('function myshiftOpenSaveIssue()'));
 assert.ok(html.includes('showPage(issue.targetPage)'));
 assert.ok(html.includes('target.scrollIntoView'));
 assert.ok(html.includes('myshiftSetSaveIssue("local"'));
 assert.ok(html.includes('myshiftSetSaveIssue("cloud",message,"settings","cloudSyncStatus")'));
 const css=fs.readFileSync(path.join(__dirname,"personal-header-workspace.css"),"utf8");
 assert.ok(css.includes('header #saveStatus[data-state="error"]{cursor:pointer'));
 assert.ok(css.includes('header #saveStatus[data-state="pending"]'));
});
test("SAJÁT értesítések almenüje és fejléc-harangja közvetlenül megnyitja a személyes modalt",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const nav=html.slice(html.indexOf("RENDSZER</div>"),html.indexOf("</nav>"));
 assert.ok(nav.includes('class="personal-notification-nav-button" onclick="openPersonalNotifications()"'));
 assert.ok(nav.includes('id="myshiftPersonalNotificationMenuBadge"'));
 assert.ok(html.includes('id="myshiftHeaderNotificationButton" class="myshift-header-notification-button" onclick="openPersonalNotifications()"'));
 assert.ok(html.includes('id="personalNotificationPanel" class="personal-notification-overlay"'));
 assert.ok(html.includes('role="dialog" aria-modal="true"'));
 assert.ok(html.includes('window.openPersonalNotifications=openPersonalNotifications'));
 assert.ok(html.includes('function openPersonalNotifications()'));
 assert.ok(html.includes('function closePersonalNotifications()'));
 assert.ok(html.includes('function renderPersonalNotificationBadge()'));
 const css=fs.readFileSync(path.join(__dirname,"personal-header-notifications.css"),"utf8");
 assert.ok(css.includes('.personal-notification-overlay{position:fixed!important;inset:0!important'));
 assert.ok(css.includes('.personal-notification-list{min-height:0!important;flex:1 1 auto!important;overflow-y:auto!important'));
 assert.ok(css.includes('@media(max-width:600px)'));
 assert.match(fs.readFileSync(path.join(__dirname,"service-worker.js"),"utf8"),/const CACHE_VERSION = "v[0-9]+"/);
});



test("GARAGE kilométer- és műszaki értesítései vezetési mentés után is frissülnek",()=>{
 assert.ok(entry.includes("left!==null&&left<=2000"));
 assert.ok(entry.includes("left!==null&&left<=1000"));
 assert.ok(entry.includes("left!==null&&left<=0"));
 const manualStart=entry.indexOf("function saveDrive(){");
 const manualEnd=entry.indexOf("\nfunction garageSafe",manualStart);
 const manual=entry.slice(manualStart,manualEnd);
 assert.ok(manual.includes("garageRefreshAutomaticNotifications();renderPersonalNotificationBadge();"));
 const gpsStart=entry.indexOf("function stopDriveTracking(cancelled=false){");
 const gpsEnd=entry.indexOf("function restoreDriveGpsSession",gpsStart);
 const gps=entry.slice(gpsStart,gpsEnd);
 assert.ok(gps.includes("garageRefreshAutomaticNotifications();renderPersonalNotificationBadge();"));
 assert.ok(entry.includes('document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&!myshiftPasswordRecovery){if(typeof garageRefreshAutomaticNotifications==="function")'));
 assert.ok(entry.includes('window.addEventListener("focus",()=>{if(!myshiftPasswordRecovery){if(typeof garageRefreshAutomaticNotifications==="function")'));
});

test("SAJÁT GARAGE közös járműkezelése elkülöníti a naplót és használja a jóváhagyási RPC-kat",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 assert.ok(html.includes('id="sharedGaragePanel"'));
 assert.ok(html.includes('function sharePersonalGarageVehicle(localId)'));
 assert.ok(html.includes('function searchSharedVehiclesByPlate()'));
 assert.ok(html.includes('myshift_find_shared_vehicles_by_plate'));
 assert.ok(html.includes('myshift_request_shared_vehicle_access'));
 assert.ok(html.includes('myshift_review_shared_vehicle_request'));
 assert.ok(html.includes('myshift_revoke_shared_vehicle_access'));
 assert.ok(html.includes('myshift_add_shared_vehicle_trip_distance'));
 assert.ok(html.includes('sharedOdometerIdempotencyKey'));
 assert.ok(html.includes('p_distance_km:km'));
 assert.ok(html.includes('value="shared:'));
 assert.ok(html.includes('sharedGarageCache?.vehicles'));
 assert.ok(html.includes('function sharedGarageResolveVehicleId(entry)'));
 assert.ok(html.includes('function sharedGarageClearPanel()'));
 assert.ok(html.includes('myshiftCloudUser?.id!==uid||sequence!==sharedGarageLoadSequence'));

 assert.ok(html.includes('p_distance_km:km'));
 assert.ok(html.includes('function stopDriveTracking(cancelled=false)'));
 assert.ok(html.includes('savedDriveEntry.sharedVehicleId=sharedVehicleId'));

 assert.ok(html.includes('A személyes vezetési naplód nem lesz megosztva'));
 const migration=fs.readFileSync(path.join(__dirname,"../../supabase/migrations/20261214103000_myshift_213_sajat_shared_vehicle_lookup.sql"),"utf8");
 assert.ok(migration.includes("myshift_register_personal_shared_vehicle"));
 assert.ok(migration.includes("myshift_find_shared_vehicles_by_plate"));
 assert.ok(migration.includes("limit 10"));
 assert.ok(migration.includes("revoke all on function public.myshift_find_shared_vehicles_by_plate(text)"));
 assert.doesNotMatch(migration,/unique\s*\(\s*normalized_plate/i);
 assert.match(fs.readFileSync(path.join(__dirname,"service-worker.js"),"utf8"),/const CACHE_VERSION = "v[0-9]+"/);
});

test("SAJÁT QR module is loaded, cached and stays inside existing navigation", () => {
  const qrTag = '<script src="./personal-qr.js"></script>';
  assert.ok(entry.includes(qrTag), "QR module must load after the existing app shell");
  assert.ok(serviceWorker.includes('"./personal-qr.js"'));
  assert.ok(serviceWorker.includes('"./qr.html"'));
  assert.match(serviceWorker, /const CACHE_VERSION = "v[0-9]+"/);
  assert.doesNotMatch(entry, /data-page="qr|id="qr-page"/);
});

test("SAJÁT service worker checks for fresh worker script without HTTP cache",()=>{
 assert.match(entry,/updateViaCache:\s*"none"/);
 assert.match(entry,/registration\.update\(\)/);
 assert.match(serviceWorker,/const CACHE_VERSION = "v124"/);
});
