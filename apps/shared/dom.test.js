"use strict";

const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const test=require("node:test");

const source=fs.readFileSync(path.join(__dirname,"dom.js"),"utf8");
function load(){
 const calls=[];
 const document={getElementById:id=>({id})};
 const context={document,console};
 vm.runInNewContext(source,context,{filename:"dom.js"});
 return {context,calls};
}

test("shared DOM lookup delegates to the current document",()=>{
 const {context}=load();
 assert.equal(vm.runInNewContext('$("sample")',context).id,"sample");
});

test("shared pagination collects every full page and the final partial page",async()=>{
 const {context}=load();
 const pages=[[{id:1},{id:2}],[{id:3},{id:4}],[{id:5}]];
 const offsets=[];
 const result=await context.myshiftFetchAllRows(()=>{
  const offset=offsets.length*2;
  offsets.push(offset);
  return {range(from,to){assert.equal(from,offset);assert.equal(to,offset+1);return Promise.resolve({data:pages[offset/2],error:null});}};
 },2);
 assert.deepEqual(Array.from(result.data,row=>row.id),[1,2,3,4,5]);
 assert.equal(result.error,null);
 assert.deepEqual(offsets,[0,2,4]);
});

test("shared pagination returns the query error without exposing partial rows",async()=>{
 const {context}=load();
 const error={message:"permission denied"};
 let calls=0;
 const result=await context.myshiftFetchAllRows(()=>({range:async()=>{calls++;return {data:null,error};}}),2);
 assert.equal(result.data,null);
 assert.equal(result.error,error);
 assert.equal(calls,1);
});

test("shared pagination treats non-array response data as an empty page",async()=>{
 const {context}=load();
 const result=await context.myshiftFetchAllRows(()=>({range:async()=>({data:null,error:null})}));
 assert.deepEqual(Array.from(result.data),[]);
 assert.equal(result.error,null);
});

test("shared pagination rejects invalid factories and non-positive or unsafe page sizes",async()=>{
 const {context}=load();
 await assert.rejects(context.myshiftFetchAllRows(null),error=>error?.name==="TypeError");
 for(const size of [0,-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1]){
  await assert.rejects(context.myshiftFetchAllRows(()=>({range:async()=>({data:[],error:null})}),size),error=>error?.name==="RangeError");
 }
});
