"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const test=require("node:test");
const source=fs.readFileSync(path.join(__dirname,"owner-storage-bridge.js"),"utf8");
const ownerSource=fs.readFileSync(path.join(__dirname,"owner-storage.js"),"utf8");
function makeStorage(seed={}){
 const values=new Map(Object.entries(seed));
 return {getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k),key:i=>Array.from(values.keys())[i]??null,get length(){return values.size;},dump:()=>Object.fromEntries(values)};
}
function setup(seed){
 const window={};vm.runInNewContext(ownerSource,{window,globalThis:{}});
 vm.runInNewContext(source,{window,globalThis:{}});
 const legacy=makeStorage(seed),owner=window.MYSHIFT_SAJAT_OWNER_STORAGE.createOwnerStorage({storage:makeStorage(),ownerId:"user-1"});
 return {api:window.MYSHIFT_SAJAT_OWNER_STORAGE_BRIDGE,legacy,owner};
}
test("capture refuses legacy data without exact authenticated owner match",()=>{
 const s=setup({works:"[]"});
 assert.equal(s.api.captureLegacySnapshot({legacyStorage:s.legacy,ownerStorage:s.owner,ownerId:"user-1"}).code,"legacy-owner-mismatch");
 assert.equal(s.owner.listKeys().length,0);
});
test("capture copies only allowlisted keys and verifies owner-scoped readback",()=>{
 const s=setup({myshift_local_owner_v1:"user-1",works:"[1]",drives:"[2]",unknown_secret:"no",myshift_local_archive_v1:"ignore","myshift_local_archive_v1:user-2:456":"other-owner"});
 const result=s.api.captureLegacySnapshot({legacyStorage:s.legacy,ownerStorage:s.owner,ownerId:"user-1"});
 assert.equal(result.ok,true);assert.equal(result.deletedLegacyData,false);assert.equal(result.activated,false);
 assert.equal(s.owner.getItem("works"),"[1]");assert.equal(s.owner.getItem("drives"),"[2]");
 assert.equal(s.owner.getItem("unknown_secret"),null);assert.equal(s.owner.getItem("archive_456"),null);assert.equal(s.legacy.getItem("works"),"[1]");
});
test("capture includes timestamped archives under a safe logical key",()=>{
 const s=setup({myshift_local_owner_v1:"user-1","myshift_local_archive_v1:user-1:123":"archive-data"});
 const result=s.api.captureLegacySnapshot({legacyStorage:s.legacy,ownerStorage:s.owner,ownerId:"user-1"});
 assert.equal(result.ok,true);assert.equal(s.owner.getItem("archive_123"),"archive-data");
});
test("capture is idempotent when the owner namespace already contains exact values",()=>{
 const s=setup({myshift_local_owner_v1:"user-1",works:"[1]"});
 s.owner.setItem("works","[1]");
 const result=s.api.captureLegacySnapshot({legacyStorage:s.legacy,ownerStorage:s.owner,ownerId:"user-1"});
 assert.equal(result.ok,true);assert.equal(result.written,0);assert.equal(result.alreadyPresent,1);
});
test("capture stops on a conflicting owner target without overwriting it",()=>{
 const s=setup({myshift_local_owner_v1:"user-1",works:"legacy"});
 s.owner.setItem("works","different");
 const result=s.api.captureLegacySnapshot({legacyStorage:s.legacy,ownerStorage:s.owner,ownerId:"user-1"});
 assert.equal(result.code,"owner-target-conflict");assert.equal(s.owner.getItem("works"),"different");
});
test("capture never accepts a different owner or deletes legacy data",()=>{
 const s=setup({myshift_local_owner_v1:"user-2",works:"[1]"});
 const result=s.api.captureLegacySnapshot({legacyStorage:s.legacy,ownerStorage:s.owner,ownerId:"user-1"});
 assert.equal(result.code,"legacy-owner-mismatch");assert.equal(s.legacy.getItem("works"),"[1]");
});

test("capture rolls back newly written owner values if a legacy source changes afterward",()=>{
 const s=setup({myshift_local_owner_v1:"user-1",works:"old-value"});
 let reads=0;
 const legacy={
  getItem(key){if(key==="works"){reads++;return reads>=5?"changed-value":"old-value";}return s.legacy.getItem(key);},
  setItem:(...args)=>s.legacy.setItem(...args),
  removeItem:(...args)=>s.legacy.removeItem(...args),
  key:i=>s.legacy.key(i),
  get length(){return s.legacy.length;}
 };
 const result=s.api.captureLegacySnapshot({legacyStorage:legacy,ownerStorage:s.owner,ownerId:"user-1"});
 assert.equal(result.code,"legacy-source-changed-after-capture");
 assert.equal(result.rolledBack,true);
 assert.equal(s.owner.getItem("works"),null);
 assert.equal(s.legacy.getItem("works"),"old-value");
});

test("capture rolls back newly written owner values when readback verification fails",()=>{
 const s=setup({myshift_local_owner_v1:"user-1",works:"legacy"});
 const originalGet=s.owner.getItem.bind(s.owner);
 let failedReadback=false;
 const owner={...s.owner,getItem(key){
  if(key==="works"&&!failedReadback&&originalGet(key)==="legacy"){
   failedReadback=true;
   return null;
  }
  return originalGet(key);
 }};
 const result=s.api.captureLegacySnapshot({legacyStorage:s.legacy,ownerStorage:owner,ownerId:"user-1"});
 assert.equal(result.code,"owner-readback-failed");
 assert.equal(result.rolledBack,true);
 assert.equal(s.owner.getItem("works"),null);
 assert.equal(s.legacy.getItem("works"),"legacy");
});

test("capture reports incomplete rollback and preserves a concurrent target replacement",()=>{
 const s=setup({myshift_local_owner_v1:"user-1",works:"legacy"});
 const owner={...s.owner,writeBatch(entries){
  const result=s.owner.writeBatch(entries);
  s.owner.setItem("works","concurrent-value");
  return result;
 }};
 const result=s.api.captureLegacySnapshot({legacyStorage:s.legacy,ownerStorage:owner,ownerId:"user-1"});
 assert.equal(result.code,"owner-readback-failed");
 assert.equal(result.rolledBack,false);
 assert.equal(result.rollbackErrors.length,1);
 assert.equal(s.owner.getItem("works"),"concurrent-value");
 assert.equal(s.legacy.getItem("works"),"legacy");
});

test("capture reports partial batch-write rollback failures",()=>{
 const s=setup({myshift_local_owner_v1:"user-1",works:"legacy"});
 const owner={...s.owner,writeBatch(){
  s.owner.setItem("works","partial-write");
  const error=new Error("simulated batch failure");
  error.rollbackErrors=["rollback denied"];
  throw error;
 }};
 const result=s.api.captureLegacySnapshot({legacyStorage:s.legacy,ownerStorage:owner,ownerId:"user-1"});
 assert.equal(result.code,"owner-write-failed");
 assert.equal(result.rolledBack,false);
 assert.equal(result.rollbackErrors[0],"rollback denied");
 assert.equal(s.owner.getItem("works"),"partial-write");
});
