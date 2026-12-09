"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const utils=require("./personal-company-utils.js");

test("invitation state prioritizes accepted and revoked markers",()=>{
  assert.deepEqual(utils.getInvitationState({accepted_at:"2026-01-01",expires_at:"2099-01-01"},0),{status:"accepted",label:"Elfogadva",pending:false});
  assert.deepEqual(utils.getInvitationState({revoked_at:"2026-01-01",expires_at:"2099-01-01"},0),{status:"revoked",label:"Visszavonva",pending:false});
});
test("invitation state distinguishes pending and expired invitations",()=>{
  assert.deepEqual(utils.getInvitationState({expires_at:"2026-12-10T00:00:00Z"},0),{status:"pending",label:"Függőben",pending:true});
  assert.deepEqual(utils.getInvitationState({expires_at:"2020-01-01T00:00:00Z"},Date.parse("2026-01-01")),{status:"expired",label:"Lejárt",pending:false});
});
test("missing and invalid expiry values fail closed as expired",()=>{
  assert.equal(utils.getInvitationState({},0).pending,false);
  assert.equal(utils.getInvitationState({expires_at:"invalid"},0).status,"expired");
  assert.equal(utils.getInvitationState(null,0).status,"expired");
});
test("expiry boundary is no longer pending at the exact expiration instant",()=>{
  const expiry=Date.parse("2026-12-10T00:00:00Z");
  assert.equal(utils.getInvitationState({expires_at:"2026-12-10T00:00:00Z"},expiry).pending,false);
});

test("company management policies require active memberships",()=>{
 const active={status:"active",role:"company_admin"};
 const suspended={...active,status:"suspended"};
 assert.equal(utils.canManageMembers(active),true);
 assert.equal(utils.canManageMembers(suspended),false);
 assert.equal(utils.canManageWorkGroups(active),true);
 assert.equal(utils.canManageVehicles(suspended),false);
 assert.equal(utils.canViewInspectionDashboard(active),true);
});
test("company role policies preserve owner, office, group leader and worker scopes",()=>{
 const m=role=>({status:"active",role});
 assert.equal(utils.canManagePayroll(m("company_owner")),true);
 assert.equal(utils.canManagePayroll(m("office_admin")),false);
 assert.equal(utils.canViewPayroll(m("office_admin")),true);
 assert.equal(utils.canManageShiftSchedule(m("group_leader")),true);
 assert.equal(utils.canManageShiftSchedule(m("worker")),false);
 assert.equal(utils.canViewWorkEntries(m("worker"),false),true);
 assert.equal(utils.canReviewWork(m("group_leader"),false),true);
 assert.equal(utils.canReviewWork(m("office_admin"),true),false);
 assert.equal(utils.canReviewWork(m("worker"),true),true);
 assert.equal(utils.canManageApproval(m("company_owner")),true);
 assert.equal(utils.canManageApproval(m("admin")),false);
});
test("protected company admin and owner memberships cannot be edited from personal UI",()=>{
 assert.equal(utils.isProtectedMember({role:"admin"}),true);
 assert.equal(utils.isProtectedMember({role:"company_owner"}),true);
 assert.equal(utils.isProtectedMember({role:"worker"}),false);
 assert.equal(utils.isProtectedMember({role:"worker",permissions:{company_owner:true}}),true);
});

test("company role identity and audit visibility preserve distinct admin and owner roles",()=>{
 const m=role=>({status:"active",role});
 assert.equal(utils.isCompanyAdmin(m("admin")),true);
 assert.equal(utils.isCompanyAdmin(m("company_admin")),true);
 assert.equal(utils.isCompanyAdmin(m("company_owner")),false);
 assert.equal(utils.isCompanyOwner(m("company_owner")),true);
 assert.equal(utils.isCompanyOwner({status:"active",role:"worker",permissions:{company_owner:true}}),true);
 assert.equal(utils.isGroupLeader(m("group_leader")),true);
 assert.equal(utils.canViewAudit(m("admin")),true);
 assert.equal(utils.canViewAudit(m("company_owner")),true);
 assert.equal(utils.canViewAudit(m("group_leader")),false);
});
test("company project administration is restricted to active admin or owner memberships",()=>{
 const m=(role,status="active")=>({role,status});
 assert.equal(utils.canManageCompanyProjects(m("admin")),true);
 assert.equal(utils.canManageCompanyProjects(m("company_owner")),true);
 assert.equal(utils.canManageCompanyProjects(m("worker")),false);
 assert.equal(utils.canManageCompanyProjects(m("admin","suspended")),false);
 assert.equal(utils.canManageCompanyApproval(m("company_owner")),true);
 assert.equal(utils.canManageCompanyApproval(m("admin")),false);
});

test("SAJÁT company capabilities are direct aliases of the shared membership policy",()=>{
 const shared=require("../shared/company-membership-policy.js");
 for(const key of ["isActiveMembership","canManageMembers","canManageWorkGroups","canManagePayroll","canViewPayroll","canManageShiftSchedule","canViewWorkEntries","canReviewWork","canManageApproval","isCompanyAdmin","isCompanyOwner","isGroupLeader","canViewAudit","canManageCompanyProjects","canManageCompanyApproval"]){
  assert.equal(utils[key],shared[key],key+" must use the shared implementation");
 }
});
