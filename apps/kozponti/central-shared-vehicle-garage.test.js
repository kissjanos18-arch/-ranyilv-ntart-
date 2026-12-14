"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const test=require("node:test");
const root=__dirname;
const html=fs.readFileSync(path.join(root,"index.html"),"utf8");
const app=fs.readFileSync(path.join(root,"central.js"),"utf8");
const worker=fs.readFileSync(path.join(root,"service-worker.js"),"utf8");
test("GARAGE tab and every pane have unique matching DOM identifiers",()=>{
 const ids=[...html.matchAll(/\bid=["']([^"']+)["']/g)].map(x=>x[1]);
 assert.equal(new Set(ids).size,ids.length);
 for(const id of ["central-garage-refresh","central-garage-search","central-garage-vehicle-list","central-garage-request-list","central-garage-access-list","central-garage-audit-list","central-garage-status"]) assert.ok(ids.includes(id),id);
 assert.match(html,/data-central-tab="garage"/);
 assert.match(html,/data-central-pane="garage"/);
});
test("central GARAGE reads only the shared vehicle governance tables",()=>{
 for(const table of ["shared_vehicles","shared_vehicle_requests","shared_vehicle_access","shared_vehicle_audit_log"]) assert.ok(app.includes('from("'+table+'")'),table);
 assert.doesNotMatch(app,/from\("(?:organization_vehicles|personal_vehicles|drives|organization_drives)"\)/);
});
test("all privileged GARAGE actions use server-side authorization RPCs",()=>{
 assert.match(app,/rpc\("myshift_review_shared_vehicle_request"/);
 assert.match(app,/rpc\("myshift_revoke_shared_vehicle_access"/);
 assert.doesNotMatch(app,/from\("shared_vehicle_(?:requests|access)"\)\.update/);
});
test("GARAGE actions require explicit confirmation and refresh after server confirmation",()=>{
 assert.match(app,/if\(!window\.confirm\(prompt\)\) return/);
 assert.match(app,/if\(result\.data!==true\)/);
 assert.match(app,/await loadSharedVehicleGarage\(\)/);
});
test("GARAGE load errors explain that the additive Supabase migration may be pending",()=>{
 assert.match(app,/Ellenőrizd, hogy a közös jármű migráció telepítve van-e/);
});
test("central service worker cache is bumped for the new GARAGE UI",()=>{
 assert.match(worker,/CACHE_VERSION = "v22"/);
 assert.match(worker,/"\.\/central\.js"/);
});
