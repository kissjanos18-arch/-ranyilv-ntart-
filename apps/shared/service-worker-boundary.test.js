"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const apps = ["sajat", "ceges", "kozponti"];
const personalCloudSync = fs.readFileSync(path.join(root, "sajat", "cloud-sync-engine.js"), "utf8");
const companyApp = fs.readFileSync(path.join(root, "ceges", "company.js"), "utf8");
const centralApp = fs.readFileSync(path.join(root, "kozponti", "central.js"), "utf8");
const sharedRuntime = fs.readFileSync(path.join(__dirname, "runtime.js"), "utf8");
const workers = Object.fromEntries(apps.map(app => [
  app,
  fs.readFileSync(path.join(root, app, "service-worker.js"), "utf8")
]));

test("each PWA has a unique cache namespace and version", () => {
  const prefixes = apps.map(app => workers[app].match(/const CACHE_PREFIX = "([^"]+)"/)?.[1]);
  const versions = apps.map(app => workers[app].match(/const CACHE_VERSION = "([^"]+)"/)?.[1]);
  assert.ok(prefixes.every(Boolean));
  assert.equal(new Set(prefixes).size, apps.length);
  assert.ok(versions.every(Boolean));
});

test("each service worker only deletes caches in its own namespace", () => {
  for (const app of apps) {
    const source = workers[app];
    assert.match(source, /key\.startsWith\(CACHE_PREFIX\) && key !== APP_CACHE/);
    assert.match(source, /caches\.delete\(key\)/);
  }
});

test("all PWA shells preload their own required entry modules", () => {
  assert.match(workers.sajat, /\.\/index\.html/);
  assert.match(workers.sajat, /\.\.\/shared\/runtime\.js/);
  assert.match(workers.sajat, /\.\/cloud-sync-engine\.js/);
  assert.match(workers.ceges, /\.\/company-bootstrap\.js/);
  assert.match(workers.ceges, /\.\/company-workspace\.html/);
  assert.match(workers.ceges, /\.\.\/shared\/runtime\.js/);
  assert.match(workers.kozponti, /\.\/central\.css/);
  assert.match(workers.kozponti, /\.\.\/shared\/runtime\.js/);
});

test("all service workers skip non-GET requests and bypass Supabase", () => {
  for (const app of apps) {
    assert.match(workers[app], /request\.method\s*!==\s*"GET"/);
    assert.match(workers[app], /url\.hostname\.endsWith\("\.supabase\.co"\)/);
  }
});

