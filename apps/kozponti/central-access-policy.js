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
    getInvitationStatusMeta,
    normalizeOrganizationOverview
  });
})(typeof window!=="undefined"?window:globalThis);
