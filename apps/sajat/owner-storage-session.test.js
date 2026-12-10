"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const test=require("node:test");
const ownerSource=fs.readFileSync(path.join(__dirname,"owner-storage.js"),"utf8");
const sessionSource=fs.readFileSync(path.join(__dirname,"owner-storage-session.js"),"utf8");
const bridgeSource=fs.readFileSync(path.join(__dirname,"owner-storage-bridge.js"),"utf8");
function storage(){
 const values=new Map();
 return {getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k),get length(){return values.size;},key:i=>Array.from(values.keys())[i]??null};
}
function setup(){
 const listeners=new Set(),localStorage=storage(),window={localStorage};
 let current={ready:false,user:null,revision:0};
 window.MYSHIFT_RUNTIME={get ready(){return current.ready;},subscribe(fn){listeners.add(fn);fn(current);return()=>listeners.delete(fn);}};
 vm.runInNewContext(ownerSource,{window,globalThis:{}});
 vm.runInNewContext(bridgeSource,{window,globalThis:{}});
 vm.runInNewContext(sessionSource,{window,globalThis:{}});
 return {window,localStorage,emit(next){current=next;for(const fn of listeners)fn(next);}};
}
test("owner session remains unavailable before Auth initialization",()=>{
 const s=setup(),state=s.window.MYSHIFT_SAJAT_OWNER_SESSION.getState();
 assert.equal(state.ready,false);assert.equal(state.storage,null);assert.equal(state.ownerId,null);
});
test("authenticated owner receives only their own immutable namespace",()=>{
 const s=setup();
 s.emit({ready:true,user:{id:"owner-1"},revision:1});
 const first=s.window.MYSHIFT_SAJAT_OWNER_SESSION.getState();
 first.storage.setItem("works","owner-one");
 s.emit({ready:true,user:{id:"owner-2"},revision:2});
 const second=s.window.MYSHIFT_SAJAT_OWNER_SESSION.getState();
 assert.equal(second.storage.getItem("works"),null);
 second.storage.setItem("works","owner-two");
 assert.equal(first.storage.getItem("works"),"owner-one");
 assert.equal(second.storage.getItem("works"),"owner-two");
});
test("sign-out immediately removes the active owner binding",()=>{
 const s=setup();
 s.emit({ready:true,user:{id:"owner-1"},revision:1});
 s.emit({ready:true,user:null,revision:2,event:"SIGNED_OUT"});
 const state=s.window.MYSHIFT_SAJAT_OWNER_SESSION.getState();
 assert.equal(state.ownerId,null);assert.equal(state.storage,null);
});
test("stale Auth revisions cannot restore an older owner",()=>{
 const s=setup();
 s.emit({ready:true,user:{id:"new-owner"},revision:8});
 s.emit({ready:true,user:{id:"old-owner"},revision:7});
 assert.equal(s.window.MYSHIFT_SAJAT_OWNER_SESSION.getState().ownerId,"new-owner");
});
test("destroy unsubscribes and clears active owner binding",()=>{
 const s=setup();
 s.emit({ready:true,user:{id:"owner-1"},revision:1});
 s.window.MYSHIFT_SAJAT_OWNER_SESSION.destroy();
 assert.equal(s.window.MYSHIFT_SAJAT_OWNER_SESSION.getState().storage,null);
});

test("storage access failure clears the previous owner binding",()=>{
 const s=setup();
 s.emit({ready:true,user:{id:"owner-1"},revision:1});
 Object.defineProperty(s.window,"localStorage",{configurable:true,get(){throw new Error("storage denied");}});
 s.emit({ready:true,user:{id:"owner-2"},revision:2});
 const state=s.window.MYSHIFT_SAJAT_OWNER_SESSION.getState();
 assert.equal(state.ownerId,null);assert.equal(state.storage,null);
});

test("session capture requires Auth readiness and exact legacy owner binding",()=>{
 const s=setup();
 assert.equal(s.window.MYSHIFT_SAJAT_OWNER_SESSION.captureLegacySnapshot().code,"owner-session-not-ready");
 s.localStorage.setItem("myshift_local_owner_v1","owner-1");
 s.localStorage.setItem("works","[{\"date\":\"2026-12-10\"}]");
 s.emit({ready:true,user:{id:"owner-1"},revision:1});
 const result=s.window.MYSHIFT_SAJAT_OWNER_SESSION.captureLegacySnapshot();
 assert.equal(result.ok,true);assert.equal(result.deletedLegacyData,false);assert.equal(result.activated,false);
 assert.equal(s.window.MYSHIFT_SAJAT_OWNER_SESSION.getState().storage.getItem("works"),"[{\"date\":\"2026-12-10\"}]");
});
test("session capture refuses another account's legacy namespace",()=>{
 const s=setup();
 s.localStorage.setItem("myshift_local_owner_v1","owner-2");
 s.localStorage.setItem("works","other-user");
 s.emit({ready:true,user:{id:"owner-1"},revision:1});
 const result=s.window.MYSHIFT_SAJAT_OWNER_SESSION.captureLegacySnapshot();
 assert.equal(result.code,"legacy-owner-mismatch");
 assert.equal(s.window.MYSHIFT_SAJAT_OWNER_SESSION.getState().storage.getItem("works"),null);
});

test("capture fails closed if legacy localStorage becomes inaccessible",()=>{
 const s=setup();
 s.localStorage.setItem("myshift_local_owner_v1","owner-1");
 s.emit({ready:true,user:{id:"owner-1"},revision:1});
 Object.defineProperty(s.window,"localStorage",{configurable:true,get(){throw new Error("storage denied");}});
 const result=s.window.MYSHIFT_SAJAT_OWNER_SESSION.captureLegacySnapshot();
 assert.equal(result.code,"legacy-storage-unavailable");
 assert.equal(result.executed,false);
 assert.equal(result.deletedLegacyData,false);
});
