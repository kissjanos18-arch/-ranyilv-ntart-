(function(root){
  "use strict";
  const invitationPolicy=root.MYSHIFT_COMPANY_INVITATION_UTILS||(typeof module!=="undefined"&&module.exports?require("../shared/company-invitation-utils.js"):null);
  const membershipPolicy=root.MYSHIFT_COMPANY_MEMBERSHIP_POLICY||(typeof module!=="undefined"&&module.exports?require("../shared/company-membership-policy.js"):null);
  if(!membershipPolicy)throw new Error("A közös céges tagsági jogosultságmodul nem töltődött be.");
  function getInvitationState(invitation,now){
    const status=invitationPolicy.getInvitationStatus(invitation,now);
    const labels={accepted:"Elfogadva",revoked:"Visszavonva",pending:"Függőben",expired:"Lejárt"};
    return {status,label:labels[status],pending:status==="pending"};
  }
  const isActiveMembership=membershipPolicy.isActiveMembership;
  function isProtectedMember(member){return invitationPolicy.isProtectedMember(member);}
  const canManageMembers=membershipPolicy.canManageMembers;
  const canManageWorkGroups=membershipPolicy.canManageWorkGroups;
  const canManageVehicles=canManageWorkGroups;
  const canViewInspectionDashboard=canManageWorkGroups;
  const canManagePayroll=membershipPolicy.canManagePayroll;
  const canViewPayroll=membershipPolicy.canViewPayroll;
  const canManageShiftSchedule=membershipPolicy.canManageShiftSchedule;
  const canViewWorkEntries=membershipPolicy.canViewWorkEntries;
  const canReviewWork=membershipPolicy.canReviewWork;
  const canManageApproval=membershipPolicy.canManageApproval;
  const isCompanyAdmin=membershipPolicy.isCompanyAdmin;
  const isCompanyOwner=membershipPolicy.isCompanyOwner;
  const isGroupLeader=membershipPolicy.isGroupLeader;
  const canViewAudit=membershipPolicy.canViewAudit;
  const canManageCompanyProjects=membershipPolicy.canManageCompanyProjects;
  const canManageCompanyApproval=membershipPolicy.canManageCompanyApproval;
  const api=Object.freeze({getInvitationState,isActiveMembership,isProtectedMember,canManageMembers,canManageWorkGroups,canManageVehicles,canViewInspectionDashboard,canManagePayroll,canViewPayroll,canManageShiftSchedule,canViewWorkEntries,canReviewWork,canManageApproval,isCompanyAdmin,isCompanyOwner,isGroupLeader,canViewAudit,canManageCompanyProjects,canManageCompanyApproval});
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.MYSHIFT_PERSONAL_COMPANY_UTILS=api;
})(typeof window!=="undefined"?window:globalThis);
