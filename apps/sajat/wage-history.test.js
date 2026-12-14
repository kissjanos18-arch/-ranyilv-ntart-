"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const test=require("node:test");
const source=fs.readFileSync(path.join(__dirname,"wage-history.js"),"utf8");
function api(){const window={};vm.runInNewContext(source,{window,Date,Number,String,Object,Map,RangeError,TypeError,Error,globalThis:window},{filename:"wage-history.js"});return window.MYSHIFT_WAGE_HISTORY;}
test("legacy rate becomes the initial dated wage",()=>{const a=api();assert.equal(a.rateAt([], "2026-12-31",3000),3000);});
test("the effective date is inclusive and never leaks across its boundary",()=>{const a=api();const h=a.add([],3000,3500,"2027-01-01","2026-12-14T10:00:00Z");assert.equal(a.rateAt(h,"2026-12-31",3000),3000);assert.equal(a.rateAt(h,"2027-01-01",3000),3500);assert.equal(a.rateAt(h,"2027-01-02",3000),3500);});
test("late-entered work uses its work date, not its entry date",()=>{const a=api();const h=a.add([],3000,3500,"2027-01-01","2027-01-05T10:00:00Z");assert.equal(a.rateAt(h,"2026-12-20",3000),3000);});
test("multiple raises select the most recent effective date at or before work date",()=>{const a=api();let h=a.add([],3000,3500,"2027-01-01","2026-12-01T00:00:00Z");h=a.add(h,3000,4000,"2027-03-01","2027-02-01T00:00:00Z");assert.equal(a.rateAt(h,"2027-02-28",3000),3500);assert.equal(a.rateAt(h,"2027-03-01",3000),4000);});
test("backdated change is explicit, sorted, and records the previous rate",()=>{const a=api();let h=a.add([],3000,4000,"2027-03-01","2027-02-01T00:00:00Z");h=a.add(h,3000,3500,"2027-01-01","2027-02-02T00:00:00Z");assert.equal(JSON.stringify(h.map(x=>x.effectiveFrom)),JSON.stringify(["0001-01-01","2027-01-01","2027-03-01"]));assert.equal(h[1].previousRate,3000);assert.equal(h[2].previousRate,3500);});
test("invalid dates, duplicate dates and invalid rates are rejected",()=>{const a=api();assert.throws(()=>a.add([],3000,3500,"2027-02-30"),/dátum/i);assert.throws(()=>a.add([],3000,0,"2027-01-01"),/órabér/i);const h=a.add([],3000,3500,"2027-01-01");assert.throws(()=>a.add(h,3000,3600,"2027-01-01"),/már van/i);});
