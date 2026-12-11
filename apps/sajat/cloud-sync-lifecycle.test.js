/* Run: node --test apps/sajat/cloud-sync-lifecycle.test.js */
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm"),test=require("node:test");
const root=__dirname,appSource=fs.readFileSync(path.join(__dirname,"index.html"),"utf8"),lifecycleSource=fs.readFileSync(path.join(root,"migration-lifecycle.js"),"utf8"),adapterSource=fs.readFileSync(path.join(root,"cloud-sync-lifecycle.js"),"utf8");
function create(userId="user-1"){const window={};vm.runInNewContext(lifecycleSource,{window,globalThis:window,setTimeout,clearTimeout});vm.runInNewContext(adapterSource,{window,globalThis:window,setTimeout,clearTimeout});return window.MYSHIFT_PERSONAL_CLOUD_SYNC_LIFECYCLE.createPersonalCloudSyncLifecycle({sessionUserId:userId});}
test("adapter requires lifecycle dependency",()=>{const window={};vm.runInNewContext(adapterSource,{window,globalThis:window});assert.throws(()=>window.MYSHIFT_PERSONAL_CLOUD_SYNC_LIFECYCLE.createPersonalCloudSyncLifecycle({sessionUserId:"user-1"}),/personal-migration-lifecycle-unavailable/);});
test("operation wrapper tracks and drains successful work",async()=>{const gate=create();const result=await gate.run("pull","user-1",async context=>{assert.equal(context.isCurrent(),true);assert.equal(gate.snapshot().pendingPulls,1);return 42;});assert.equal(result.ok,true);assert.equal(result.value,42);assert.equal(gate.snapshot().activeOperations,0);});
test("failed operation drains token and preserves error",async()=>{const gate=create(),failure=new Error("network"),result=await gate.run("write","user-1",async()=>{throw failure;});assert.equal(result.ok,false);assert.equal(result.error,failure);assert.equal(gate.snapshot().pendingWrites,0);});
test("wrong owner and invalid kind never invoke callback",async()=>{const gate=create();let called=false;assert.equal((await gate.run("pull","other",()=>{called=true;})).code,"session-owner-mismatch");assert.equal((await gate.run("invalid","user-1",()=>{called=true;})).code,"invalid-operation-kind");assert.equal(called,false);});
test("quiesce cancels timers and waits for active operations",async()=>{const gate=create();let finish;const running=gate.run("pull","user-1",()=>new Promise(resolve=>{finish=resolve;}));await Promise.resolve();let cancelled=0;gate.registerTimer(1,()=>cancelled++);gate.registerTimer(2,()=>cancelled++);const result=gate.requestQuiesce();assert.equal(result.code,"quiescing");assert.equal(cancelled,2);assert.equal(gate.snapshot().pendingTimers,0);assert.equal(gate.snapshot().quiesceComplete,false);finish("late-response");await running;assert.equal(gate.snapshot().quiesceComplete,true);assert.equal(gate.snapshot().migrationAllowed,true);});
test("same authenticated owner cannot start a new operation after quiesce",async()=>{const gate=create();assert.equal(gate.requestQuiesce().ok,true);let called=false;const result=await gate.run("pull","user-1",()=>{called=true;});assert.equal(result.ok,false);assert.equal(result.code,"sync-blocked-by-lifecycle");assert.equal(called,false);assert.equal(gate.snapshot().quiesceComplete,true);});
test("late result after quiesce is discarded and not returned to caller",async()=>{const gate=create();let finish;const running=gate.run("pull","user-1",()=>new Promise(resolve=>{finish=resolve;}));await Promise.resolve();gate.requestQuiesce();finish({mustNotApply:true});const result=await running;assert.equal(result.ok,false);assert.equal(result.code,"stale-operation-result-discarded");assert.equal("value" in result,false);assert.equal(gate.snapshot().quiesceComplete,true);});
test("timer cancellation is idempotent",()=>{const gate=create();let cancelled=0;const timer=gate.registerTimer("timer",()=>cancelled++);assert.equal(gate.snapshot().pendingTimers,1);assert.equal(timer.cancel(),true);assert.equal(timer.cancel(),false);assert.equal(cancelled,1);assert.equal(gate.snapshot().pendingTimers,0);});
test("delay resolves true when elapsed and removes its timer",async()=>{const gate=create();assert.equal(await gate.delay(2),true);assert.equal(gate.snapshot().pendingTimers,0);});
test("quiesce cancels retry delay immediately",async()=>{const gate=create();const waiting=gate.delay(10000);assert.equal(gate.snapshot().pendingTimers,1);const result=gate.requestQuiesce();assert.equal(result.snapshot.pendingTimers,0);assert.equal(await waiting,false);assert.equal(gate.snapshot().quiesceComplete,true);});
test("individually cancelled delay resolves false and releases timer",async()=>{const gate=create(),wait=gate.createDelay(10000);assert.equal(gate.snapshot().pendingTimers,1);assert.equal(wait.cancel(),true);assert.equal(await wait.promise,false);assert.equal(wait.cancel(),false);assert.equal(gate.snapshot().pendingTimers,0);});
test("elapsed delay cannot be cancelled afterwards",async()=>{const gate=create(),wait=gate.createDelay(2);assert.equal(await wait.promise,true);assert.equal(wait.cancel(),false);assert.equal(gate.snapshot().pendingTimers,0);});
test("invalid delay rejects without registering a timer",()=>{const gate=create();assert.throws(()=>gate.createDelay(Number.NaN),/invalid-delay/);assert.equal(gate.snapshot().pendingTimers,0);});
test("released timer cannot be cancelled later",()=>{const gate=create();let cancelled=0;const timer=gate.registerTimer("timer",()=>cancelled++);assert.equal(timer.release(),true);assert.equal(timer.release(),false);assert.equal(timer.cancel(),false);assert.equal(cancelled,0);assert.equal(gate.snapshot().pendingTimers,0);});
test("cancelled timer cannot be released later",()=>{const gate=create();let cancelled=0;const timer=gate.registerTimer("timer",()=>cancelled++);assert.equal(timer.cancel(),true);assert.equal(timer.release(),false);assert.equal(gate.snapshot().pendingTimers,0);assert.equal(cancelled,1);});
test("timer callback can release its own registration safely",async()=>{const gate=create();let registration;const handle=setTimeout(()=>registration.release(),2);registration=gate.registerTimer(handle,()=>clearTimeout(handle));await new Promise(resolve=>setTimeout(resolve,10));assert.equal(gate.snapshot().pendingTimers,0);assert.equal(registration.release(),false);});
test("invalid timer registration is rejected",()=>{const gate=create();assert.equal(gate.registerTimer(null,()=>{}).code,"invalid-timer-registration");assert.equal(gate.registerTimer(1,null).code,"invalid-timer-registration");});
test("quiesce reports ready only after timer cancellation",()=>{const gate=create();gate.registerTimer(1,()=>{});const result=gate.requestQuiesce();assert.equal(result.code,"quiesced");assert.equal(result.snapshot.pendingTimers,0);assert.equal(result.snapshot.quiesceComplete,true);});
test("session changes are blocked while an operation is active",async()=>{const gate=create();let finish;const running=gate.run("retry","user-1",()=>new Promise(resolve=>{finish=resolve;}));await Promise.resolve();assert.equal(gate.bindSession("user-2").code,"active-operations-remain");finish();await running;assert.equal(gate.bindSession("user-2").code,"session-bound");});

