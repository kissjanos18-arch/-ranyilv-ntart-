/* Fail-closed, in-memory lifecycle gate for the personal PWA migration.
 * This module performs no storage, network, timer, or migration operations.
 * It is loaded by the SAJÁT PWA as a policy gate; migration activation remains explicit and disabled until verified.
 */
(function (global) {
  "use strict";
  const STATES = Object.freeze(["uninitialized","legacy-active","migration-review","quiescing","quiesced","copying","verification-required","new-namespace-active","recovery-required"]);
  const OPERATION_KINDS = Object.freeze(["read","write","retry","pull","apply","poll"]);
  function createPersonalMigrationLifecycle(options) {
    const config = options && typeof options === "object" ? options : {};
    let state = config.initialState === "legacy-active" ? "legacy-active" : "uninitialized";
    let sessionUserId = typeof config.sessionUserId === "string" ? config.sessionUserId : "";
    let generation = 0, tokenSequence = 0;
    const active = new Map(), completed = new Set();
    function snapshot() {
      const counts = Object.fromEntries(OPERATION_KINDS.map(kind => [kind,0]));
      for (const operation of active.values()) counts[operation.kind] += 1;
      return Object.freeze({state,generation,sessionUserId,activeOperations:active.size,pendingReads:counts.read,pendingWrites:counts.write,pendingRetries:counts.retry,pendingPulls:counts.pull,pendingApplies:counts.apply,pendingPolls:counts.poll,syncAllowed:state==="legacy-active"||state==="new-namespace-active",migrationAllowed:state==="quiesced"||state==="copying"||state==="verification-required",failClosed:state!=="legacy-active"&&state!=="new-namespace-active"});
    }
    function result(ok,code){return Object.freeze({ok,code,snapshot:snapshot()});}
    function maybeFinishQuiescing(){if(state==="quiescing"&&active.size===0)state="quiesced";}
    function startOperation(kind,userId){
      if(!OPERATION_KINDS.includes(kind))return result(false,"invalid-operation-kind");
      if(state!=="legacy-active"&&state!=="new-namespace-active")return result(false,"sync-blocked-by-lifecycle");
      if(typeof userId!=="string"||!userId||userId!==sessionUserId)return result(false,"session-owner-mismatch");
      const token=Object.freeze({id:++tokenSequence,generation,kind,userId});active.set(token.id,token);
      return Object.freeze({ok:true,code:"operation-started",token,snapshot:snapshot()});
    }
    function finish(token,allowQuiescing){
      if(!token||!Number.isSafeInteger(token.id)||completed.has(token.id))return result(false,"invalid-or-already-finished-token");
      const current=active.get(token.id);
      if(!current||current.id!==token.id||current.userId!==token.userId||current.kind!==token.kind||
        (current.generation!==token.generation)|| (state==="quiescing"&&!allowQuiescing) ||
        (state!=="quiescing"&&current.generation!==generation))return result(false,"stale-operation-token");
      active.delete(token.id);completed.add(token.id);maybeFinishQuiescing();
      return result(true,"operation-finished");
    }
    function requestQuiesce(){
      if(state!=="legacy-active")return result(false,"quiesce-requires-legacy-active");
      state="quiescing";generation+=1;
      // Preserve exact tokens for completion, but block all new starts.
      maybeFinishQuiescing();
      return result(true,state==="quiesced"?"quiesced":"quiescing");
    }
    function abortQuiesce(){
      if(state!=="quiescing"&&state!=="quiesced")return result(false,"quiesce-abort-not-allowed");
      if(state==="quiescing"||active.size!==0)return result(false,"active-operations-remain");
      state="legacy-active";generation+=1;return result(true,"legacy-sync-resumed");
    }
    function enterReview(){if(state!=="quiesced")return result(false,"review-requires-quiesced");state="migration-review";return result(true,"migration-review-opened");}
    function beginCopy(){if(state!=="quiesced"&&state!=="migration-review")return result(false,"copy-requires-quiesced-review");state="copying";return result(true,"copy-phase-entered");}
    function requireVerification(){if(state!=="copying")return result(false,"verification-requires-copy-phase");state="verification-required";return result(true,"verification-required");}
    function activateNewNamespace(evidence){
      const valid=evidence&&evidence.verified===true&&evidence.localStorageVerified===true&&evidence.indexedDBVerified===true&&evidence.ownerBaselineVerified===true&&evidence.cloudSyncQuiesced===true&&typeof evidence.attemptId==="string"&&evidence.attemptId.trim();
      if(state!=="verification-required"||!valid||active.size!==0)return result(false,"new-namespace-activation-blocked");
      state="new-namespace-active";generation+=1;return result(true,"new-namespace-activated");
    }
    function requireRecovery(){if(state==="uninitialized"||state==="new-namespace-active")return result(false,"recovery-transition-not-allowed");if(active.size!==0)return result(false,"active-operations-remain");state="recovery-required";generation+=1;return result(true,"manual-recovery-required");}
    function bindSession(userId){
      if(typeof userId!=="string"||!userId)return result(false,"invalid-session-user");
      if(active.size!==0)return result(false,"active-operations-remain");
      if(state!=="legacy-active"&&state!=="new-namespace-active"&&state!=="uninitialized")return result(false,"session-change-blocked-by-lifecycle");
      sessionUserId=userId;generation+=1;return result(true,"session-bound");
    }
    return Object.freeze({snapshot,startOperation,finishOperation:token=>finish(token,false),finishQuiesceOperation:token=>finish(token,true),requestQuiesce,abortQuiesce,enterReview,beginCopy,requireVerification,activateNewNamespace,requireRecovery,bindSession});
  }
  global.MYSHIFT_PERSONAL_MIGRATION_LIFECYCLE=Object.freeze({STATES,OPERATION_KINDS,createPersonalMigrationLifecycle});
})(typeof window!=="undefined"?window:globalThis);
