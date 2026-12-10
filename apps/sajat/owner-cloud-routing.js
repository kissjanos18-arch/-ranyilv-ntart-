/* MYSHIFT SAJÁT – read-only cloud storage routing decision.
 * This module does not read localStorage, migrate data, or alter cloud sync.
 * It only authorizes an owner-bound route when Auth and owner session agree.
 */
(function(global){
 "use strict";
 function blocked(code){return Object.freeze({ok:false,code,storage:null,ownerId:null,revision:null,legacyFallbackAllowed:false});}
 function resolve(){
  const runtime=global.MYSHIFT_RUNTIME;
  const ownerSession=global.MYSHIFT_SAJAT_OWNER_SESSION;
  if(!runtime||!ownerSession||typeof ownerSession.getState!=="function")return blocked("routing-dependency-unavailable");
  if(runtime.ready!==true)return blocked("auth-not-ready");
  const revision=runtime.revision;
  const userId=runtime.user&&typeof runtime.user.id==="string"?runtime.user.id:null;
  if(!Number.isSafeInteger(revision))return blocked("auth-revision-invalid");
  if(!userId)return blocked("no-authenticated-owner");
  let ownerState;
  try{ownerState=ownerSession.getState();}catch(_){return blocked("owner-session-unavailable");}
  if(!ownerState||ownerState.ready!==true)return blocked("owner-session-not-ready");
  if(ownerState.revision!==revision)return blocked("auth-revision-mismatch");
  if(ownerState.ownerId!==userId)return blocked("owner-identity-mismatch");
  if(!ownerState.storage||typeof ownerState.storage.getItem!=="function"||typeof ownerState.storage.setItem!=="function")return blocked("owner-storage-unavailable");
  return Object.freeze({ok:true,code:"owner-bound-route-ready",storage:ownerState.storage,ownerId:userId,revision,legacyFallbackAllowed:false});
 }
 global.MYSHIFT_SAJAT_CLOUD_ROUTING=Object.freeze({resolve});
})(window);
