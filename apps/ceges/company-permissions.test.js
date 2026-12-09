const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const context={};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,"company-permissions.js"),"utf8"),context);
const resolve=context.myshiftCompanyResolveCapabilities;
test("missing and inactive memberships grant no company capabilities",()=>{
  for(const membership of [null,undefined,{role:"company_owner",status:"suspended"},{role:"admin",status:"pending"}]){
    const result=resolve(membership,{isPlatformAdmin:false,auditAccess:false,projectManagerAccess:true});
    for(const key of Object.keys(result))assert.equal(result[key],false,key);
  }
});
test("worker can view work entries but cannot manage company resources",()=>{
  const result=resolve({role:"worker",status:"active"},{});
  assert.equal(result.viewWorkEntries,true);
  for(const key of ["manageWorkGroups","manageVehicles","manageShiftSchedule","viewInspectionDashboard","reviewWork","manageApproval","manageMembers","managePayroll","viewPayroll"])assert.equal(result[key],false,key);
});
test("group leader can review work and manage schedules, not payroll or members",()=>{
  const result=resolve({role:"group_leader",status:"active"},{});
  assert.equal(result.reviewWork,true);assert.equal(result.manageShiftSchedule,true);
  assert.equal(result.manageMembers,false);assert.equal(result.viewPayroll,false);
});
test("office admin can view payroll and work entries but cannot review work",()=>{
  const result=resolve({role:"office_admin",status:"active"},{});
  assert.equal(result.viewPayroll,true);assert.equal(result.viewWorkEntries,true);assert.equal(result.reviewWork,false);
});
test("company owner can manage company resources and payroll",()=>{
  const result=resolve({role:"company_owner",status:"active"},{});
  for(const key of ["manageWorkGroups","manageVehicles","manageShiftSchedule","viewInspectionDashboard","reviewWork","manageApproval","manageMembers","managePayroll","viewPayroll"])assert.equal(result[key],true,key);
});
test("platform admin and audit visibility do not grant company mutation rights",()=>{
  const result=resolve({role:"worker",status:"active"},{isPlatformAdmin:true,auditAccess:true});
  assert.equal(result.viewWorkGroups,true);assert.equal(result.viewAudit,true);
  assert.equal(result.manageMembers,false);assert.equal(result.manageApproval,false);
});
test("project manager scope only adds work visibility and review",()=>{
  const result=resolve({role:"worker",status:"active"},{projectManagerAccess:true});
  assert.equal(result.viewWorkEntries,true);assert.equal(result.reviewWork,true);
  assert.equal(result.manageMembers,false);assert.equal(result.managePayroll,false);
});
