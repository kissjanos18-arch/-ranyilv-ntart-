/* MYSHIFT personal cloud-sync merge engine.
 * Pure data transformations only: no DOM, storage, network or auth access.
 */
(function(global){
"use strict";
function canonical(value){if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==="object")return Object.keys(value).sort().reduce((out,key)=>(out[key]=canonical(value[key]),out),{});return value;}
function equal(a,b){return JSON.stringify(canonical(a))===JSON.stringify(canonical(b));}
function merge3(base,local,remote){
 const MISSING=Symbol("missing");let conflicts=[];
 const isObject=v=>!!v&&typeof v==="object"&&!Array.isArray(v);
 const merge=(b,l,r,path)=>{
  if(equal(l,b))return r;if(equal(r,b))return l;if(equal(l,r))return l;
  if(isObject(b)&&isObject(l)&&isObject(r)){
   const out={},keys=new Set([...Object.keys(b),...Object.keys(l),...Object.keys(r)]);
   for(const key of keys){const bv=Object.prototype.hasOwnProperty.call(b,key)?b[key]:MISSING,lv=Object.prototype.hasOwnProperty.call(l,key)?l[key]:MISSING,rv=Object.prototype.hasOwnProperty.call(r,key)?r[key]:MISSING;const value=merge(bv,lv,rv,path+"."+key);if(value!==MISSING)out[key]=value;}
   return out;
  }
  if(Array.isArray(b)&&Array.isArray(l)&&Array.isArray(r)){
   if(path==="adatok.drives"){const ambiguous=[b,l,r].some(arr=>{const seen=new Set();for(const item of arr){if(!item||typeof item!=="object"||!item.id)return true;const id=String(item.id);if(seen.has(id))return true;seen.add(id);}return false;});if(ambiguous){conflicts.push(path+".legacy-or-duplicate-id");return l;}}
   const keyOf=(item,index)=>{if(item&&typeof item==="object"){if(item.id)return "id:"+item.id;if(item.departure||item.arrival)return "drive:"+item.date+":"+item.departure+":"+item.arrival+":"+item.vehicleId;if(item.date)return "date:"+item.date;if(item.name)return "name:"+item.name;}return "value:"+JSON.stringify(canonical(item))+"#"+index;};
   const toMap=arr=>{const map=new Map(),counts=new Map();arr.forEach((item,index)=>{const baseKey=keyOf(item,index),occurrence=counts.get(baseKey)||0;counts.set(baseKey,occurrence+1);map.set(baseKey+"#"+occurrence,item);});return map;};
   const bm=toMap(b),lm=toMap(l),rm=toMap(r),keys=new Set([...bm.keys(),...lm.keys(),...rm.keys()]),out=[];
   for(const key of keys){const value=merge(bm.has(key)?bm.get(key):MISSING,lm.has(key)?lm.get(key):MISSING,rm.has(key)?rm.get(key):MISSING,path+"["+key+"]");if(value!==MISSING)out.push(value);}return out;
  }
  if(b===MISSING){if(l===MISSING)return r;if(r===MISSING||equal(l,r))return l;}
  else{if(l===MISSING&&equal(r,b))return MISSING;if(r===MISSING&&equal(l,b))return MISSING;if(l===MISSING&&r===MISSING)return MISSING;}
  conflicts.push(path);return l;
 };
 const value=merge(base,local,remote,"adatok");return {value,conflicts};
}
function arrayContainsAll(localList,remoteList){if(!Array.isArray(localList)||!Array.isArray(remoteList))return false;const remaining=remoteList.map(item=>JSON.stringify(canonical(item)));for(const item of localList){const key=JSON.stringify(canonical(item)),index=remaining.indexOf(key);if(index<0)return false;remaining.splice(index,1);}return true;}
function workMismatch(localList,remoteList){
 if(!Array.isArray(localList)||!Array.isArray(remoteList))return "Munkaidő-bejegyzések: érvénytelen adatszerkezet";
 const missing=localList.map((item,index)=>({item,index})).filter(entry=>!remoteList.some(remoteItem=>equal(entry.item,remoteItem)));
 if(!missing.length)return "";
 const {item,index}=missing[0],date=typeof item?.date==="string"?item.date:"ismeretlen dátum";
 const sameDate=remoteList.map((entry,remoteIndex)=>({entry,remoteIndex})).filter(candidate=>candidate.entry&&candidate.entry.date===item?.date);
 const show=value=>value===undefined?"<hiányzik>":JSON.stringify(value);
 const localValues="helyi ["+index+"]: category="+show(item?.category)+", start="+show(item?.start)+", end="+show(item?.end);
 if(!sameDate.length)return "Munkaidő-bejegyzések: a helyi "+date+" dátumú bejegyzés nem található a felhőben. "+localValues+" (helyi összesen: "+localList.length+", felhő összesen: "+remoteList.length+")";
 const remoteValues=sameDate.slice(0,3).map(candidate=>"felhő ["+candidate.remoteIndex+"]: category="+show(candidate.entry?.category)+", start="+show(candidate.entry?.start)+", end="+show(candidate.entry?.end)).join(" | ");
 const fields=[...new Set(sameDate.flatMap(candidate=>[...Object.keys(item||{}),...Object.keys(candidate.entry||{})]))].filter(key=>sameDate.some(candidate=>!equal(item?.[key],candidate.entry?.[key])));
 return "Munkaidő-bejegyzések: "+date+" dátum eltérő mezői: "+(fields.slice(0,5).join(", ")||"eltérő adatformátum")+". "+localValues+"; "+remoteValues+(sameDate.length>3?" | további azonos dátumú felhőbejegyzések: "+(sameDate.length-3):"")+" (helyi összesen: "+localList.length+", felhő összesen: "+remoteList.length+")";
}
function arrayDiff(localList,remoteList){
 if(!Array.isArray(localList)||!Array.isArray(remoteList))return {localOnly:[],remoteOnly:[]};
 const localKeys=localList.map(item=>JSON.stringify(canonical(item))),remoteKeys=remoteList.map(item=>JSON.stringify(canonical(item))),remainingRemote=remoteKeys.slice(),localOnly=[];
 localKeys.forEach((key,index)=>{const found=remainingRemote.indexOf(key);if(found>=0)remainingRemote.splice(found,1);else localOnly.push(localList[index]);});
 const remainingLocal=localKeys.slice(),remoteOnly=[];remoteKeys.forEach((key,index)=>{const found=remainingLocal.indexOf(key);if(found>=0)remainingLocal.splice(found,1);else remoteOnly.push(remoteList[index]);});
 return {localOnly,remoteOnly};
}
function createSnapshot(data){return {app:"MYSHIFT",version:1,updatedAt:new Date().toISOString(),works:data.works,drives:data.drives,projects:data.projects,settings:data.settings,garageVehicles:data.garageVehicles,personalNotifications:Array.isArray(data.personalNotifications)?data.personalNotifications:[]};}
function hasLocalData(data){return data.works.length>0||data.drives.length>0||data.projects.length>0||data.garageVehicles.length>0||(Array.isArray(data.personalNotifications)&&data.personalNotifications.length>0)||data.storedKeys.length>0;}
function validateSnapshot(data){if(!data||typeof data!=="object"||Array.isArray(data)||data.app!=="MYSHIFT"||!Array.isArray(data.works)||!Array.isArray(data.drives)||!Array.isArray(data.projects)||!data.settings||typeof data.settings!=="object"||Array.isArray(data.settings)||(data.garageVehicles!==undefined&&!Array.isArray(data.garageVehicles))||(data.personalNotifications!==undefined&&!Array.isArray(data.personalNotifications)))return {ok:false,error:"A felhőben tárolt adatok formátuma nem érvényes."};return {ok:true,error:null};}
function normalizeProjects(projects){return projects.map(project=>typeof project==="string"?{name:project,hours:8}:project);}
async function readRemote(client,userId){return client.from("myshift_user_data").select("data,updated_at").eq("user_id",userId).maybeSingle();}
async function readRemoteVersion(client,userId){return client.from("myshift_user_data").select("updated_at").eq("user_id",userId).maybeSingle();}
async function writeRemote(client,userId,snapshot,expectedUpdatedAt,updatedAt){if(expectedUpdatedAt)return client.from("myshift_user_data").update({data:snapshot,updated_at:updatedAt}).eq("user_id",userId).eq("updated_at",expectedUpdatedAt).select("updated_at").maybeSingle();return client.from("myshift_user_data").insert({user_id:userId,data:snapshot,updated_at:updatedAt}).select("updated_at").maybeSingle();}
function retryDelays(){return [2000,5000,10000];}
function isRetryableError(error){const status=Number(error?.status||error?.context?.status||0),message=String(error?.message||"");return [408,425,429].includes(status)||status>=500||(status===0&&/failed to fetch|fetch failed|networkerror|network request failed|load failed|timeout|temporar/i.test(message));}
function startPolling(callback,currentTimer,interval){if(currentTimer)clearInterval(currentTimer);return setInterval(callback,interval||20000);}
function stopPolling(timer){if(timer)clearInterval(timer);return null;}
function cancelPending(state){clearTimeout(state.saveTimer);return {retryGeneration:(Number(state.retryGeneration)||0)+1,saveTimer:null,pollTimer:stopPolling(state.pollTimer)};}
global.MYSHIFT_SYNC_ENGINE=Object.freeze({canonical,equal,merge3,arrayContainsAll,workMismatch,arrayDiff,createSnapshot,hasLocalData,validateSnapshot,normalizeProjects,readRemote,readRemoteVersion,writeRemote,retryDelays,isRetryableError,startPolling,stopPolling,cancelPending});
})(window);
