"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const test=require("node:test");
const source=fs.readFileSync(path.join(__dirname,"personal-access-gate.js"),"utf8");
function setup({userId="user-1",getUserId,getSessionKey,rpc,isCurrent,onChange}={}){
 const window={};vm.runInNewContext(source,{window,globalThis:{}});
 const gate=window.MYSHIFT_PERSONAL_ACCESS_GATE.createPersonalWorkspaceAccessGate({
  rpc:rpc||(async()=>({data:true,error:null})),
  getUserId:getUserId||(()=>userId),
  getSessionKey:getSessionKey||(()=>"session-1"),
  isCurrent:isCurrent||(()=>true),
  onChange
 });
 return {gate,window};
}
test("existing personal access is confirmed by the server and cached per user",async()=>{
 let calls=0;const {gate}=setup({rpc:async()=>{calls++;return {data:true,error:null};}});
 assert.deepEqual({...await gate.check()},{ok:true,hasAccess:true,cached:false});
 assert.deepEqual({...await gate.check()},{ok:true,hasAccess:true,cached:true});
 assert.equal(calls,1);
});
test("missing personal access fails closed and can be activated explicitly",async()=>{
 const names=[];const {gate}=setup({rpc:async name=>{names.push(name);return name==="myshift_has_personal_workspace_access"?{data:false}:{data:{success:true,already_granted:false}};}});
 assert.equal((await gate.check()).hasAccess,false);
 assert.equal((await gate.activate()).ok,true);
 assert.equal((await gate.check()).hasAccess,true);
 assert.deepEqual(names,["myshift_has_personal_workspace_access","myshift_activate_personal_workspace"]);
});
test("RPC errors fail closed and are surfaced to the UI",async()=>{
 let observed;const {gate}=setup({rpc:async()=>({data:null,error:new Error("offline")}),onChange:s=>observed=s});
 const result=await gate.check(true);
 assert.equal(result.ok,false);assert.equal(result.hasAccess,false);
 assert.equal(observed.error.message,"offline");
});
test("a stale account response cannot grant access to the next account",async()=>{
 let current="user-1",resolve;
 const {gate}=setup({getUserId:()=>current,rpc:()=>new Promise(r=>resolve=r),isCurrent:id=>id===current});
 const pending=gate.check();current="user-2";resolve({data:true,error:null});
 const result=await pending;
 assert.equal(result.ok,false);assert.equal(result.code,"stale-session");
 assert.equal(gate.getState().userId,"");
});
test("activation requires a positive server confirmation",async()=>{
 const {gate}=setup({rpc:async()=>({data:{success:false},error:null})});
 const result=await gate.activate();
 assert.equal(result.ok,false);assert.equal(result.code,"activation-failed");
 assert.equal(gate.getState().hasAccess,null);
});
test("clear removes cached access between sessions",async()=>{
 const {gate}=setup();await gate.check();gate.clear();
 assert.deepEqual({...gate.getState()},{userId:"",hasAccess:null});
});

test("a stale response from an earlier login of the same account is rejected",async()=>{
 let revision=1,resolve;
 const {gate}=setup({getSessionKey:()=>revision,rpc:()=>new Promise(r=>resolve=r),isCurrent:()=>true});
 const pending=gate.check();revision=2;resolve({data:true,error:null});
 const result=await pending;
 assert.equal(result.ok,false);assert.equal(result.code,"stale-session");
 assert.equal(gate.getState().userId,"");
});

test("a stale RPC error from an earlier login cannot overwrite the current access UI",async()=>{
 let revision=1,reject,observed=null;
 const {gate}=setup({getSessionKey:()=>revision,rpc:()=>new Promise((_,r)=>reject=r),isCurrent:()=>true,onChange:s=>observed=s});
 const pending=gate.check();revision=2;reject(new Error("old session failed"));
 const result=await pending;
 assert.equal(result.code,"stale-session");
 assert.equal(observed,null);
 assert.equal(gate.getState().userId,"");
});

test("SAJÁT app loads the access gate before inline code and blocks sync without access",()=>{
 const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
 const worker=fs.readFileSync(path.join(__dirname,"service-worker.js"),"utf8");
 const moduleTag=html.indexOf('<script src="./personal-access-gate.js"></script>');
 const inlineGate=html.indexOf("const myshiftPersonalAccessGate=");
 const syncGate=html.indexOf("const access=await myshiftPersonalAccessGate.check()");
 const syncLifecycle=html.indexOf("myshiftCloudLifecycle.run(\"pull\",userId");
 assert.ok(moduleTag>=0&&inlineGate>moduleTag);
 assert.ok(syncGate>=0&&syncLifecycle>syncGate);
 assert.match(html,/id="personalWorkspaceActivateButton"[^>]*onclick="myshiftActivatePersonalWorkspace\(\)"/);
 assert.match(worker,/\.\/personal-access-gate\.js/);
});
test("CÉGES and KÖZPONTI PWAs do not load the personal access gate",()=>{
 for(const app of ["ceges","kozponti"]){
  const html=fs.readFileSync(path.join(__dirname,"..",app,"index.html"),"utf8");
  assert.doesNotMatch(html,/personal-access-gate\.js|myshift_activate_personal_workspace/);
 }
});
