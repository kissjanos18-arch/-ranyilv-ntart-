/* MYSHIFT SAJÁT – bind owner storage to the shared authenticated session.
 * This module never migrates data and never changes the legacy storage paths.
 */
(function(global){
 "use strict";
 const runtime=global.MYSHIFT_RUNTIME;
 const ownerApi=global.MYSHIFT_SAJAT_OWNER_STORAGE;
 const bridgeApi=global.MYSHIFT_SAJAT_OWNER_STORAGE_BRIDGE;
 if(!runtime||typeof runtime.subscribe!=="function"||!ownerApi||typeof ownerApi.createOwnerStorage!=="function"||!bridgeApi||typeof bridgeApi.captureLegacySnapshot!=="function"){
  throw new Error("A SAJÁT owner-storage session dependency is missing.");
 }
 let active=null;
 let revision=-1;
 const listeners=new Set();
 function publish(snapshot){
  const nextRevision=Number(snapshot?.revision);
  const userId=snapshot?.ready===true&&typeof snapshot?.user?.id==="string"&&snapshot.user.id.trim()?snapshot.user.id:null;
  if(!Number.isSafeInteger(nextRevision)||nextRevision<revision)return;
  revision=nextRevision;
  active=null;
  if(userId){
   try{active=Object.freeze({ownerId:userId,revision:nextRevision,storage:ownerApi.createOwnerStorage({storage:global.localStorage,ownerId:userId})});}
   catch(error){console.error("MYSHIFT owner storage is unavailable:",error);}
  }
  const state=Object.freeze({ready:snapshot?.ready===true,ownerId:active?.ownerId||null,revision,storage:active?.storage||null});
  for(const listener of listeners){try{listener(state);}catch(error){console.error("MYSHIFT owner storage listener:",error);}}
 }
 const unsubscribe=runtime.subscribe(publish);
 function getState(){return Object.freeze({ready:runtime.ready===true,ownerId:active?.ownerId||null,revision,storage:active?.storage||null});}
 function subscribe(listener){
  if(typeof listener!=="function")throw new TypeError("A feliratkozó paraméternek függvénynek kell lennie.");
  listeners.add(listener);
  listener(getState());
  return ()=>listeners.delete(listener);
 }
 function captureLegacySnapshot(){
  const state=getState();
  if(!state.ready||!state.ownerId||!state.storage)return {ok:false,code:"owner-session-not-ready",readOnly:true,executed:false,deletedLegacyData:false};
  try{return bridgeApi.captureLegacySnapshot({legacyStorage:global.localStorage,ownerStorage:state.storage,ownerId:state.ownerId});}
  catch(error){return {ok:false,code:"legacy-storage-unavailable",details:String(error&&error.message||error),readOnly:true,executed:false,deletedLegacyData:false,activated:false};}
 }
 global.MYSHIFT_SAJAT_OWNER_SESSION=Object.freeze({getState,subscribe,captureLegacySnapshot,destroy(){unsubscribe();listeners.clear();active=null;}});
})(window);
