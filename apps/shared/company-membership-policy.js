/* MYSHIFT shared company-membership primitives.
 * These are UI capability helpers only; RLS/RPC/Edge Function checks remain authoritative.
 * Platform-admin authority is deliberately not represented here.
 */
(function(root){
 "use strict";
 function isActiveMembership(membership){return !!membership&&membership.status==="active";}
 function isCompanyAdmin(membership){return !!membership&&["admin","company_admin"].includes(membership.role);}
 function isCompanyOwner(membership){return !!membership&&(membership.role==="company_owner"||membership.permissions?.company_owner===true);}
 function isGroupLeader(membership){return !!membership&&membership.role==="group_leader";}
 function hasAdminOrOwnerRole(membership){return isCompanyAdmin(membership)||isCompanyOwner(membership);}
 function canManageMembers(membership){return isActiveMembership(membership)&&hasAdminOrOwnerRole(membership);}
 function canManageWorkGroups(membership){return isActiveMembership(membership)&&hasAdminOrOwnerRole(membership);}
 function canManagePayroll(membership){return isActiveMembership(membership)&&isCompanyOwner(membership);}
 function canViewPayroll(membership){return isActiveMembership(membership)&&(isCompanyOwner(membership)||membership.role==="office_admin");}
 function canManageShiftSchedule(membership){return isActiveMembership(membership)&&(hasAdminOrOwnerRole(membership)||isGroupLeader(membership));}
 function canViewWorkEntries(membership,projectManagerAccess){
  return isActiveMembership(membership)&&(["worker","admin","company_admin","office_admin","company_owner","group_leader"].includes(membership.role)||membership.permissions?.company_owner===true||projectManagerAccess===true);
 }
 function canReviewWork(membership,projectManagerAccess){
  return isActiveMembership(membership)&&membership.role!=="office_admin"&&(hasAdminOrOwnerRole(membership)||isGroupLeader(membership)||projectManagerAccess===true);
 }
 function canManageApproval(membership){return isActiveMembership(membership)&&isCompanyOwner(membership);}
 function canViewAudit(membership){return isActiveMembership(membership)&&(isCompanyAdmin(membership)||isCompanyOwner(membership));}
 function canManageCompanyProjects(membership){return isActiveMembership(membership)&&hasAdminOrOwnerRole(membership);}
 function canManageCompanyApproval(membership){return isActiveMembership(membership)&&isCompanyOwner(membership);}
 const api=Object.freeze({isActiveMembership,isCompanyAdmin,isCompanyOwner,isGroupLeader,hasAdminOrOwnerRole,canManageMembers,canManageWorkGroups,canManagePayroll,canViewPayroll,canManageShiftSchedule,canViewWorkEntries,canReviewWork,canManageApproval,canViewAudit,canManageCompanyProjects,canManageCompanyApproval});
 if(root)root.MYSHIFT_COMPANY_MEMBERSHIP_POLICY=api;
 if(typeof module!=="undefined"&&module.exports)module.exports=api;
})(typeof window!=="undefined"?window:globalThis);
