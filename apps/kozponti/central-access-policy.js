/* MYSHIFT KÖZPONTI – platform-admin access policy.
 * Client-side gate only. The myshift_is_platform_admin RPC and server-side
 * authorization of every privileged RPC/Edge Function remain authoritative.
 */
(function(root){
  "use strict";
  function isCurrentAuthRevision(revision,lastRevision,runtimeRevision,runtimeUserId,userId){
    return Number.isSafeInteger(revision)&&revision===lastRevision&&runtimeRevision===revision&&!!userId&&runtimeUserId===userId;
  }
  function isAcceptedPlatformAdminResult(data){return data===true;}
  function getInvitationStatusMeta(value){
    const key=String(value||"").toLowerCase();
    const known={
      pending:{label:"Meghívás függőben",kind:"pending"},
      accepted:{label:"Meghívás elfogadva",kind:"active"},
      expired:{label:"Meghívás lejárt",kind:"danger"},
      revoked:{label:"Meghívás visszavonva",kind:"danger"}
    };
    return known[key]||{label:"Meghívás állapota ismeretlen",kind:"neutral"};
  }
  function normalizeOrganizationOverview(rows){
    if(!Array.isArray(rows))return [];
    const count=value=>{const n=Number(value);return Number.isFinite(n)?Math.max(0,Math.floor(n)):0;};
    return rows.filter(row=>row&&typeof row==="object").map(row=>({
      id:typeof row.id==="string"?row.id:"",
      name:typeof row.name==="string"&&row.name.trim()?row.name.trim():"Névtelen vállalkozás",
      total_memberships:count(row.total_memberships),
      active_memberships:count(row.active_memberships),
      pending_invitations:count(row.pending_invitations)
    }));
  }

  function normalizeDashboardStats(data){
    const source=data&&typeof data==="object"?data:{};
    const keys=["registered_users","registered_organizations","active_memberships","pending_invitations","platform_admins","platform_audit_entries"];
    return Object.fromEntries(keys.map(key=>{
      const value=Number(source[key]);
      return [key,Number.isFinite(value)?Math.max(0,Math.floor(value)):0];
    }));
  }
  function getOrganizationOverviewMeta(organization){
    const row=organization&&typeof organization==="object"?organization:{};
    const count=value=>{const n=Number(value);return Number.isFinite(n)?Math.max(0,Math.floor(n)):0;};
    const totalMemberships=count(row.total_memberships),activeMemberships=count(row.active_memberships),pendingInvitations=count(row.pending_invitations);
    return {totalMemberships,activeMemberships,pendingInvitations,hasActiveMemberships:activeMemberships>0};
  }

  function getAccountStatusMeta(key,fallback){
    const known={
      active:{label:"Aktív fiók",kind:"active",detail:"A fiók használható."},
      invited:{label:"Meghívott",kind:"pending",detail:"A meghívás elfogadása vagy a belépés még függőben lehet."},
      pending_email:{label:"E-mail-megerősítésre vár",kind:"pending",detail:"Az e-mail-cím megerősítése még nem történt meg."},
      suspended:{label:"Felfüggesztett",kind:"danger",detail:"A fiókon jelenleg aktív tiltás van."},
      deleted:{label:"Törölt",kind:"danger",detail:"A fiók töröltként szerepel."},
      anonymous:{label:"Anonim fiók",kind:"neutral",detail:"Anonim hitelesítési fiók."}
    };
    return known[String(key||"").toLowerCase()]||{label:String(fallback||"Ismeretlen állapot"),kind:"neutral",detail:"Az állapot nem állapítható meg."};
  }
  function normalizePlatformUserOverview(data){
    if(!data||typeof data!=="object"||!Array.isArray(data.users))return [];
    return data.users.filter(user=>user&&typeof user==="object"&&!Array.isArray(user)).map(user=>({
      ...user,
      public_id:typeof user.public_id==="string"?user.public_id:"",
      name:typeof user.name==="string"?user.name:"",
      email:typeof user.email==="string"?user.email:"",
      account_status_key:typeof user.account_status_key==="string"?user.account_status_key:"",
      account_status:typeof user.account_status==="string"?user.account_status:"",
      memberships:Array.isArray(user.memberships)?user.memberships.filter(item=>item&&typeof item==="object"&&!Array.isArray(item)).map(item=>({...item})):[],
      invitations:Array.isArray(user.invitations)?user.invitations.filter(item=>item&&typeof item==="object"&&!Array.isArray(item)).map(item=>({...item})):[],
    }));
  }
  function getPlatformUserAccountAction(user){
    if(!user||typeof user!=="object"||user.is_platform_admin===true||user.account_status_key==="deleted")return null;
    return user.account_status_key==="suspended"?"restore":"suspend";
  }
  function isFreshSessionRevision(revision,lastRevision,runtimeRevision){
    return Number.isSafeInteger(revision)&&revision>=lastRevision&&revision===runtimeRevision;
  }
  root.MYSHIFT_CENTRAL_ACCESS=Object.freeze({
    isCurrentAuthRevision,
    isAcceptedPlatformAdminResult,
    isFreshSessionRevision,
    getPlatformUserAccountAction,
    normalizePlatformUserOverview,
    getAccountStatusMeta,
    normalizeDashboardStats,
    getOrganizationOverviewMeta,
    getInvitationStatusMeta,
    normalizeOrganizationOverview
  });
})(typeof window!=="undefined"?window:globalThis);
