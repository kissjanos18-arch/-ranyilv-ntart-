"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const context={};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,"company-report-utils.js"),"utf8"),context);
const calculate=context.myshiftCompanyCalculatePayroll;
const test=require("node:test");
test("payroll calculation preserves regular, overtime, holiday, leave and sick-pay components",()=>{
  const result=calculate({workHours:180,sickHours:8,vacationHours:16,settings:{hourly_rate:3000,overtime_percent:150,sick_leave_percent:70,holiday_percent:100,pay_basis:"net"},adjustments:{overtime_hours:12,holiday_hours:8,other_allowance:5000}});
  assert.equal(result.regular,168);assert.equal(result.overtime,12);assert.equal(result.holiday,8);
  assert.equal(result.vacationPay,48000);assert.equal(result.total,3000*180+3000*12*.5+3000*8+3000*8*.7+48000+5000);
  assert.equal(result.payBasis,"net");
});
test("CSV mode clamps negative adjustment and rate inputs",()=>{
  const result=calculate({workHours:10,sickHours:0,vacationHours:0,settings:{hourly_rate:-500},adjustments:{overtime_hours:-2,holiday_hours:20,other_allowance:-100},clampAdjustments:true,clampSettings:true});
  assert.equal(result.rate,0);assert.equal(result.overtime,0);assert.equal(result.holiday,10);assert.equal(result.otherAllowance,0);assert.equal(result.total,0);
});
test("work and leave hours cannot be negative",()=>{
  const result=calculate({workHours:-5,sickHours:-3,vacationHours:-2,settings:{hourly_rate:1000},adjustments:{}});
  assert.equal(result.work,0);assert.equal(result.sick,0);assert.equal(result.vacation,0);assert.equal(result.total,0);
});
test("missing settings and adjustments produce a zero-valued estimate with defaults",()=>{
  const result=calculate({workHours:4,sickHours:0,vacationHours:0});
  assert.equal(result.rate,0);assert.equal(result.overtimePercent,150);assert.equal(result.sickPercent,70);assert.equal(result.holidayPercent,100);assert.equal(result.total,0);
});
