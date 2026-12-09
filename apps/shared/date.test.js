"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const test=require("node:test");
const source=fs.readFileSync(path.join(__dirname,"date.js"),"utf8");
function load(){
 const window={};
 vm.runInNewContext(source,{window,Date,Number,String,Object,TypeError},{filename:"shared/date.js"});
 return window.MYSHIFT_DATE;
}
test("date-key validation accepts real calendar dates and leap days",()=>{
 const date=load();
 assert.equal(date.isValidDateKey("2024-02-29"),true);
 assert.equal(date.isValidDateKey("2000-02-29"),true);
 assert.equal(date.isValidDateKey("2026-12-09"),true);
});
test("date-key validation rejects impossible dates and malformed values",()=>{
 const date=load();
 for(const value of ["2026-02-29","1900-02-29","2026-13-01","2026-00-10","2026-04-31","2026-2-01","2026-02-1","",null,20261209])assert.equal(date.isValidDateKey(value),false,String(value));
});
test("local date keys retain local calendar fields",()=>{
 const date=load();
 assert.equal(date.toLocalDateKey(new Date(2026,11,9,23,59)),"2026-12-09");
});
test("date formatter rejects invalid Date objects",()=>{
 const date=load();
 assert.throws(()=>date.toLocalDateKey(new Date(NaN)),TypeError);
});
