"use strict";
const assert=require("node:assert/strict");
const vm=require("node:vm");
const fs=require("node:fs");
const path=require("node:path");
const test=require("node:test");
const source=fs.readFileSync(path.join(__dirname,"wage-accounting.js"),"utf8");
const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
function api(){const window={};vm.runInNewContext(source,{window,JSON,Number,String,Object,Array,TypeError,Error,Date},{filename:"wage-accounting.js"});return window.MYSHIFT_WAGE_ACCOUNTING;}
test("monthly closure freezes a detached payroll and entry snapshot",()=>{
 const a=api(),entries=[{date:"2026-11-02",category:"Munka",wageRate:3000,wageAmount:24000}],payroll={normal:8,total:24000};
 const closure=a.createClosure("2026-11",entries,[],payroll,0,"2026-12-01T10:00:00Z");
 entries[0].estimatedPay=999;payroll.total=999;
 assert.equal(closure.workEntries[0].wageRate,3000);assert.equal(closure.workEntries[0].wageAmount,24000);assert.equal(closure.payroll.total,24000);
});
test("duplicate month closures are rejected and months are sorted",()=>{
 const a=api(),one=a.createClosure("2026-11",[],[],{},0),two=a.createClosure("2026-10",[],[],{},0);
 const rows=a.appendClosure(a.appendClosure([],one),two);
 assert.deepEqual(Array.from(rows,x=>x.month),["2026-10","2026-11"]);
 assert.throws(()=>a.appendClosure(rows,one),/már le van zárva/i);
});
test("retroactive corrections are append-only and separately totaled",()=>{
 const a=api(),correction={id:"retro-1",month:"2026-11",entries:[{date:"2026-11-02",previousPay:24000,newPay:28000,delta:4000}],workDelta:4000,drivingDelta:0};
 const rows=a.appendCorrection([],correction);
 assert.equal(a.correctionsForMonth(rows,"2026-11"),4000);
 assert.throws(()=>a.appendCorrection(rows,correction),/már szerepel/i);
 assert.equal(correction.entries[0].previousPay,24000);
});
test("a closed payroll keeps its original values and exposes correction as a separate delta",()=>{
 const a=api(),merged=a.mergePayroll({normal:24000,total:24000},{normal:0,total:0},4000);
 assert.equal(merged.normal,24000);assert.equal(merged.total,28000);assert.equal(merged.correctionAmount,4000);
});
test("invalid months cannot be closed",()=>{
 const a=api();assert.throws(()=>a.createClosure("2026-13",[],[],{},0),/hónap/i);
});

test("SAJÁT monthly reports use the immutable closure view",()=>{
 assert.match(html,/personalWageMonthView\(m,es\)/);
 assert.match(html,/renderWageMonthClosure\(m\)/);
 assert.match(html,/personalWageAwareCalculate/);
});
test("closed work dates cannot be overwritten or deleted",()=>{
 assert.match(html,/closedMonth&&\(works\.some\(entry=>entry\.date===date\)/);
 assert.match(html,/closure&&works\.some\(entry=>entry\.date===editDate\)/);
});
test("backdated wage changes append before-and-after correction records",()=>{
 assert.match(html,/previousPay,newPay,delta/);
 assert.match(html,/appendCorrection\(corrections,correction\)/);
 assert.match(html,/snapshotEntries=entries\.map/);
 assert.match(html,/typeof frozen\.wageAmount==="number"\?frozen\.wageAmount/);
 assert.match(html,/wageMonthClosures/);
});
test("a late entry in an unrecorded day of a closed month is calculated separately",()=>{
 assert.match(html,/lateEntries=entries\.filter\(e=>!frozenDates\.has\(e\.date\)\)/);
 assert.match(html,/lateDrives=drives\.filter/);
 assert.match(html,/payroll\.correctionAmount=workDelta/);
});

test("closed months start with separate empty late-entry ledgers",()=>{
 const a=api(),closure=a.createClosure("2026-11",[],[],{},0);
 assert.deepEqual(Array.from(closure.lateEntries),[]);
 assert.deepEqual(Array.from(closure.lateDriveEntries),[]);
 assert.equal(JSON.stringify(closure.latePayroll),"{}");
 assert.equal(closure.lateDrivingPay,0);
});

test("successive retroactive changes use the latest audited amount instead of double-counting",()=>{
 assert.match(html,/previousCorrection=corrections\.flatMap\(item=>item\.entries\|\|\[\]\)/);
 assert.match(html,/previousCorrection\?\.newPay/);
 assert.match(html,/entryId:personalWageDriveKey\(frozen\)/);
});

test("retroactive changes keep an audit record for open months and apply deltas only to closed snapshots",()=>{
 assert.match(html,/appliedToClosedSnapshot:!!closure/);
 assert.match(html,/if\(closure\)bucket\.workDelta\+=delta/);
 assert.match(html,/if\(closure\)bucket\.drivingDelta\+=delta/);
 assert.match(html,/previousPay,newPay,delta/);
});
