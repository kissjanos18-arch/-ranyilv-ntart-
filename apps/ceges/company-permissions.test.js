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

test("invitation state preserves accepted, revoked, pending and expired precedence",()=>{
  const now=Date.parse("2026-12-09T12:00:00Z");
  assert.equal(context.myshiftCompanyGetInvitationState({accepted_at:"2026-12-01",revoked_at:"2026-12-02",expires_at:"2026-12-20"},now),"accepted");
  assert.equal(context.myshiftCompanyGetInvitationState({revoked_at:"2026-12-02",expires_at:"2026-12-20"},now),"revoked");
  assert.equal(context.myshiftCompanyGetInvitationState({expires_at:"2026-12-20T12:00:00Z"},now),"pending");
  assert.equal(context.myshiftCompanyGetInvitationState({expires_at:"2026-12-09T12:00:00Z"},now),"expired");
  assert.equal(context.myshiftCompanyGetInvitationState({expires_at:"invalid"},now),"expired");
});
test("member management protects self and privileged members except for platform admins",()=>{
 const admin={role:"admin",status:"active"}, worker={role:"worker",status:"active"};
 assert.equal(context.myshiftCompanyCanManageMember(admin,{user_id:"other",role:"worker"},{userId:"me"}),true);
 assert.equal(context.myshiftCompanyCanManageMember(admin,{user_id:"me",role:"admin"},{userId:"me"}),false);
 assert.equal(context.myshiftCompanyCanManageMember(admin,{user_id:"other",role:"company_owner"},{userId:"me"}),false);
 assert.equal(context.myshiftCompanyCanManageMember(admin,{user_id:"other",role:"company_owner"},{userId:"me",isPlatformAdmin:true}),true);
 assert.equal(context.myshiftCompanyCanManageMember(worker,{user_id:"other",role:"worker"},{userId:"me"}),false);
 assert.equal(context.myshiftCompanyCanManageMember({...admin,status:"suspended"},{user_id:"other",role:"worker"},{userId:"me"}),false);
});
