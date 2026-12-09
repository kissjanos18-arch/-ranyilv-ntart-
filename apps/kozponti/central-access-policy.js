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
  function getPlatformUserMembershipRoles(memberships){
    const roles=new Set();
    (Array.isArray(memberships)?memberships:[]).forEach(membership=>{
      const role=String(membership?.role||"").trim();
      if(role)roles.add(role);
    });
    return [...roles].sort((a,b)=>a.localeCompare(b,"hu"));
  }
  function getDashboardStatDefinitions(){
    return [
      {id:"central-stat-users",key:"registered_users"},
      {id:"central-stat-orgs",key:"registered_organizations"},
      {id:"central-stat-members",key:"active_memberships"},
      {id:"central-stat-invites",key:"pending_invitations"},
      {id:"central-stat-admins",key:"platform_admins"},
      {id:"central-stat-audit",key:"platform_audit_entries"}
    ];
  }
  function getPlatformUserRoleOptions(users){
    const roles=new Set();
    (Array.isArray(users)?users:[]).forEach(user=>{
      (Array.isArray(user?.memberships)?user.memberships:[]).forEach(membership=>{
        const role=String(membership?.role||"").trim();
        if(role)roles.add(role);
      });
    });
    return [...roles].sort((a,b)=>a.localeCompare(b,"hu"));
  }
  function normalizePlatformInvitationOverview(users){
    const rank={pending:0,accepted:1,expired:2,revoked:3};
    return (Array.isArray(users)?users:[]).flatMap(user=>
      (Array.isArray(user?.invitations)?user.invitations:[]).filter(inv=>inv&&typeof inv==="object"&&!Array.isArray(inv)).map(inv=>({
        ...inv,
        status:String(inv.status||"").toLowerCase(),
        invitedUser:String(user.name||user.email||user.public_id||"Ismeretlen felhasználó")
      }))
    ).sort((a,b)=>(rank[a.status]??4)-(rank[b.status]??4));
  }
  function getInvitationStatusKey(value){
    const key=String(value||"").toLowerCase();
    return ["pending","accepted","expired","revoked"].includes(key)?key:"unknown";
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
    getPlatformUserRoleOptions,
    getPlatformUserMembershipRoles,
    getDashboardStatDefinitions,
    normalizePlatformInvitationOverview,
    getInvitationStatusKey,
    normalizePlatformUserOverview,
    getAccountStatusMeta,
    normalizeDashboardStats,
    getOrganizationOverviewMeta,
    getInvitationStatusMeta,
    normalizeOrganizationOverview
  });
})(typeof window!=="undefined"?window:globalThis);
