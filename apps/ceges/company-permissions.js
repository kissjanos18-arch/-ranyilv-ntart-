/* MYSHIFT CÉGES – pure, client-side capability policy.
 * UI gating only: Supabase RLS, RPC and Edge Function checks remain authoritative.
 */
(function(root){
  "use strict";
  function resolveCompanyCapabilities(membership, context){
    const m=membership&&typeof membership==="object"?membership:null;
    const c=context&&typeof context==="object"?context:{};
    const active=!!m&&m.status==="active";
    const role=active?String(m.role||""):"";
    const owner=active&&(role==="company_owner"||m.permissions?.company_owner===true);
    const admin=active&&["admin","company_admin"].includes(role);
    const projectManager=active&&c.projectManagerAccess===true;
    const manageWorkGroups=!!(owner||admin);
    return Object.freeze({
      manageWorkGroups,
      viewWorkGroups:!!(c.isPlatformAdmin===true||manageWorkGroups),
      manageVehicles:!!(owner||admin),
      manageShiftSchedule:!!(owner||admin||role==="group_leader"),
      viewInspectionDashboard:!!(owner||admin),
      viewAudit:c.auditAccess===true,
      viewWorkEntries:!!(active&&(["worker","admin","company_admin","office_admin","company_owner","group_leader"].includes(role)||m.permissions?.company_owner===true||projectManager)),
      reviewWork:!!(active&&role!=="office_admin"&&(["admin","company_admin","company_owner"].includes(role)||m.permissions?.company_owner===true||role==="group_leader"||projectManager)),
      manageApproval:!!owner,
      manageMembers:!!(active&&(["admin","company_admin","company_owner"].includes(role)||m.permissions?.company_owner===true)),
      managePayroll:!!owner,
      viewPayroll:!!(active&&(owner||role==="office_admin"))
    });
  }
  root.myshiftCompanyResolveCapabilities=resolveCompanyCapabilities;
})(typeof window!=="undefined"?window:globalThis);