test("wait completes as a tracked operation after natural delay",async()=>{const gate=create();const result=await gate.wait("retry","user-1",2);assert.equal(result.ok,true);assert.equal(result.value,true);assert.equal(gate.snapshot().activeOperations,0);assert.equal(gate.snapshot().pendingTimers,0);});
test("quiesce cancels tracked wait and drains its operation",async()=>{const gate=create();const waiting=gate.wait("retry","user-1",10000);await Promise.resolve();assert.equal(gate.snapshot().activeOperations,1);const stopped=gate.requestQuiesce();assert.equal(stopped.code,"quiescing");const result=await waiting;assert.equal(result.ok,false);assert.equal(result.code,"stale-operation-result-discarded");assert.equal(gate.snapshot().activeOperations,0);assert.equal(gate.snapshot().quiesceComplete,true);});
test("wait rejects invalid duration through operation result",async()=>{const gate=create();const result=await gate.wait("retry","user-1",Number.NaN);assert.equal(result.ok,false);assert.equal(result.code,"operation-failed");assert.match(result.error.message,/invalid-delay/);assert.equal(gate.snapshot().activeOperations,0);});

test("quiesce before operation callback starts prevents delayed work from starting",async()=>{const gate=create();const waiting=gate.wait("retry","user-1",10000);const stopped=gate.requestQuiesce();assert.equal(stopped.code,"quiescing");assert.equal(gate.snapshot().pendingTimers,0);const result=await waiting;assert.equal(result.ok,false);assert.equal(result.code,"stale-operation-error-discarded");assert.equal(gate.snapshot().activeOperations,0);assert.equal(gate.snapshot().pendingTimers,0);assert.equal(gate.snapshot().quiesceComplete,true);});

