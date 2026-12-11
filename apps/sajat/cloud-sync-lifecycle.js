/* MYSHIFT SAJÁT cloud-sync lifecycle adapter.
 * Tracks wrapped sync operations and registered timers without starting migration or touching storage.
 * The SAJÁT PWA currently routes upload, pull, poll, apply, retry waits, save debounce and polling through this adapter.
 * Quiesce and data migration remain explicitly disabled until every legacy path is covered.
 */
(function(global){
"use strict";
function createPersonalCloudSyncLifecycle(options){
 const config=options&&typeof options==="object"?options:{};
 const factory=global.MYSHIFT_PERSONAL_MIGRATION_LIFECYCLE;
 if(!factory||typeof factory.createPersonalMigrationLifecycle!=="function")throw new Error("personal-migration-lifecycle-unavailable");
 const lifecycle=factory.createPersonalMigrationLifecycle({initialState:"legacy-active",sessionUserId:config.sessionUserId});
 const timers=new Map();let timerSequence=0;
 function snapshot(){const state=lifecycle.snapshot();return Object.freeze({...state,pendingTimers:timers.size,migrationAllowed:state.migrationAllowed&&timers.size===0,quiesceComplete:(state.state==="quiesced"||state.state==="copying"||state.state==="verification-required")&&state.activeOperations===0&&timers.size===0});}
 function migrationProtectionSnapshot(){const state=snapshot();return Object.freeze({...state,status:state.state,ownerUserId:state.sessionUserId,generation:String(state.generation)});}
 function run(kind,userId,operation){
  if(typeof operation!=="function")return Promise.reject(new TypeError("operation-must-be-function"));
  const started=lifecycle.startOperation(kind,userId);
  if(!started.ok)return Promise.resolve(Object.freeze({ok:false,code:started.code,snapshot:snapshot()}));
  const token=started.token,isCurrent=()=>{const current=lifecycle.snapshot();return current.generation===token.generation&&current.sessionUserId===token.userId&&(current.state==="legacy-active"||current.state==="new-namespace-active");};
  return Promise.resolve().then(()=>{if(!isCurrent())throw new Error("stale-operation-before-start");return operation(Object.freeze({token,isCurrent}));}).then(
   value=>isCurrent()
    ?Object.freeze({ok:true,code:"operation-completed",value,snapshot:snapshot()})
    :Object.freeze({ok:false,code:"stale-operation-result-discarded",snapshot:snapshot()}),
   error=>isCurrent()
    ?Object.freeze({ok:false,code:"operation-failed",error,snapshot:snapshot()})
    :Object.freeze({ok:false,code:"stale-operation-error-discarded",snapshot:snapshot()})
  ).finally(()=>{if(lifecycle.snapshot().state==="quiescing")lifecycle.finishQuiesceOperation(token);else lifecycle.finishOperation(token);});
 }
 function runSync(kind,userId,operation){
  if(typeof operation!=="function")return Object.freeze({ok:false,code:"operation-must-be-function"});
  const started=lifecycle.startOperation(kind,userId);
  if(!started.ok)return Object.freeze({ok:false,code:started.code,snapshot:snapshot()});
  const token=started.token,isCurrent=()=>{const current=lifecycle.snapshot();return current.generation===token.generation&&current.sessionUserId===token.userId&&(current.state==="legacy-active"||current.state==="new-namespace-active");};
  try{
   if(!isCurrent())return Object.freeze({ok:false,code:"stale-operation-before-start",snapshot:snapshot()});
   const value=operation(Object.freeze({token,isCurrent}));
   if(value&&typeof value.then==="function")return Object.freeze({ok:false,code:"async-operation-passed-to-runSync",snapshot:snapshot()});
   return isCurrent()?Object.freeze({ok:true,code:"operation-completed",value,snapshot:snapshot()}):Object.freeze({ok:false,code:"stale-operation-result-discarded",snapshot:snapshot()});
  }catch(error){return isCurrent()?Object.freeze({ok:false,code:"operation-failed",error,snapshot:snapshot()}):Object.freeze({ok:false,code:"stale-operation-error-discarded",snapshot:snapshot()});}
  finally{lifecycle.finishOperation(token);}
 }
 function registerTimer(handle,cancel){
  if(handle===null||handle===undefined||typeof cancel!=="function")return Object.freeze({ok:false,code:"invalid-timer-registration"});
  if(!lifecycle.snapshot().syncAllowed)return Object.freeze({ok:false,code:"timer-registration-blocked-by-lifecycle"});
  const id=++timerSequence;timers.set(id,{handle,cancel});let active=true;
  return Object.freeze({ok:true,id,release(){if(!active)return false;active=false;return timers.delete(id);},cancel(){if(!active)return false;active=false;const entry=timers.get(id);if(!entry)return false;timers.delete(id);try{entry.cancel(entry.handle);}catch(_){}return true;}});
 }
 function createDelay(milliseconds){
  const duration=Number(milliseconds);
  if(!Number.isFinite(duration)||duration<0)throw new TypeError("invalid-delay");
  let settled=false,registration=null,resolvePromise;
  const promise=new Promise(resolve=>{resolvePromise=resolve;});
  const finish=elapsed=>{if(settled)return false;settled=true;if(registration?.ok)registration.release();resolvePromise(elapsed);return true;};
  const handle=setTimeout(()=>finish(true),duration);
  registration=registerTimer(handle,()=>{clearTimeout(handle);finish(false);});
  if(!registration.ok){clearTimeout(handle);finish(false);}
  return Object.freeze({promise,cancel:()=>registration&&registration.ok?registration.cancel():false});
 }
 function delay(milliseconds){return createDelay(milliseconds).promise;}
 function waitForIdle(timeoutMilliseconds=5000){const timeout=Number(timeoutMilliseconds);if(!Number.isFinite(timeout)||timeout<0)return Promise.resolve(false);return new Promise(resolve=>{const started=Date.now();const check=()=>{const state=snapshot();if(state.activeOperations===0&&state.pendingTimers===0){resolve(true);return;}if(Date.now()-started>=timeout){resolve(false);return;}setTimeout(check,10);};check();});}
 function waitForQuiescence(timeoutMilliseconds=5000){const timeout=Number(timeoutMilliseconds);if(!Number.isFinite(timeout)||timeout<0)return Promise.resolve(false);return new Promise(resolve=>{const started=Date.now();const check=()=>{if(snapshot().quiesceComplete){resolve(true);return;}if(Date.now()-started>=timeout){resolve(false);return;}setTimeout(check,10);};check();});}
 function wait(kind,userId,milliseconds){return run(kind,userId,async context=>{const elapsed=await delay(milliseconds);return elapsed===true&&context.isCurrent();});}
 function cancelAllTimers(){const entries=Array.from(timers.entries());timers.clear();for(const [,entry] of entries){try{entry.cancel(entry.handle);}catch(_){}}return entries.length;}
 function requestQuiesce(){cancelAllTimers();const result=lifecycle.requestQuiesce();return Object.freeze({...result,snapshot:snapshot()});}
 return Object.freeze({snapshot,migrationProtectionSnapshot,run,runSync,registerTimer,createDelay,delay,wait,waitForIdle,waitForQuiescence,cancelAllTimers,requestQuiesce,bindSession:lifecycle.bindSession,abortQuiesce:lifecycle.abortQuiesce,enterReview:lifecycle.enterReview,beginCopy:lifecycle.beginCopy,requireVerification:lifecycle.requireVerification,activateNewNamespace:lifecycle.activateNewNamespace,requireRecovery:lifecycle.requireRecovery});
}
global.MYSHIFT_PERSONAL_CLOUD_SYNC_LIFECYCLE=Object.freeze({createPersonalCloudSyncLifecycle});
})(typeof window!=="undefined"?window:globalThis);
