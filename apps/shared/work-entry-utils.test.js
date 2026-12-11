"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const test=require("node:test");
const dateSource=fs.readFileSync(path.join(__dirname,"date.js"),"utf8");
const source=fs.readFileSync(path.join(__dirname,"work-entry-utils.js"),"utf8");
function load(){
 const window={};
 vm.runInNewContext(dateSource,{window,Date,Number,String,Object,TypeError},{filename:"shared/date.js"});
 vm.runInNewContext(source,{window,Date,Math,Number,String,Object,Array,RegExp},{filename:"shared/work-entry-utils.js"});
 return window;
}
test("shared work-entry category mapping preserves Hungarian and database values",()=>{
 const w=load(),u=w.MYSHIFT_WORK_ENTRY_UTILS;
 assert.equal(u.categoryToDb("Munka"),"work");
 assert.equal(u.categoryToDb("Szabadság"),"vacation");
 assert.equal(u.categoryToDb("Betegszabadság"),"sick_leave");
 assert.equal(u.categoryToDb("Nem dolgoztam"),"not_worked");
 assert.equal(u.categoryToDb(" vacation "),"vacation");
 assert.equal(u.categoryToDb("unknown"),"");
 assert.equal(u.categoryLabel("sick_leave"),"Betegszabadság");
 assert.equal(u.categoryLabel("not_worked"),"Nem dolgoztam");
});
test("shared work-entry minutes preserve overnight, break and leave calculations",()=>{
 const u=load().MYSHIFT_WORK_ENTRY_UTILS;
 assert.equal(u.entryMinutes({category:"Munka",start_time:"08:00",end_time:"16:30",break_minutes:30}),480);
 assert.equal(u.entryMinutes({category:"work",start_time:"22:00",end_time:"06:00",break_minutes:30}),450);
 assert.equal(u.entryMinutes({category:"Szabadság",leave_hours:8}),480);
 assert.equal(u.entryMinutes({category:"Betegszabadság",leave_hours:4.5}),270);
 assert.equal(u.entryMinutes({category:"Nem dolgoztam",leave_hours:8}),0);
 assert.equal(u.entryMinutes({category:"Munka",start_time:"08:00",end_time:"08:00"}),0);
});
test("shared work-entry date functions delegate to the shared date module",()=>{
 const w=load(),u=w.MYSHIFT_WORK_ENTRY_UTILS;
 assert.equal(u.dateKey(new Date(2026,1,3)),"2026-02-03");
 assert.equal(u.isValidDateKey("2024-02-29"),true);
 assert.equal(u.isValidDateKey("2026-02-29"),false);
});
test("shared work-entry helpers retain legacy browser global names",()=>{
 const w=load(),u=w.MYSHIFT_WORK_ENTRY_UTILS;
 assert.equal(w.myshiftCompanyCategoryToDb,u.categoryToDb);
 assert.equal(w.myshiftCompanyEntryMinutes,u.entryMinutes);
 assert.equal(w.myshiftCompanyCategoryLabel,u.categoryLabel);
 assert.equal(w.myshiftCompanyDateKey,u.dateKey);
 assert.equal(w.myshiftCompanyIsValidDateKey,u.isValidDateKey);
 assert.ok(Object.isFrozen(u));
});