test("waitForIdle waits until active work and registered timers drain",async()=>{const gate=create();let finish;const running=gate.run("pull","user-1",()=>new Promise(resolve=>{finish=resolve;}));await Promise.resolve();gate.registerTimer("pending",()=>{});let settled=false;const idle=gate.waitForIdle(100).then(value=>{settled=true;return value;});await new Promise(resolve=>setTimeout(resolve,5));assert.equal(settled,false);gate.cancelAllTimers();finish();await running;assert.equal(await idle,true);});
test("waitForIdle fails closed on timeout",async()=>{const gate=create();let finish;const running=gate.run("write","user-1",()=>new Promise(resolve=>{finish=resolve;}));await Promise.resolve();assert.equal(await gate.waitForIdle(5),false);finish();await running;});
test("waitForQuiescence waits for in-flight operations after quiesce",async()=>{const gate=create();let finish;const running=gate.run("poll","user-1",()=>new Promise(resolve=>{finish=resolve;}));await Promise.resolve();gate.requestQuiesce();let settled=false;const waiting=gate.waitForQuiescence(100).then(value=>{settled=true;return value;});await new Promise(resolve=>setTimeout(resolve,5));assert.equal(settled,false);finish();await running;assert.equal(await waiting,true);});

test("quiescing blocks new timer registrations",()=>{const gate=create();gate.requestQuiesce();assert.equal(gate.registerTimer("late",()=>{}).code,"timer-registration-blocked-by-lifecycle");assert.equal(gate.snapshot().pendingTimers,0);});

test("delay resolves safely when lifecycle blocks its timer registration",async()=>{
 const window={};let gate;
 vm.runInNewContext(lifecycleSource,{window,globalThis:window,setTimeout,clearTimeout});
 vm.runInNewContext(adapterSource,{window,globalThis:window,setTimeout:(callback,delay)=>{if(gate)gate.requestQuiesce();return setTimeout(callback,delay);},clearTimeout});
 gate=window.MYSHIFT_PERSONAL_CLOUD_SYNC_LIFECYCLE.createPersonalCloudSyncLifecycle({sessionUserId:"user-1"});
 const wait=gate.createDelay(10000);
 assert.equal(await wait.promise,false);
 assert.equal(gate.snapshot().pendingTimers,0);
 assert.equal(gate.snapshot().quiesceComplete,true);
});



test("migration protection snapshot adapts the live lifecycle to the IndexedDB contract",()=>{
 const gate=create();
 const before=gate.migrationProtectionSnapshot();
 assert.equal(before.state,"legacy-active");
 assert.equal(before.status,"legacy-active");
 assert.equal(before.sessionUserId,"user-1");
 assert.equal(before.ownerUserId,"user-1");
 assert.equal(typeof before.generation,"string");
 gate.requestQuiesce();
 const snapshot=gate.migrationProtectionSnapshot();
 assert.equal(snapshot.state,"quiesced");
 assert.equal(snapshot.status,"quiesced");
 assert.equal(snapshot.pendingWrites,0);
 assert.equal(snapshot.pendingRetries,0);
 assert.equal(snapshot.pendingPulls,0);
 assert.equal(snapshot.pendingApplies,0);
 assert.equal(snapshot.pendingPolls,0);
 assert.equal(snapshot.pendingTimers,0);
 assert.equal(snapshot.quiesceComplete,true);
 assert.equal(snapshot.migrationAllowed,true);
 assert.equal(snapshot.syncAllowed,false);
 assert.equal(snapshot.failClosed,true);
});


test("migration protection remains quiesced across copy and verification phases",()=>{
 const gate=create();
 gate.requestQuiesce();
 assert.equal(gate.migrationProtectionSnapshot().quiesceComplete,true);
 assert.equal(gate.beginCopy().ok,true);
 const copying=gate.migrationProtectionSnapshot();
 assert.equal(copying.state,"copying");
 assert.equal(copying.status,"copying");
 assert.equal(copying.quiesceComplete,true);
 assert.equal(copying.migrationAllowed,true);
 assert.equal(copying.syncAllowed,false);
 assert.equal(gate.requireVerification().ok,true);
 const verifying=gate.migrationProtectionSnapshot();
 assert.equal(verifying.state,"verification-required");
 assert.equal(verifying.quiesceComplete,true);
 assert.equal(verifying.migrationAllowed,true);
 assert.equal(verifying.syncAllowed,false);
});

