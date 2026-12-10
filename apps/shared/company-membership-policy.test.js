"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const policy=require("./company-membership-policy.js");

test("shared company role identity helpers preserve legacy role semantics",()=>{
 assert.equal(policy.isActiveMembership({status:"active"}),true);
 assert.equal(policy.isActiveMembership({status:"suspended"}),false);
 assert.equal(policy.isCompanyAdmin({role:"admin"}),true);
 assert.equal(policy.isCompanyAdmin({role:"company_admin"}),true);
 assert.equal(policy.isCompanyOwner({role:"company_owner"}),true);
 assert.equal(policy.isCompanyOwner({role:"worker",permissions:{company_owner:true}}),true);
 assert.equal(policy.isGroupLeader({role:"group_leader"}),true);
});

test("shared company capability matrix requires active membership and preserves role boundaries",()=>{
 const cases=[
  ["company_owner",{manageMembers:true,manageWorkGroups:true,managePayroll:true,viewPayroll:true,manageShiftSchedule:true,canReview:true,canApprove:true}],
  ["company_admin",{manageMembers:true,manageWorkGroups:true,managePayroll:false,viewPayroll:false,manageShiftSchedule:true,canReview:true,canApprove:false}],
  ["admin",{manageMembers:true,manageWorkGroups:true,managePayroll:false,viewPayroll:false,manageShiftSchedule:true,canReview:true,canApprove:false}],
  ["office_admin",{manageMembers:false,manageWorkGroups:false,managePayroll:false,viewPayroll:true,manageShiftSchedule:false,canReview:false,canApprove:false}],
  ["group_leader",{manageMembers:false,manageWorkGroups:false,managePayroll:false,viewPayroll:false,manageShiftSchedule:true,canReview:true,canApprove:false}],
  ["worker",{manageMembers:false,manageWorkGroups:false,managePayroll:false,viewPayroll:false,manageShiftSchedule:false,canReview:false,canApprove:false}]
 ];
 for(const [role,expected] of cases){
  const member={role,status:"active"};
  assert.equal(policy.canManageMembers(member),expected.manageMembers,role+".manageMembers");
  assert.equal(policy.canManageWorkGroups(member),expected.manageWorkGroups,role+".manageWorkGroups");
  assert.equal(policy.canManagePayroll(member),expected.managePayroll,role+".managePayroll");
  assert.equal(policy.canViewPayroll(member),expected.viewPayroll,role+".viewPayroll");
  assert.equal(policy.canManageShiftSchedule(member),expected.manageShiftSchedule,role+".manageShiftSchedule");
  assert.equal(policy.canReviewWork(member,false),expected.canReview,role+".canReview");
  assert.equal(policy.canManageApproval(member),expected.canApprove,role+".canApprove");
 }
});

test("project manager context grants only scoped work visibility and review",()=>{
 const worker={role:"worker",status:"active"};
 assert.equal(policy.canViewWorkEntries(worker,false),true);
 assert.equal(policy.canViewWorkEntries(worker,true),true);
 assert.equal(policy.canReviewWork(worker,false),false);
 assert.equal(policy.canReviewWork(worker,true),true);
 for(const capability of [policy.canManageMembers,policy.canManageWorkGroups,policy.canManagePayroll,policy.canManageApproval]){
  assert.equal(capability(worker),false);
 }
});

test("suspended memberships receive no active company capabilities",()=>{
 const suspended={role:"company_owner",status:"suspended"};
 for(const capability of [policy.canManageMembers,policy.canManageWorkGroups,policy.canManagePayroll,policy.canViewPayroll,policy.canManageShiftSchedule,policy.canViewWorkEntries,policy.canReviewWork,policy.canManageApproval]){
  assert.equal(capability(suspended,true),false);
 }
});

test("company audit and approval access require an active membership",()=>{
 assert.equal(policy.canViewAudit({role:"company_admin",status:"active"}),true);
 assert.equal(policy.canViewAudit({role:"company_owner",status:"active"}),true);
 assert.equal(policy.canViewAudit({role:"worker",status:"active"}),false);
 assert.equal(policy.canViewAudit({role:"company_admin",status:"suspended"}),false);
 assert.equal(policy.canViewAudit({role:"company_owner",status:"pending"}),false);
 assert.equal(policy.canManageCompanyProjects({role:"company_admin",status:"suspended"}),false);
 assert.equal(policy.canManageCompanyApproval({role:"company_owner",status:"active"}),true);
 assert.equal(policy.canManageCompanyApproval({role:"company_owner",status:"suspended"}),false);
 assert.equal(policy.canManageCompanyApproval({role:"company_owner",status:"pending"}),false);
 assert.ok(Object.isFrozen(policy));
});

test("platform-admin identity is not treated as a company membership role",()=>{
 const platformAdmin={role:"platform_admin",status:"active",permissions:{platform_admin:true}};
 assert.equal(policy.isCompanyAdmin(platformAdmin),false);
 assert.equal(policy.isCompanyOwner(platformAdmin),false);
 assert.equal(policy.canManageMembers(platformAdmin),false);
 assert.equal(policy.canManageWorkGroups(platformAdmin),false);
 assert.equal(policy.canManagePayroll(platformAdmin),false);
 assert.equal(policy.canManageApproval(platformAdmin),false);
});
