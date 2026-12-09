"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const test=require("node:test");
const source=fs.readFileSync(path.join(__dirname,"company-domain-utils.js"),"utf8");
const context={Date,Math,Number,String,Object,Array,RegExp};
vm.createContext(context);
vm.runInContext(source,context);
test("company categories normalize Hungarian and database values",()=>{
 assert.equal(context.myshiftCompanyCategoryToDb("Munka"),"work");
 assert.equal(context.myshiftCompanyCategoryToDb("Szabadság"),"vacation");
 assert.equal(context.myshiftCompanyCategoryToDb("Betegszabadság"),"sick_leave");
 assert.equal(context.myshiftCompanyCategoryToDb("Nem dolgoztam"),"not_worked");
 assert.equal(context.myshiftCompanyCategoryToDb("vacation"),"vacation");
 assert.equal(context.myshiftCompanyCategoryToDb("unknown"),"");
 assert.equal(context.myshiftCompanyCategoryLabel("sick_leave"),"Betegszabadság");
});
test("company entry minutes handle work, overnight shifts, breaks and leave",()=>{
 assert.equal(context.myshiftCompanyEntryMinutes({category:"Munka",start_time:"08:00",end_time:"16:30",break_minutes:30}),480);
 assert.equal(context.myshiftCompanyEntryMinutes({category:"work",start_time:"22:00",end_time:"06:00",break_minutes:30}),450);
 assert.equal(context.myshiftCompanyEntryMinutes({category:"Szabadság",leave_hours:8}),480);
 assert.equal(context.myshiftCompanyEntryMinutes({category:"Betegszabadság",leave_hours:4.5}),270);
 assert.equal(context.myshiftCompanyEntryMinutes({category:"Nem dolgoztam",leave_hours:8}),0);
 assert.equal(context.myshiftCompanyEntryMinutes({category:"Munka",start_time:"08:00",end_time:"08:00"}),0);
});
test("company date helpers produce local keys and reject impossible dates",()=>{
 const date=new Date(2026,1,3);
 assert.equal(context.myshiftCompanyDateKey(date),"2026-02-03");
 assert.equal(context.myshiftCompanyIsValidDateKey("2024-02-29"),true);
 assert.equal(context.myshiftCompanyIsValidDateKey("2026-02-29"),false);
 assert.equal(context.myshiftCompanyIsValidDateKey("2026-13-01"),false);
 assert.equal(context.myshiftCompanyIsValidDateKey("2026-2-01"),false);
});