test("owner-scoped IndexedDB reads are tracked and drained by quiesce",async()=>{
 const gate=create();
 let finish;
 const running=gate.run("read","user-1",()=>new Promise(resolve=>{finish=resolve;}));
 await Promise.resolve();
 assert.equal(gate.snapshot().pendingReads,1);
 assert.equal(gate.snapshot().activeOperations,1);
 const stopped=gate.requestQuiesce();
 assert.equal(stopped.code,"quiescing");
 assert.equal((await gate.run("read","user-1",()=>true)).code,"sync-blocked-by-lifecycle");
 finish("read-complete");
 await running;
 assert.equal(gate.snapshot().activeOperations,0);
 assert.equal(gate.snapshot().quiesceComplete,true);
});

test("every standalone JOB FILE and backup IndexedDB action enters the owner lifecycle gate",()=>{
 for(const [name,kind] of [
  ["exportLatestAutoBackup","read"],
  ["deleteJobFileFolder","write"],
  ["renderJobFileAttachments","read"],
  ["jobFileAddAttachments","write"],
  ["downloadJobFileAttachment","read"],
  ["deleteJobFileAttachment","write"],
  ["openJobFilePreview","read"]
 ]){
  const wrapperStart=appSource.indexOf("async function "+name+"(");
  const wrapperEnd=appSource.indexOf("\n}",wrapperStart)+2;
  assert.ok(wrapperStart>=0&&wrapperEnd>wrapperStart,name+" wrapper must exist");
  const wrapper=appSource.slice(wrapperStart,wrapperEnd);
  assert.ok(wrapper.includes('myshiftSajatRunOwnerStorageOperation("'+kind+'"'),name+" must use the "+kind+" lifecycle token");
  assert.ok(appSource.includes("async function "+name+"Core("),name+" core must remain available");
 }
 assert.ok(lifecycleSource.includes('["read","write","retry","pull","apply","poll"]'));
});

test("owner metadata legacy capture uses a write token because it may backfill storage",()=>{
 const start=appSource.indexOf("function myshiftCloudReadOwnerValue(...args){");
 const end=appSource.indexOf("\n}",start)+2;
 assert.ok(start>=0&&end>start);
 const wrapper=appSource.slice(start,end);
 assert.match(wrapper,/runSync\("write",route\.ownerId/);
 assert.doesNotMatch(wrapper,/runSync\("read",route\.ownerId/);
});
test("synchronous owner snapshot writes are counted and released without async gaps",()=>{
 const gate=create();
 const result=gate.runSync("write","user-1",context=>{
  assert.equal(context.isCurrent(),true);
  assert.equal(gate.snapshot().pendingWrites,1);
  return "saved";
 });
 assert.equal(result.ok,true);
 assert.equal(result.value,"saved");
 assert.equal(gate.snapshot().activeOperations,0);
 assert.equal(gate.runSync("write","other",()=>{throw new Error("must not run");}).code,"session-owner-mismatch");
 gate.requestQuiesce();
 assert.equal(gate.runSync("write","user-1",()=>true).code,"sync-blocked-by-lifecycle");
});


test("cloud baseline reads are owner-bound lifecycle reads and fail closed during quiesce",()=>{
 const start=appSource.indexOf("function myshiftCloudLoadBaseline(){");
 const end=appSource.indexOf("\n}",start)+2;
 assert.ok(start>=0&&end>start);
 const wrapper=appSource.slice(start,end);
 assert.match(wrapper,/runSync\("read",route\.ownerId/);
 assert.match(appSource,/function myshiftCloudLoadBaselineCore\(route\)/);
 const coreStart=appSource.indexOf("function myshiftCloudLoadBaselineCore(route){");
 const coreEnd=appSource.indexOf("\n }",coreStart)+2;
 const core=appSource.slice(coreStart,coreEnd);
 assert.ok(core.indexOf("if(!route||!route.isCurrent())return null;")<core.indexOf("if(myshiftCloudBaseline&&myshiftCloudBaselineOwnerId===route.ownerId)"),"baseline cache must validate the current owner route before returning");
 assert.match(core,/myshiftCloudBaselineOwnerId===route\.ownerId/);
 assert.match(core,/myshiftCloudBaselineOwnerId=route\.ownerId/);
 assert.doesNotMatch(wrapper,/localStorage\.setItem|route\.storage\.setItem/);
 const gate=create();
 const result=gate.runSync("read","user-1",()=>"baseline");
 assert.equal(result.ok,true);
 assert.equal(result.value,"baseline");
 gate.requestQuiesce();
 assert.equal(gate.runSync("read","user-1",()=>"must-not-read").code,"sync-blocked-by-lifecycle");
});
