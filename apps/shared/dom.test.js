"use strict";

const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const test=require("node:test");

const source=fs.readFileSync(path.join(__dirname,"dom.js"),"utf8");
function load(){
 const document={getElementById:id=>({id}),querySelectorAll:selector=>({selector,kind:"NodeList"})};
 const context={document,console};
 context.window=context;
 vm.runInNewContext(source,context,{filename:"dom.js"});
 return context;
}

test("shared DOM lookup is exposed through the MYSHIFT_DOM namespace",()=>{
 const context=load();
 assert.equal(context.MYSHIFT_DOM.getElementById("sample").id,"sample");
 assert.equal(context.$,undefined);
 assert.equal(context.myshiftFetchAllRows,undefined);
});

test("shared pagination collects every full page and the final partial page",async()=>{
 const context=load();
 const pages=[[{id:1},{id:2}],[{id:3},{id:4}],[{id:5}]];
 const offsets=[];
 const result=await context.MYSHIFT_DOM.fetchAllRows(()=>{
  const offset=offsets.length*2;
  offsets.push(offset);
  return {range(from,to){assert.equal(from,offset);assert.equal(to,offset+1);return Promise.resolve({data:pages[offset/2],error:null});}};
 },2);
 assert.deepEqual(Array.from(result.data,row=>row.id),[1,2,3,4,5]);
 assert.equal(result.error,null);
 assert.deepEqual(offsets,[0,2,4]);
});

test("shared pagination returns the query error without exposing partial rows",async()=>{
 const context=load();
 const error={message:"permission denied"};
 let calls=0;
 const result=await context.MYSHIFT_DOM.fetchAllRows(()=>({range:async()=>{calls++;return {data:null,error};}}),2);
 assert.equal(result.data,null);
 assert.equal(result.error,error);
 assert.equal(calls,1);
});

test("shared pagination treats non-array response data as an empty page",async()=>{
 const context=load();
 const result=await context.MYSHIFT_DOM.fetchAllRows(()=>({range:async()=>({data:null,error:null})}));
 assert.deepEqual(Array.from(result.data),[]);
 assert.equal(result.error,null);
});

test("shared pagination rejects invalid factories and non-positive or unsafe page sizes",async()=>{
 const context=load();
 await assert.rejects(context.MYSHIFT_DOM.fetchAllRows(null),error=>error?.name==="TypeError");
 for(const size of [0,-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1]){
  await assert.rejects(context.MYSHIFT_DOM.fetchAllRows(()=>({range:async()=>({data:[],error:null})}),size),error=>error?.name==="RangeError");
 }
});


test("shared querySelectorAll delegates to the browser document without wrapping its result",()=>{
 const context=load();
 const result=context.MYSHIFT_DOM.querySelectorAll("[data-example]");
 assert.equal(result.selector,"[data-example]");
 assert.equal(result.kind,"NodeList");
});

test("shared HTML escaping handles all HTML-sensitive characters",()=>{
 const escapeHtml=load().MYSHIFT_DOM.escapeHtml;
 assert.equal(escapeHtml('<tag attr="x">& \'text\'</tag>'),'&lt;tag attr=&quot;x&quot;&gt;&amp; &#39;text&#39;&lt;/tag&gt;');
 assert.equal(escapeHtml(null),"");
 assert.equal(escapeHtml(undefined),"");
 assert.equal(escapeHtml(42),"42");
 assert.equal(escapeHtml("plain text"),"plain text");
 assert.equal(escapeHtml("C:\\MYSHIFT\\data"),"C:\\MYSHIFT\\data");
});
