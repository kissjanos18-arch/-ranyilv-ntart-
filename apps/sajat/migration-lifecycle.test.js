/* Run: node --test apps/sajat/migration-lifecycle.test.js */
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm"),test=require("node:test");
const source=fs.readFileSync(path.join(__dirname,"migration-lifecycle.js"),"utf8");
function create(options){const window={};vm.runInNewContext(source,{window,globalThis:window});return window.MYSHIFT_PERSONAL_MIGRATION_LIFECYCLE.createPersonalMigrationLifecycle(options);}
test("missing or unknown initial state fails closed",()=>{assert.equal(create().snapshot().state,"uninitialized");assert.equal(create({initialState:"unknown"}).snapshot().syncAllowed,false);assert.equal(create().startOperation("write","u1").code,"sync-blocked-by-lifecycle");});
test("only explicit legacy state and matching owner may start sync work",()=>{const g=create({initialState:"legacy-active",sessionUserId:"u1"});assert.equal(g.startOperation("write","u2").code,"session-owner-mismatch");assert.equal(g.startOperation("x","u1").code,"invalid-operation-kind");const x=g.startOperation("write","u1");assert.equal(x.ok,true);assert.equal(x.snapshot.pendingWrites,1);assert.equal(g.finishOperation(x.token).ok,true);assert.equal(g.finishOperation(x.token).code,"invalid-or-already-finished-token");});
test("quiescing blocks new work and waits for every active operation",()=>{const g=create({initialState:"legacy-active",sessionUserId:"u1"}),a=g.startOperation("write","u1"),b=g.startOperation("pull","u1");assert.equal(g.requestQuiesce().code,"quiescing");assert.equal(g.startOperation("retry","u1").code,"sync-blocked-by-lifecycle");assert.equal(g.finishQuiesceOperation(a.token).ok,true);assert.equal(g.snapshot().state,"quiescing");assert.equal(g.finishQuiesceOperation(b.token).snapshot.state,"quiesced");assert.equal(g.snapshot().migrationAllowed,true);});
test("quiesce without active work can be explicitly aborted",()=>{const g=create({initialState:"legacy-active",sessionUserId:"u1"});assert.equal(g.requestQuiesce().code,"quiesced");assert.equal(g.abortQuiesce().code,"legacy-sync-resumed");assert.equal(g.startOperation("poll","u1").ok,true);});
test("active operation prevents quiesce abort",()=>{const g=create({initialState:"legacy-active",sessionUserId:"u1"}),t=g.startOperation("apply","u1").token;g.requestQuiesce();assert.equal(g.abortQuiesce().code,"active-operations-remain");assert.equal(g.finishQuiesceOperation(t).ok,true);});
test("migration phases require strict order and complete independent evidence",()=>{const g=create({initialState:"legacy-active",sessionUserId:"u1"});assert.equal(g.beginCopy().code,"copy-requires-quiesced-review");g.requestQuiesce();assert.equal(g.enterReview().ok,true);assert.equal(g.beginCopy().ok,true);assert.equal(g.requireVerification().ok,true);assert.equal(g.activateNewNamespace({verified:true,attemptId:"a1"}).ok,false);assert.equal(g.activateNewNamespace({verified:true,localStorageVerified:true,indexedDBVerified:true,ownerBaselineVerified:true,cloudSyncQuiesced:true,attemptId:"a1"}).code,"new-namespace-activated");assert.equal(g.snapshot().syncAllowed,true);});
test("recovery state blocks sync and cannot be bypassed",()=>{const g=create({initialState:"legacy-active",sessionUserId:"u1"});g.requestQuiesce();assert.equal(g.requireRecovery().ok,true);assert.equal(g.snapshot().syncAllowed,false);assert.equal(g.abortQuiesce().code,"quiesce-abort-not-allowed");});
test("session cannot change while operations active or migration underway",()=>{const g=create({initialState:"legacy-active",sessionUserId:"u1"}),t=g.startOperation("pull","u1").token;assert.equal(g.bindSession("u2").code,"active-operations-remain");g.finishOperation(t);g.requestQuiesce();assert.equal(g.bindSession("u2").code,"session-change-blocked-by-lifecycle");});
test("quiesce preserves exact operation token for completion",()=>{const g=create({initialState:"legacy-active",sessionUserId:"u1"}),t=g.startOperation("retry","u1").token;g.requestQuiesce();assert.equal(g.finishQuiesceOperation(t).ok,true);assert.equal(g.snapshot().state,"quiesced");});

test("recovery transition waits until active operations are drained",()=>{const g=create({initialState:"legacy-active",sessionUserId:"u1"}),t=g.startOperation("write","u1").token;g.requestQuiesce();assert.equal(g.requireRecovery().code,"active-operations-remain");assert.equal(g.finishQuiesceOperation(t).ok,true);assert.equal(g.requireRecovery().code,"manual-recovery-required");assert.equal(g.snapshot().syncAllowed,false);});


test("quiesced migration keeps sync blocked while copy and verification phases advance",()=>{
 const g=create({initialState:"legacy-active",sessionUserId:"u1"});
 assert.equal(g.requestQuiesce().ok,true);
 assert.equal(g.beginCopy().ok,true);
 assert.equal(g.snapshot().state,"copying");
 assert.equal(g.snapshot().syncAllowed,false);
 assert.equal(g.snapshot().migrationAllowed,true);
 assert.equal(g.requireVerification().ok,true);
 assert.equal(g.snapshot().state,"verification-required");
 assert.equal(g.snapshot().syncAllowed,false);
 assert.equal(g.activateNewNamespace({verified:true,localStorageVerified:true,indexedDBVerified:true,ownerBaselineVerified:true,cloudSyncQuiesced:true,attemptId:"attempt-1"}).code,"new-namespace-activated");
 assert.equal(g.snapshot().syncAllowed,true);
});
