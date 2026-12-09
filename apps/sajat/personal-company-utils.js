(function(root){
  "use strict";
  function getInvitationState(invitation,now){
    const row=invitation&&typeof invitation==="object"?invitation:{};
    const current=Number.isFinite(Number(now))?Number(now):Date.now();
    if(row.accepted_at)return {status:"accepted",label:"Elfogadva",pending:false};
    if(row.revoked_at)return {status:"revoked",label:"Visszavonva",pending:false};
    const expires=Date.parse(row.expires_at||"");
    if(Number.isFinite(expires)&&expires>current)return {status:"pending",label:"Függőben",pending:true};
    return {status:"expired",label:"Lejárt",pending:false};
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
