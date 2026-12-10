/* MYSHIFT SAJÁT – explicit, non-destructive legacy capture into an owner namespace.
 * No automatic migration, no legacy deletion, no fallback reads.
 */
(function(global){
 "use strict";
 const STATIC_KEYS=Object.freeze({
  works:"works",drives:"drives",projects:"projects",settings:"settings",
  garageVehicles:"myshift_garage_vehicles_v1",driveActive:"myshift_drive_active_v1",
  unlockedWorkhourMilestones:"mp_unlocked_workhour_milestones",
  cloudBaseline:"myshift_cloud_baseline_v1",legacyWorks:"mp_works",
  legacySettings:"mp_settings",lastReminderDate:"mp_last_reminder_date"
 });
 const LEGACY_OWNER_KEY="myshift_local_owner_v1";
 const ARCHIVE_PREFIX="myshift_local_archive_v1:";
 function blocked(code,details){return {ok:false,code,details:details||null,readOnly:true,executed:false,deletedLegacyData:false,activated:false};}
 function blockedAfterWrite(code,details,rollbackErrors){return {ok:false,code,details:details||null,readOnly:false,executed:true,rolledBack:Array.isArray(rollbackErrors)&&rollbackErrors.length===0,rollbackErrors:rollbackErrors||[],deletedLegacyData:false,activated:false};}
 function stableRead(storage,key){
  const first=storage.getItem(key),second=storage.getItem(key);
  if(first!==second)throw new Error("A forrásadat a leltár közben megváltozott: "+key);
  return first;
 }
 function rollbackNewWrites(owner,writes){
  const failures=[];
  for(const entry of writes.slice().reverse()){
   try{
    const current=owner.getItem(entry.key);
    if(current===entry.value){
     owner.removeItem(entry.key);
     if(owner.getItem(entry.key)!==null)failures.push({key:entry.key,error:"Rollback readback failed"});
    }else if(current!==null){
     failures.push({key:entry.key,error:"Concurrent replacement preserved; rollback did not remove it"});
    }
   }catch(error){failures.push({key:entry.key,error:String(error&&error.message||error)});}
  }
  return failures;
 }
 function captureLegacySnapshot(input){
  if(!input||!input.legacyStorage||!input.ownerStorage||typeof input.ownerId!=="string"||!input.ownerId.trim())return blocked("invalid-capture-input");
  const legacy=input.legacyStorage,owner=input.ownerStorage;
  if(typeof owner.listKeys!=="function"||typeof owner.getItem!=="function"||typeof owner.writeBatch!=="function"||typeof owner.removeItem!=="function")return blocked("owner-storage-api-incomplete");
  let confirmedOwner;
  try{confirmedOwner=stableRead(legacy,LEGACY_OWNER_KEY);}catch(error){return blocked("legacy-owner-read-failed",String(error&&error.message||error));}
  if(confirmedOwner!==input.ownerId)return blocked("legacy-owner-mismatch");
  const sourceEntries=[];
  let writes=[];
  let writesApplied=false;
  try{
   for(const [targetKey,legacyKey] of Object.entries(STATIC_KEYS)){
    const value=stableRead(legacy,legacyKey);
    if(value!==null)sourceEntries.push({key:targetKey,value,legacyKey});
   }
   const archiveKeys=[];
   for(let i=0;i<legacy.length;i++){
    const key=legacy.key(i);
    if(typeof key==="string"&&key.startsWith(ARCHIVE_PREFIX+input.ownerId+":"))archiveKeys.push(key);
   }
   archiveKeys.sort();
   for(const legacyKey of archiveKeys){
    const value=stableRead(legacy,legacyKey);
    if(value!==null){
     const suffix=legacyKey.slice((ARCHIVE_PREFIX+input.ownerId+":").length);
     if(!/^[0-9]+$/.test(suffix))return blocked("legacy-archive-key-invalid",{key:legacyKey});
     sourceEntries.push({key:"archive_"+suffix,value,legacyKey});
    }
   }
   if(stableRead(legacy,LEGACY_OWNER_KEY)!==input.ownerId)return blocked("legacy-owner-changed-during-capture");
   for(const entry of sourceEntries){
    if(stableRead(legacy,entry.legacyKey)!==entry.value)return blocked("legacy-source-changed-during-capture",{key:entry.legacyKey});
   }
   const existingSet=new Set(owner.listKeys());
   for(const entry of sourceEntries){
    const current=owner.getItem(entry.key);
    if(existingSet.has(entry.key)){
     if(current!==entry.value)return blocked("owner-target-conflict",{key:entry.key});
    }else{
     if(current!==null)return blocked("owner-target-inventory-inconsistent",{key:entry.key});
     writes.push({key:entry.key,value:entry.value});
    }
   }
   if(writes.length){
    let result;
    try{result=owner.writeBatch(writes);writesApplied=true;}
    catch(error){
     const rollbackErrors=Array.isArray(error&&error.rollbackErrors)?error.rollbackErrors.slice():[];
     return blockedAfterWrite("owner-write-failed",{error:String(error&&error.message||error)},rollbackErrors);
    }
    if(!result||result.ok!==true){
     const rollbackErrors=rollbackNewWrites(owner,writes);
     writesApplied=false;
     return blockedAfterWrite("owner-write-failed",null,rollbackErrors);
    }
   }
   for(const entry of sourceEntries){
    if(owner.getItem(entry.key)!==entry.value){
     const rollbackErrors=rollbackNewWrites(owner,writes);
     writesApplied=false;
     return blockedAfterWrite("owner-readback-failed",{key:entry.key},rollbackErrors);
    }
   }
   if(stableRead(legacy,LEGACY_OWNER_KEY)!==input.ownerId){
    const rollbackErrors=rollbackNewWrites(owner,writes);
    writesApplied=false;
    return blockedAfterWrite("legacy-owner-changed-after-capture",null,rollbackErrors);
   }
   for(const entry of sourceEntries){
    if(stableRead(legacy,entry.legacyKey)!==entry.value){
     const rollbackErrors=rollbackNewWrites(owner,writes);
     writesApplied=false;
     return blockedAfterWrite("legacy-source-changed-after-capture",{key:entry.legacyKey},rollbackErrors);
    }
   }
   return {ok:true,code:"owner-snapshot-captured-and-verified",ownerId:input.ownerId,entries:sourceEntries.length,written:writes.length,alreadyPresent:sourceEntries.length-writes.length,readOnly:false,executed:true,deletedLegacyData:false,activated:false};
  }catch(error){
   if(writesApplied){
    const rollbackErrors=rollbackNewWrites(owner,writes);
    return blockedAfterWrite("capture-exception",String(error&&error.message||error),rollbackErrors);
   }
   return blocked("capture-exception",String(error&&error.message||error));
  }
 }
 global.MYSHIFT_SAJAT_OWNER_STORAGE_BRIDGE=Object.freeze({captureLegacySnapshot,staticKeys:STATIC_KEYS,legacyOwnerKey:LEGACY_OWNER_KEY,archivePrefix:ARCHIVE_PREFIX});
})(window);
