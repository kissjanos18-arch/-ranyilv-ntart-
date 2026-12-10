"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const test=require("node:test");
const source=fs.readFileSync(path.join(__dirname,"owner-cloud-routing.js"),"utf8");
function setup(){
 const window={};let auth={ready:false,revision:0,user:null};let owner={ready:false,revision:0,ownerId:null,storage:null};
 window.MYSHIFT_RUNTIME={get ready(){return auth.ready;},get revision(){return auth.revision;},get user(){return auth.user;},isCurrentRevision(revision){return revision===auth.revision;}};
 window.MYSHIFT_SAJAT_OWNER_SESSION={getState(){return owner;}};
 vm.runInNewContext(source,{window});
 return {api:window.MYSHIFT_SAJAT_CLOUD_ROUTING,setAuth(v){auth=v;},setOwner(v){owner=v;}};
}
function storage(){const values=new Map();return {getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)};}
test("routing is blocked until Auth is initialized",()=>{const s=setup();assert.equal(s.api.resolve().code,"auth-not-ready");});
test("routing refuses signed-out state and never permits legacy fallback",()=>{const s=setup();s.setAuth({ready:true,revision:1,user:null});assert.equal(s.api.resolve().code,"no-authenticated-owner");});
test("routing requires owner session to match Auth identity and revision",()=>{const s=setup(),store=storage();s.setAuth({ready:true,revision:4,user:{id:"owner-a"}});s.setOwner({ready:true,revision:3,ownerId:"owner-a",storage:store});assert.equal(s.api.resolve().code,"auth-revision-mismatch");s.setOwner({ready:true,revision:4,ownerId:"owner-b",storage:store});assert.equal(s.api.resolve().code,"owner-identity-mismatch");});
test("routing exposes only the matching owner-bound adapter",()=>{const s=setup(),store=storage();s.setAuth({ready:true,revision:5,user:{id:"owner-a"}});s.setOwner({ready:true,revision:5,ownerId:"owner-a",storage:store});const route=s.api.resolve();assert.equal(route.ok,true);assert.equal(route.storage,store);assert.equal(route.ownerId,"owner-a");assert.equal(route.legacyFallbackAllowed,false);assert.equal(route.isCurrent(),true);});
test("a previously issued route becomes invalid immediately after Auth changes",()=>{const s=setup(),store=storage();s.setAuth({ready:true,revision:5,user:{id:"owner-a"}});s.setOwner({ready:true,revision:5,ownerId:"owner-a",storage:store});const route=s.api.resolve();s.setAuth({ready:true,revision:6,user:{id:"owner-b"}});s.setOwner({ready:true,revision:6,ownerId:"owner-b",storage:storage()});assert.equal(route.isCurrent(),false);});
test("route becomes invalid if the owner session changes without a matching revision",()=>{const s=setup(),store=storage();s.setAuth({ready:true,revision:2,user:{id:"owner-a"}});s.setOwner({ready:true,revision:2,ownerId:"owner-a",storage:store});const route=s.api.resolve();s.setOwner({ready:true,revision:1,ownerId:"owner-a",storage:store});assert.equal(route.isCurrent(),false);});
test("routing fails closed when owner storage is unavailable",()=>{const s=setup();s.setAuth({ready:true,revision:2,user:{id:"owner-a"}});s.setOwner({ready:true,revision:2,ownerId:"owner-a",storage:null});assert.equal(s.api.resolve().code,"owner-storage-unavailable");});
