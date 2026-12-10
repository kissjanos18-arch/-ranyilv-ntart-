/* MYSHIFT SAJÁT – read-only, revision-bound cloud storage routing.
 * This module does not read localStorage, migrate data, or alter cloud sync.
 */
(function(global){
 "use strict";
 function blocked(code){return Object.freeze({ok:false,code,storage:null,ownerId:null,revision:null,legacyFallbackAllowed:false,isCurrent:()=>false});}
 function currentFor(ownerId,revision,storage){
  const runtime=global.MYSHIFT_RUNTIME,session=global.MYSHIFT_SAJAT_OWNER_SESSION;
  if(!runtime||!session||runtime.ready!==true||runtime.revision!==revision||runtime.user?.id!==ownerId)return false;
  if(typeof runtime.isCurrentRevision==="function"&&!runtime.isCurrentRevision(revision,revision))return false;
  let state;try{state=session.getState();}catch(_){return false;}
  return !!state&&state.ready===true&&state.revision===revision&&state.ownerId===ownerId&&state.storage===storage;
 }
 function resolve(){
  const runtime=global.MYSHIFT_RUNTIME,session=global.MYSHIFT_SAJAT_OWNER_SESSION;
  if(!runtime||!session||typeof session.getState!=="function")return blocked("routing-dependency-unavailable");
  if(runtime.ready!==true)return blocked("auth-not-ready");
  const revision=runtime.revision,userId=runtime.user&&typeof runtime.user.id==="string"?runtime.user.id:null;
  if(!Number.isSafeInteger(revision))return blocked("auth-revision-invalid");
  if(!userId)return blocked("no-authenticated-owner");
  let state;try{state=session.getState();}catch(_){return blocked("owner-session-unavailable");}
  if(!state||state.ready!==true)return blocked("owner-session-not-ready");
  if(state.revision!==revision)return blocked("auth-revision-mismatch");
  if(state.ownerId!==userId)return blocked("owner-identity-mismatch");
  if(!state.storage||typeof state.storage.getItem!=="function"||typeof state.storage.setItem!=="function"||typeof state.storage.removeItem!=="function")return blocked("owner-storage-unavailable");
  if(!currentFor(userId,revision,state.storage))return blocked("owner-route-stale");
  return Object.freeze({ok:true,code:"owner-bound-route-ready",storage:state.storage,ownerId:userId,revision,legacyFallbackAllowed:false,isCurrent:()=>currentFor(userId,revision,state.storage)});
 }
 global.MYSHIFT_SAJAT_CLOUD_ROUTING=Object.freeze({resolve});
})(window);