test("all service workers provide an offline navigation fallback", () => {
  for (const app of apps) {
    assert.match(workers[app], /request\.mode\s*===\s*"navigate"/);
    assert.match(workers[app], /\.catch\(/);
    assert.match(workers[app], /cache\.match\(new URL\("\.\/index\.html"/);
  }
});


test("new app shell is cached before the worker activates", () => {
  for (const app of apps) {
    const source = workers[app];
    const installStart = source.indexOf('self.addEventListener("install"');
    const activateStart = source.indexOf('self.addEventListener("activate"');
    assert.notEqual(installStart, -1, app + " install handler exists");
    assert.ok(activateStart > installStart, app + " activation follows installation");
    const install = source.slice(installStart, activateStart);
    assert.ok(install.includes("event.waitUntil("), app + " install waits for setup");
    assert.ok(install.includes("cache.addAll(APP_SHELL)"), app + " preloads the app shell");
    assert.ok(install.indexOf("cache.addAll(APP_SHELL)") < install.indexOf("self.skipWaiting()"), app + " caches shell before skipWaiting");
  }
});

test("activation completes scoped cache cleanup before claiming clients", () => {
  for (const app of apps) {
    const source = workers[app];
    const activateStart = source.indexOf('self.addEventListener("activate"');
    const fetchStart = source.indexOf('self.addEventListener("fetch"', activateStart);
    assert.notEqual(activateStart, -1, app + " activation handler exists");
    assert.notEqual(fetchStart, -1, app + " fetch handler follows activation");
    const activate = source.slice(activateStart, fetchStart);
    assert.ok(activate.includes("event.waitUntil("), app + " activation waits for cleanup");
    assert.ok(activate.includes("key.startsWith(CACHE_PREFIX)"), app + " cleanup is namespace-scoped");
    assert.ok(activate.indexOf("caches.delete(key)") < activate.indexOf("self.clients.claim()"), app + " claims clients after cleanup");
  }
});

test("cache version changes cannot collide across application namespaces", () => {
  const names = apps.map(app => {
    const prefix = workers[app].match(/const CACHE_PREFIX = "([^"]+)"/)[1];
    const version = workers[app].match(/const CACHE_VERSION = "([^"]+)"/)[1];
    return prefix + version;
  });
  assert.equal(new Set(names).size, apps.length);
});


test("each PWA precache contains only app-local files and explicitly approved shared runtime assets", () => {
  for (const app of apps) {
    const source = workers[app];
    const shellStart = source.indexOf("const APP_SHELL = [");
    const shellEnd = source.indexOf("];", shellStart);
    assert.notEqual(shellStart, -1, app + " app shell exists");
    assert.ok(shellEnd > shellStart, app + " app shell closes");
    const assets = [...source.slice(shellStart, shellEnd).matchAll(/"([^"]+)"/g)].map(match => match[1]);
    assert.ok(assets.includes("./index.html"), app + " caches its own entry point");
    for (const asset of assets) {
      assert.ok(asset.startsWith("./") || asset.startsWith("../shared/"), app + " asset uses an allowed path: " + asset);
      assert.ok(!asset.includes("../sajat/") && !asset.includes("../ceges/") && !asset.includes("../kozponti/"), app + " does not precache another app");
    }
  }
});

test("each PWA precaches its own standalone installer and app-specific bootstrap", () => {
  assert.ok(workers.sajat.includes('"./personal-bootstrap.js"'));
  assert.ok(workers.sajat.includes('"./personal-shell.js"'));
  assert.ok(workers.ceges.includes('"./company-bootstrap.js"'));
  assert.ok(workers.ceges.includes('"./company-pwa-install.js"'));
  assert.ok(workers.kozponti.includes('"./central-pwa-install.js"'));
});

test("every app-local script and stylesheet referenced by an entry page is precached",()=>{
 for(const app of apps){
  const entry=fs.readFileSync(path.join(root,app,"index.html"),"utf8");
  const shellStart=workers[app].indexOf("const APP_SHELL = [");
  const shellEnd=workers[app].indexOf("];",shellStart);
  const assets=new Set([...workers[app].slice(shellStart,shellEnd).matchAll(/"([^"]+)"/g)].map(match=>match[1]));
  const references=[...entry.matchAll(/(?:src|href)=["']([^"']+)["']/g)].map(match=>match[1].split(/[?#]/)[0]).filter(reference=>! /^[a-z][a-z0-9+.-]*:/i.test(reference)&&!reference.startsWith("//")&&!reference.startsWith("#")&&!reference.startsWith("/"));
  for(const reference of references){
   if(reference.endsWith(".js")||reference.endsWith(".css")){const normalized=reference.startsWith("./")||reference.startsWith("../")?reference:"./"+reference;assert.ok(assets.has(normalized),app+" must precache "+reference);}
  }
 }
});


test("CÉGES dashboard stylesheet and lazy module are precached by its service worker",()=>{
 const worker=workers.ceges;
 assert.ok(worker.includes('"./company-approved-dashboard.css"'));
 assert.ok(worker.includes('"./company-dashboard.js"'));
});
 
test("company membership policy is precached only by the standalone company app",()=>{
 assert.ok(!workers.sajat.includes('"../shared/company-membership-policy.js"'));
 assert.ok(workers.ceges.includes('"../shared/company-membership-policy.js"'));
 assert.ok(!workers.kozponti.includes('"../shared/company-membership-policy.js"'));
});

test("all three PWA shells precache the shared date-key helper",()=>{
 for(const app of apps)assert.ok(workers[app].includes('"../shared/date.js"'),app+" must precache the shared date module");
});

test("work-entry helper is cached only by PWAs that use it",()=>{
 assert.ok(workers.sajat.includes('"../shared/work-entry-utils.js"'));
 assert.ok(workers.ceges.includes('"../shared/work-entry-utils.js"'));
 assert.ok(!workers.kozponti.includes('"../shared/work-entry-utils.js"'));
});


test("shared browser helpers load before every app module that consumes them",()=>{
 const scripts=Object.fromEntries(apps.map(app=>[
  app,
  [...fs.readFileSync(path.join(root,app,"index.html"),"utf8").matchAll(/<script\b[^>]*src=["']([^"']+)["'][^>]*>/gi)].map(match=>match[1])
 ]));
 const index=(app,src)=>scripts[app].indexOf(src);
 const before=(app,dependency,consumer)=>{
  assert.notEqual(index(app,dependency),-1,app+" includes "+dependency);
  assert.notEqual(index(app,consumer),-1,app+" includes "+consumer);
  assert.ok(index(app,dependency)<index(app,consumer),app+" loads "+dependency+" before "+consumer);
 };
 before("sajat","../shared/dom.js","./personal-data-utils.js");
 before("ceges","../shared/company-membership-policy.js","./company-permissions.js");
 before("sajat","../shared/date.js","./personal-time-utils.js");
 before("sajat","../shared/date.js","./personal-calendar-utils.js");
 before("sajat","../shared/work-entry-utils.js","./personal-work-utils.js");
 before("ceges","../shared/runtime.js","./company-bootstrap.js");
 before("ceges","../shared/date.js","./company-domain-utils.js");
 before("ceges","../shared/work-entry-utils.js","./company-domain-utils.js");
 before("ceges","../shared/company-invitation-utils.js","./company-permissions.js");
 before("kozponti","../shared/runtime.js","./central.js");
 before("kozponti","../shared/dom.js","./central.js");
 before("kozponti","../shared/date.js","./central.js");
});


test("personal cloud sync and company or central persistence boundaries stay isolated",()=>{
 for(const companyTable of ["organization_members","organization_work_entries","organization_projects","organization_invitations"]){
  assert.doesNotMatch(personalCloudSync,new RegExp(companyTable),"SAJÁT cloud sync must not access "+companyTable);
  assert.doesNotMatch(sharedRuntime,new RegExp(companyTable),"shared Auth runtime must not access "+companyTable);
 }
 assert.match(personalCloudSync,/myshift_user_data/,"SAJÁT cloud sync owns its personal snapshot table");
 assert.doesNotMatch(companyApp,/myshift_user_data/,"CÉGES persistence must not use the personal snapshot table");
 assert.doesNotMatch(centralApp,/myshift_user_data|organization_members|organization_work_entries|organization_projects|organization_invitations/,"KÖZPONTI must use platform-scoped RPCs rather than app data tables");
 assert.doesNotMatch(sharedRuntime,/myshift_user_data|organization_members|organization_work_entries|organization_projects|organization_invitations|myshift_platform_/,"shared Auth runtime must not own app persistence or platform authorization");
});


test("company role changes and central platform account administration use separate guarded paths",()=>{
 const platformRoleBranch=companyApp.indexOf('if(field==="role"&&myshiftIsPlatformAdmin)');
 const platformRoleRpc=companyApp.indexOf('myshift_platform_update_company_member_role_by_id');
 const companyFallback=companyApp.indexOf('myshiftSupabase.from("organization_members").update',platformRoleBranch);
 assert.ok(platformRoleBranch>=0,"platform-role override must have an explicit platform-admin branch");
 assert.ok(platformRoleRpc>platformRoleBranch,"platform-role RPC must execute inside the guarded branch");
 assert.ok(companyFallback>platformRoleRpc,"ordinary company membership updates must remain in the non-platform fallback");
 assert.match(companyApp,/if\(!myshiftIsPlatformAdmin\|\|!myshiftCloudUser\|\|userId!==myshiftCloudUser\.id/,"owner-capability mutation must be restricted to the signed-in platform administrator");
 assert.match(companyApp,/myshiftSupabase\.rpc\("myshift_set_org_owner_capability"/,"company owner capability uses its dedicated server operation");
 assert.match(centralApp,/\.functions\.invoke\("manage-platform-user-account"/,"central account suspension/restoration uses the platform Edge Function");
 assert.doesNotMatch(centralApp,/\.from\s*\(\s*["']organization_members["']\s*\)\s*\.update/,"central must not directly update company memberships");
 assert.doesNotMatch(centralApp,/myshift_platform_update_company_member_role_by_id|myshift_set_org_owner_capability/,"central account administration must not reuse company UI mutation handlers");
});

 
test("service workers never cache navigations outside their own app scope", () => {
  for (const app of apps) {
    const source = workers[app];
    const scopeGuard = source.indexOf("isAppRequest");
    const navigateGuard = source.includes('request.mode === "navigate"')
      ? source.indexOf('request.mode === "navigate"')
      : source.indexOf('request.mode==="navigate"');
    assert.ok(scopeGuard >= 0, app + " computes an app-scope guard");
    assert.ok(navigateGuard > scopeGuard, app + " checks scope before navigation handling");
    const navBlock = source.slice(navigateGuard, source.indexOf("return;", navigateGuard));
    assert.ok(navBlock.includes("!isAppRequest"), app + " ignores cross-app navigation requests");
  }
});

test("same-origin cache handling is restricted to the app scope and approved shared modules", () => {
  for (const app of apps) {
    const source = workers[app];
    assert.ok(source.includes("isAppRequest || isSharedRequest") || source.includes("isAppRequest||isSharedRequest"));
    assert.ok(source.includes('new URL("../shared/", scopeUrl)') || source.includes('new URL("../shared/",scopeUrl)'));
    assert.ok(source.includes("url.pathname.startsWith(scopeUrl.pathname)"));
    assert.ok(source.includes("url.pathname.startsWith(sharedPath)"));
  }
});
