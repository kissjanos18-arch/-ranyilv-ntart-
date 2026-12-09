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
    getPlatformUserAccountAction
  });
})(typeof window!=="undefined"?window:globalThis);
