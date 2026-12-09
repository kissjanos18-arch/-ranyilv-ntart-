const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const context={};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,"..","shared","company-invitation-utils.js"),"utf8"),context);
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

test("work approval requires active authorized membership, pending entry and another user",()=>{
 const m=(role,status="active")=>({role,status}),e={user_id:"worker",approval_status:"pending",project_id:"p"},ids=new Set(["p"]);
 assert.equal(context.myshiftCompanyCanApproveWorkEntry(m("admin"),e,{userId:"manager",managerProjectIds:ids}),true);
 assert.equal(context.myshiftCompanyCanApproveWorkEntry(m("group_leader"),e,{userId:"manager",groupMember:true,managerProjectIds:new Set()}),true);
 assert.equal(context.myshiftCompanyCanApproveWorkEntry(m("group_leader"),e,{userId:"manager",groupMember:false,managerProjectIds:new Set()}),false);
 assert.equal(context.myshiftCompanyCanApproveWorkEntry(m("worker"),e,{userId:"manager",managerProjectIds:ids}),true);
 assert.equal(context.myshiftCompanyCanApproveWorkEntry(m("office_admin"),e,{userId:"manager",managerProjectIds:ids}),false);
 assert.equal(context.myshiftCompanyCanApproveWorkEntry(m("admin"),e,{userId:"worker",managerProjectIds:ids}),false);
 assert.equal(context.myshiftCompanyCanApproveWorkEntry(m("admin","suspended"),e,{userId:"manager",managerProjectIds:ids}),false);
 assert.equal(context.myshiftCompanyCanApproveWorkEntry(m("admin"),{...e,approval_status:"approved"},{userId:"manager",managerProjectIds:ids}),false);
});
test("edit request policies preserve office-admin view-only behavior and scoped review",()=>{
 const m=(role,status="active")=>({role,status});
 assert.equal(context.myshiftCompanyCanReadEditRequests(m("office_admin"),{}),true);
 assert.equal(context.myshiftCompanyCanReviewEditRequest(m("office_admin"),{}),false);
 assert.equal(context.myshiftCompanyCanReviewEditRequest(m("admin"),{}),true);
 assert.equal(context.myshiftCompanyCanReviewEditRequest(m("group_leader"),{groupMember:true}),true);
 assert.equal(context.myshiftCompanyCanReviewEditRequest(m("group_leader"),{groupMember:false}),false);
 assert.equal(context.myshiftCompanyCanReviewEditRequest(m("worker"),{projectId:"p",managerProjectIds:new Set(["p"])}),true);
 assert.equal(context.myshiftCompanyCanReadEditRequests(m("worker"),{managerProjectCount:0}),false);
});
test("project managers can assign and remove workers but cannot appoint or remove project managers",()=>{
 const admin={role:"admin",status:"active"},manager={role:"worker",status:"active"};
 assert.equal(context.myshiftCompanyCanManageProjectAssignments(manager,{projectManagerAccess:true}),true);
 assert.equal(context.myshiftCompanyCanAssignProjectRole(manager,{projectManagerAccess:true,requestedRole:"worker"}),true);
 assert.equal(context.myshiftCompanyCanAssignProjectRole(manager,{projectManagerAccess:true,requestedRole:"manager"}),false);
 assert.equal(context.myshiftCompanyCanRemoveProjectAssignment(manager,"worker",{projectManagerAccess:true}),true);
 assert.equal(context.myshiftCompanyCanRemoveProjectAssignment(manager,"manager",{projectManagerAccess:true}),false);
 assert.equal(context.myshiftCompanyCanRemoveProjectAssignment({...manager,status:"suspended"},"worker",{projectManagerAccess:true}),false);
 assert.equal(context.myshiftCompanyCanRemoveProjectAssignment(manager,"worker",{projectManagerAccess:false}),false);
 assert.equal(context.myshiftCompanyCanRemoveProjectAssignment(admin,"manager",{}),true);
 assert.equal(context.myshiftCompanyCanAssignProjectRole(admin,{requestedRole:"manager"}),true);
});


test("JOB FILE access is isolated to the assigned project and active membership",()=>{
 const worker={role:"worker",status:"active"},suspended={role:"worker",status:"suspended"},admin={role:"company_admin",status:"active"};
 const assignments=[{project_id:"project-a",user_id:"user-1",project_role:"worker"},{project_id:"project-b",user_id:"user-2",project_role:"manager"}];
 const ctx={userId:"user-1"};
 assert.equal(context.myshiftCompanyCanAccessProjectFiles(worker,"project-a",assignments,ctx),true);
 assert.equal(context.myshiftCompanyCanAccessProjectFiles(worker,"project-b",assignments,ctx),false);
 assert.equal(context.myshiftCompanyCanAccessProjectFiles(worker,"project-c",assignments,ctx),false);
 assert.equal(context.myshiftCompanyCanAccessProjectFiles(suspended,"project-a",assignments,ctx),false);
 assert.equal(context.myshiftCompanyCanAccessProjectFiles(admin,"project-c",assignments,ctx),true);
});
test("JOB FILE management is limited to the assigned project's manager or active company admin",()=>{
 const worker={role:"worker",status:"active"},manager={role:"worker",status:"active"},admin={role:"admin",status:"active"};
 const assignments=[{project_id:"project-a",user_id:"user-1",project_role:"worker"},{project_id:"project-b",user_id:"user-1",project_role:"manager"}];
 const ctx={userId:"user-1"};
 assert.equal(context.myshiftCompanyCanManageProjectFiles(worker,"project-a",assignments,ctx),false);
 assert.equal(context.myshiftCompanyCanManageProjectFiles(manager,"project-b",assignments,ctx),true);
 assert.equal(context.myshiftCompanyCanManageProjectFiles(manager,"project-a",assignments,ctx),false);
 assert.equal(context.myshiftCompanyCanManageProjectFiles({...manager,status:"suspended"},"project-b",assignments,ctx),false);
 assert.equal(context.myshiftCompanyCanManageProjectFiles(admin,"project-a",assignments,ctx),true);
});
