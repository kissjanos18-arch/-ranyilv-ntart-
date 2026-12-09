/* MYSHIFT CÉGES – pure, client-side capability policy.
 * UI gating only: Supabase RLS, RPC and Edge Function checks remain authoritative.
 */
(function(root){
  "use strict";
  const membershipPolicy=root.MYSHIFT_COMPANY_MEMBERSHIP_POLICY;
  if(!membershipPolicy)throw new Error("A közös céges tagsági jogosultságmodul nem töltődött be.");
  function resolveCompanyCapabilities(membership, context){
    const c=context&&typeof context==="object"?context:{};
    const projectManager=membershipPolicy.isActiveMembership(membership)&&c.projectManagerAccess===true;
    const manageWorkGroups=membershipPolicy.canManageWorkGroups(membership);
    return Object.freeze({
      manageWorkGroups,
      viewWorkGroups:!!(c.isPlatformAdmin===true||manageWorkGroups),
      manageVehicles:manageWorkGroups,
      manageShiftSchedule:membershipPolicy.canManageShiftSchedule(membership),
      viewInspectionDashboard:manageWorkGroups,
      viewAudit:c.auditAccess===true,
      viewWorkEntries:membershipPolicy.canViewWorkEntries(membership,projectManager),
      reviewWork:membershipPolicy.canReviewWork(membership,projectManager),
      manageApproval:membershipPolicy.canManageApproval(membership),
      manageMembers:membershipPolicy.canManageMembers(membership),
      managePayroll:membershipPolicy.canManagePayroll(membership),
      viewPayroll:membershipPolicy.canViewPayroll(membership)
    });
  }

  function getInvitationState(invitation, now){
    return root.MYSHIFT_COMPANY_INVITATION_UTILS.getInvitationStatus(invitation,now);
  }
  function canManageMember(callerMembership,targetMember,context){
    const c=context&&typeof context==="object"?context:{};
    const target=targetMember&&typeof targetMember==="object"?targetMember:{};
    const protectedMember=root.MYSHIFT_COMPANY_INVITATION_UTILS.isProtectedMember(target);
    const self=!!c.userId&&target.user_id===c.userId;
    return !!(resolveCompanyCapabilities(callerMembership,{}).manageMembers&&!self&&(c.isPlatformAdmin===true||!protectedMember));
  }
  root.myshiftCompanyResolveCapabilities=resolveCompanyCapabilities;
  root.myshiftCompanyGetInvitationState=getInvitationState;
  root.myshiftCompanyCanManageMember=canManageMember;

  function canApproveWorkEntry(membership,entry,context){
    const m=membership&&typeof membership==="object"?membership:{},e=entry&&typeof entry==="object"?entry:{},c=context&&typeof context==="object"?context:{};
    const owner=m.role==="company_owner"||m.permissions?.company_owner===true,manager=["admin","company_admin"].includes(m.role),groupLeader=m.role==="group_leader"&&c.groupMember===true;
    return m.status==="active"&&m.role!=="office_admin"&&e.user_id!==c.userId&&e.approval_status==="pending"&&(owner||manager||groupLeader||(!!e.project_id&&typeof c.managerProjectIds?.has==="function"&&c.managerProjectIds.has(e.project_id)));
  }
  function canReadEditRequests(membership,context){
    const m=membership&&typeof membership==="object"?membership:{},c=context&&typeof context==="object"?context:{};
    return m.status==="active"&&(m.role==="office_admin"||m.role==="company_owner"||m.permissions?.company_owner===true||["admin","company_admin","group_leader"].includes(m.role)||(Number(c.managerProjectCount)||0)>0);
  }
  function canReviewEditRequest(membership,requestContext){
    const m=membership&&typeof membership==="object"?membership:{},c=requestContext&&typeof requestContext==="object"?requestContext:{};
    if(m.status!=="active"||m.role==="office_admin")return false;
    const owner=m.role==="company_owner"||m.permissions?.company_owner===true,admin=["admin","company_admin"].includes(m.role),group=m.role==="group_leader"&&c.groupMember===true,project=!!c.projectId&&typeof c.managerProjectIds?.has==="function"&&c.managerProjectIds.has(c.projectId);
    return owner||admin||group||project;
  }
  function canManageProjectAssignments(membership,context){
    const m=membership&&typeof membership==="object"?membership:{},c=context&&typeof context==="object"?context:{},admin=m.status==="active"&&(["admin","company_admin","company_owner"].includes(m.role)||m.permissions?.company_owner===true);
    return !!(admin||(m.status==="active"&&c.projectManagerAccess===true));
  }
  function canAssignProjectRole(membership,context){
    const m=membership&&typeof membership==="object"?membership:{},c=context&&typeof context==="object"?context:{},admin=m.status==="active"&&(["admin","company_admin","company_owner"].includes(m.role)||m.permissions?.company_owner===true);
    return !!(admin||(m.status==="active"&&c.projectManagerAccess===true&&c.requestedRole==="worker"));
  }
  function canRemoveProjectAssignment(membership,targetRole,context){
    const m=membership&&typeof membership==="object"?membership:{},c=context&&typeof context==="object"?context:{},admin=m.status==="active"&&(["admin","company_admin","company_owner"].includes(m.role)||m.permissions?.company_owner===true);
    return !!(admin||(m.status==="active"&&c.projectManagerAccess===true&&targetRole==="worker"));
  }
  root.myshiftCompanyCanApproveWorkEntry=canApproveWorkEntry;
  root.myshiftCompanyCanReadEditRequests=canReadEditRequests;
  root.myshiftCompanyCanReviewEditRequest=canReviewEditRequest;
  root.myshiftCompanyCanManageProjectAssignments=canManageProjectAssignments;
  root.myshiftCompanyCanAssignProjectRole=canAssignProjectRole;
  root.myshiftCompanyCanRemoveProjectAssignment=canRemoveProjectAssignment;

  function canAccessProjectFiles(membership,projectId,assignments,context){
    const m=membership&&typeof membership==="object"?membership:{},c=context&&typeof context==="object"?context:{},rows=Array.isArray(assignments)?assignments:[];
    if(m.status!=="active"||!projectId||!c.userId)return false;
    const admin=["admin","company_admin","company_owner"].includes(m.role)||m.permissions?.company_owner===true;
    return !!(admin||rows.some(a=>a&&a.project_id===projectId&&a.user_id===c.userId));
  }
  function canManageProjectFiles(membership,projectId,assignments,context){
    const m=membership&&typeof membership==="object"?membership:{},c=context&&typeof context==="object"?context:{},rows=Array.isArray(assignments)?assignments:[];
    if(m.status!=="active"||!projectId||!c.userId)return false;
    const admin=["admin","company_admin","company_owner"].includes(m.role)||m.permissions?.company_owner===true;
    return !!(admin||rows.some(a=>a&&a.project_id===projectId&&a.user_id===c.userId&&a.project_role==="manager"));
  }
  root.myshiftCompanyCanAccessProjectFiles=canAccessProjectFiles;
  root.myshiftCompanyCanManageProjectFiles=canManageProjectFiles;

})(typeof window!=="undefined"?window:globalThis);
