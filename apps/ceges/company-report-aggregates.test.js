"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const context={};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,"company-report-aggregates.js"),"utf8"),context);
const summarize=context.myshiftCompanySummarizeWorkEntries;
const kind=value=>({work:"work",vacation:"vacation",sick_leave:"sick_leave",other:"other"})[value]||value;
const minutes=e=>Number(e.minutes)||0;
const test=require("node:test");
test("annual aggregates separate work, vacation, sick leave and other entries",()=>{
 const rows=[
  {user_id:"a",category:"work",work_date:"2026-01-03",minutes:480,break_minutes:30,approval_status:"approved",project_id:"p1"},
  {user_id:"a",category:"work",work_date:"2026-02-03",minutes:240,break_minutes:15,approval_status:"pending",project_id:"p2"},
  {user_id:"b",category:"vacation",work_date:"2026-02-04",minutes:480,approval_status:"approved"},
  {user_id:"b",category:"sick_leave",work_date:"2026-03-04",minutes:240,approval_status:"rejected"},
  {user_id:"b",category:"other",work_date:"2026-04-04",minutes:60}
 ];
 const result=summarize(rows,kind,minutes);
 assert.equal(result.entryCount,5);assert.equal(result.uniqueMembers,2);
 assert.equal(result.workMinutes,720);assert.equal(result.vacationMinutes,480);
 assert.equal(result.sickMinutes,240);assert.equal(result.otherMinutes,60);
 assert.equal(result.breakMinutes,45);assert.equal(result.approved,2);
 assert.equal(result.pending,1);assert.equal(result.rejected,1);
 assert.deepEqual(Array.from(result.byMonth),[480,720,240,60,0,0,0,0,0,0,0,0]);
});
test("project and employee breakdowns only include work entries",()=>{
 const result=summarize([
  {user_id:"a",category:"work",work_date:"2026-01-01",minutes:120,project_id:"p1"},
  {user_id:"a",category:"work",work_date:"2026-01-02",minutes:60,project_id:"p2"},
  {user_id:"b",category:"vacation",work_date:"2026-01-03",minutes:480,project_id:"p1"},
  {user_id:"b",category:"work",work_date:"2026-01-04",minutes:30}
 ],kind,minutes);
 assert.equal(result.byProject.get("p1"),120);
 assert.equal(result.byProject.get("p2"),60);
 assert.equal(result.byProject.get("none"),30);
 assert.equal(result.byMember.get("a").length,2);
 assert.equal(result.byMemberProject.get("a").get("p1"),120);
 assert.equal(result.byMemberProject.get("b").get("none"),30);
 assert.equal(result.byProject.get("p1")+result.byProject.get("p2")+result.byProject.get("none"),result.workMinutes);
});
test("daily aggregate includes all entry categories and pending approvals",()=>{
 const result=summarize([
  {user_id:"a",category:"work",minutes:480,break_minutes:30,approval_status:"pending"},
  {user_id:"b",category:"vacation",minutes:240,approval_status:"approved"}
 ],kind,minutes);
 assert.deepEqual({...result.daily},{entryCount:2,uniqueMembers:2,totalMinutes:720,breakMinutes:30,pending:1});
});
test("empty or invalid inputs produce safe zero aggregates",()=>{
 const result=summarize(null,kind,minutes);
 assert.equal(result.entryCount,0);assert.equal(result.workMinutes,0);
 assert.equal(result.uniqueMembers,0);assert.equal(result.pending,0);
 assert.equal(result.byMonth.length,12);assert.equal(result.byProject.size,0);
});
