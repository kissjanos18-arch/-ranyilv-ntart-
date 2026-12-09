(function(root){
  "use strict";
  const invitationPolicy=root.MYSHIFT_COMPANY_INVITATION_UTILS||(typeof module!=="undefined"&&module.exports?require("../shared/company-invitation-utils.js"):null);
  function getInvitationState(invitation,now){
    const status=invitationPolicy.getInvitationStatus(invitation,now);
    const labels={accepted:"Elfogadva",revoked:"Visszavonva",pending:"Függőben",expired:"Lejárt"};
    return {status,label:labels[status],pending:status==="pending"};
  }
  function isActiveMembership(membership){return !!membership&&membership.status==="active";}
  function isProtectedMember(member){return !!member&&(["admin","company_admin","company_owner"].includes(member.role)||member.permissions?.company_owner===true);}
  function canManageMembers(membership){return isActiveMembership(membership)&&(["admin","company_admin","company_owner"].includes(membership.role)||membership.permissions?.company_owner===true);}
  function canManageWorkGroups(membership){return isActiveMembership(membership)&&(membership.role==="company_owner"||membership.permissions?.company_owner===true||["admin","company_admin"].includes(membership.role));}
  function canManageVehicles(membership){return canManageWorkGroups(membership);}
  function canViewInspectionDashboard(membership){return canManageWorkGroups(membership);}
  function canManagePayroll(membership){return isActiveMembership(membership)&&(membership.role==="company_owner"||membership.permissions?.company_owner===true);}
  function canViewPayroll(membership){return isActiveMembership(membership)&&(membership.role==="company_owner"||membership.role==="office_admin"||membership.permissions?.company_owner===true);}
  function canManageShiftSchedule(membership){return isActiveMembership(membership)&&(["admin","company_admin","company_owner","group_leader"].includes(membership.role)||membership.permissions?.company_owner===true);}
  function canViewWorkEntries(membership,projectManagerAccess){return isActiveMembership(membership)&&(["worker","admin","company_admin","office_admin","company_owner","group_leader"].includes(membership.role)||membership.permissions?.company_owner===true||projectManagerAccess===true);}
  function canReviewWork(membership,projectManagerAccess){return isActiveMembership(membership)&&membership.role!=="office_admin"&&(["admin","company_admin","company_owner"].includes(membership.role)||membership.permissions?.company_owner===true||membership.role==="group_leader"||projectManagerAccess===true);}
  function canManageApproval(membership){return isActiveMembership(membership)&&(membership.role==="company_owner"||membership.permissions?.company_owner===true);}
  function isCompanyAdmin(membership){return !!membership&&["admin","company_admin"].includes(membership.role);}
  function isCompanyOwner(membership){return !!membership&&(membership.role==="company_owner"||membership.permissions?.company_owner===true);}
  function isGroupLeader(membership){return !!membership&&membership.role==="group_leader";}
  function canViewAudit(membership){return isCompanyAdmin(membership)||isCompanyOwner(membership);}
  function canManageCompanyProjects(membership){return isActiveMembership(membership)&&(isCompanyAdmin(membership)||isCompanyOwner(membership));}
  function canManageCompanyApproval(membership){return isCompanyOwner(membership);}
  const api=Object.freeze({getInvitationState,isActiveMembership,isProtectedMember,canManageMembers,canManageWorkGroups,canManageVehicles,canViewInspectionDashboard,canManagePayroll,canViewPayroll,canManageShiftSchedule,canViewWorkEntries,canReviewWork,canManageApproval,isCompanyAdmin,isCompanyOwner,isGroupLeader,canViewAudit,canManageCompanyProjects,canManageCompanyApproval});
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.MYSHIFT_PERSONAL_COMPANY_UTILS=api;
})(typeof window!=="undefined"?window:globalThis);
