/* Run: node --test apps/sajat/cloud-sync-integration.test.js */
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),test=require("node:test"),vm=require("node:vm");
const source=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
const panelSource=fs.readFileSync(path.join(__dirname,"personal-migration-panel.js"),"utf8");
test("personal lifecycle and IndexedDB archive modules load before inline application code",()=>{const runtime=source.indexOf('<script src="../shared/runtime.js"></script>'),migration=source.indexOf('<script src="migration-lifecycle.js"></script>'),adapter=source.indexOf('<script src="cloud-sync-lifecycle.js"></script>'),engine=source.indexOf('<script src="cloud-sync-engine.js"></script>'),archive=source.indexOf('<script src="indexeddb-migration.js"></script>'),inline=source.indexOf("<script>",archive);assert.ok(runtime>=0&&runtime<migration&&migration<adapter&&adapter<engine&&engine<archive&&archive<inline);});
test("migration copy helpers are loaded but execute only after explicit user confirmation",()=>{
 const coordinator=source.indexOf('<script src="migration-coordinator.js"></script>');
 const copyEngine=source.indexOf('<script src="indexeddb-copy-engine.js"></script>');
 const archive=source.indexOf('<script src="indexeddb-migration.js"></script>');
 const inline=source.indexOf("<script>",archive);
 assert.ok(coordinator>=0&&copyEngine>=0&&archive>=0&&coordinator<inline&&copyEngine<inline&&archive<inline);
 assert.match(source,/async executePreparedCopy\(\)[\s\S]*?MYSHIFT_INDEXEDDB_COPY_ENGINE\.copyIndexedDBTargets/);
 assert.match(source,/personalMigrationExecute/);
 assert.match(panelSource,/FIGYELEM: létrejön a két SAJÁT IndexedDB-céladatbázis/);
});

test("retry and upload-lock waits use tracked cancellable lifecycle delays",()=>{assert.match(source,/while\(myshiftCloudUploading\)\{const elapsed=await myshiftCloudLifecycleDelay\(100\);if\(elapsed!==true\|\|!uploadIsCurrent\(\)\)return Object\.freeze\(\{status:"retry-required",code:"upload-wait-cancelled"\}\);\}/);assert.match(source,/const elapsed=await myshiftCloudLifecycleDelay\(delays\[attempt\]\);if\(elapsed!==true\|\|generation!==myshiftCloudRetryGeneration\|\|myshiftCloudUser\?\.id!==userId\)return;/);assert.doesNotMatch(source,/await new Promise\(resolve=>setTimeout\(resolve,\s*(100|delays\[attempt\])\)\)/);});
test("account/session cancellation cancels pending lifecycle waits",()=>{assert.match(source,/function myshiftCloudCancelPending\(\)\{myshiftCloudCancelLifecycleWaits\(\);/);assert.match(source,/function myshiftCloudCancelLifecycleWaits\(\)\{for\(const wait of Array\.from\(myshiftCloudPendingWaits\)\)wait\.cancel\(\);\}/);});
test("legacy retry limits and generation checks remain intact",()=>{assert.match(source,/const delays=window\.MYSHIFT_SYNC_ENGINE\.retryDelays\(\)/);assert.match(source,/attempt<=delays\.length/);assert.match(source,/myshiftCloudRetryGeneration\|\|myshiftCloudUser\?\.id!==userId/);});

test("fresh-start and first cloud sync stop when preserved legacy data is missing from the owner snapshot",()=>{
 const helper=source.indexOf("function myshiftCloudLegacyDataMismatch()");
 const fresh=source.indexOf("async function myshiftCloudEnsureFreshStart");
 const sync=source.indexOf("async function myshiftCloudSyncNowCore");
 assert.ok(helper>=0&&fresh>helper&&sync>helper);
 const freshBody=source.slice(fresh,source.indexOf("async function myshiftCloudSyncNow()",fresh));
 const syncBody=source.slice(sync,source.indexOf("async function myshiftCloudClearFreshOwnerStore",sync));
 assert.match(freshBody,/myshiftCloudLegacyDataMismatch\(\)/);
 assert.ok(freshBody.indexOf("fresh-start-legacy-data-review-required")<freshBody.indexOf("myshiftCloudClearInMemoryPersonalData"));
 assert.match(syncBody,/myshiftCloudLegacyDataMismatch\(\)/);
 assert.ok(syncBody.indexOf("legacy-data-review-required")<syncBody.indexOf("myshiftCloudApply\(remote,context\)"));
 assert.match(helper>=0?source.slice(helper,source.indexOf("function myshiftCloudQueuePreApplyBackup",helper)):"",/legacyWorkSources\.some\(entries=>!myshiftCloudArrayContainsAll\(entries/);
});

test("cloud upload is enclosed by a lifecycle write operation",()=>{assert.match(source,/async function myshiftCloudUploadCore\(/);assert.match(source,/async function myshiftCloudUpload\(force=false,retryContext=null\)\{const userId=retryContext\?\.userId\|\|myshiftCloudUser\?\.id;[\s\S]*?myshiftCloudLifecycle\.run\("write",userId,context=>myshiftCloudUploadCore\(force,retryContext,context\)\)/);});
test("lifecycle upload session is bound to the authenticated user before operation",()=>{assert.match(source,/function myshiftCloudEnsureLifecycleSession\(userId\)[\s\S]*?myshiftCloudLifecycle\.bindSession\(userId\)/);const uploadStart=source.indexOf("async function myshiftCloudUpload(force=false");const ensureStart=source.indexOf("function myshiftCloudEnsureLifecycleSession(userId)");const uploadRun=source.indexOf('myshiftCloudLifecycle.run("write",userId',uploadStart);assert.ok(ensureStart>=0&&uploadStart>ensureStart&&uploadRun>uploadStart);});
test("same-user session reuse still requires an active lifecycle state",()=>{assert.match(source,/function myshiftCloudEnsureLifecycleSession\(userId\)\{if\(!userId\)return false;const state=myshiftCloudLifecycle\.snapshot\(\);if\(!state\.syncAllowed\)return false;if\(state\.sessionUserId===userId\)return true/);assert.match(source,/const currentLifecycle=myshiftCloudLifecycle\.snapshot\(\);\s*if\(currentLifecycle\.sessionUserId===userId\)return currentLifecycle\.syncAllowed/);});
test("cloud upload core checks lifecycle ownership after every remote wait before continuing writes",()=>{
 const start=source.indexOf("async function myshiftCloudUploadCore(");
 const end=source.indexOf("\nasync function myshiftCloudPrepareLifecycleSession",start);
 const body=source.slice(start,end);
 assert.match(body,/async function myshiftCloudUploadCore\(force=false,retryContext=null,lifecycleContext=null\)/);
 assert.match(body,/!!lifecycleContext\?\.isCurrent\(\)/);
 assert.match(body,/await window\.MYSHIFT_SYNC_ENGINE\.readRemote\(myshiftSupabase,uploadUserId\);\s*if\(!uploadIsCurrent\(\)\)return Object\.freeze\(\{status:"retry-required",code:"stale-after-read"\}\);/);
 assert.match(body,/await window\.MYSHIFT_SYNC_ENGINE\.writeRemote\([\s\S]*?if\(!uploadIsCurrent\(\)\)return Object\.freeze\(\{status:"retry-required",code:"stale-after-write"\}\);/);
 assert.match(source,/myshiftCloudLifecycle\.run\("write",userId,context=>myshiftCloudUploadCore\(force,retryContext,context\)\)/);
});
test("upload core retains generation and owner checks",()=>{assert.ok(source.includes("const uploadIsCurrent=()=>!!ownerRoute&&ownerRoute.isCurrent()&&!!uploadUserId&&!!lifecycleContext?.isCurrent()&&uploadGeneration===myshiftCloudRetryGeneration&&myshiftCloudUser?.id===uploadUserId"));assert.match(source,/const owner=localStorage\.getItem\(myshiftCloudOwnerKey\);/);});

test("initial cloud sync is lifecycle pull operation",()=>{assert.match(source,/async function myshiftCloudSyncNowCore\(/);assert.match(source,/myshiftCloudLifecycle\.run\("pull",userId,context=>myshiftCloudSyncNowCore\(context\)\)/);});
test("remote polling is lifecycle poll operation",()=>{assert.match(source,/async function myshiftCloudCheckRemoteCore\(/);assert.match(source,/myshiftCloudLifecycle\.run\("poll",userId,context=>myshiftCloudCheckRemoteCore\(context\)\)/);});
test("conflict resolution is lifecycle apply operation",()=>{assert.match(source,/async function myshiftCloudResolveCore\(choice,context,userId\)/);assert.match(source,/myshiftCloudLifecycle\.run\("apply",userId,context=>myshiftCloudResolveCore\(choice,context,userId\)\)/);});
test("poll timer is registered and cancelled through lifecycle",()=>{assert.match(source,/myshiftCloudPollTimerRegistration=myshiftCloudLifecycle\.registerTimer\(myshiftCloudPollTimer/);assert.match(source,/myshiftCloudPollTimerRegistration\.cancel\(\)/);});
test("save debounce timer is registered and released through lifecycle",()=>{assert.match(source,/myshiftCloudSaveTimerRegistration=myshiftCloudLifecycle\.registerTimer\(myshiftCloudTimer/);assert.match(source,/myshiftCloudSaveTimerRegistration\.release\(\)/);});
test("pending sync timers are cancelled on account/session cancellation",()=>{assert.match(source,/function myshiftCloudCancelPending\(\)\{myshiftCloudCancelLifecycleWaits\(\);if\(myshiftCloudSaveTimerRegistration\)/);});

test("account switch waits for previous lifecycle operations before rebinding",()=>{assert.match(source,/async function myshiftCloudPrepareLifecycleSession\(userId\)[\s\S]*?myshiftCloudLifecycle\.waitForIdle\(10000\)[\s\S]*?myshiftCloudEnsureLifecycleSession\(userId\)/);});
test("archive-and-switch quiesces sync, verifies IndexedDB archive, then snapshots owner storage",()=>{const fn=source.indexOf("function myshiftCloudArchiveAndSwitch()");const quiesce=source.indexOf("myshiftCloudLifecycle.requestQuiesce()",fn);const drained=source.indexOf("waitForQuiescence(10000)",quiesce);const archiveCall=source.indexOf("archiveOwnerSources(",drained);const verified=source.indexOf("owner-archive-persisted-and-verified",archiveCall);const localArchive=source.indexOf("ownerRoute.storage.setItem(localArchiveKey,",verified);assert.ok(fn>=0&&quiesce>fn&&drained>quiesce&&archiveCall>drained&&verified>archiveCall&&localArchive>verified);});
test("archive-and-switch blocks owner mismatch, target conflicts, and incomplete legacy source pairs",()=>{assert.match(source,/ownerBefore!==userId/);assert.match(source,/sourceNames=\["myshift_auto_backups_v1","myshift_job_file_v1"\]/);assert.match(source,/targetNames=\["myshift_sajat_auto_backups_v1","myshift_sajat_job_file_v1"\]/);assert.match(source,/if\(existingTargets\.length\)/);assert.match(source,/if\(existingSources\.length&&existingSources\.length!==sourceNames\.length\)/);});
test("account switch stops before owner archive while legacy IndexedDB remains shared",()=>{const fn=source.indexOf("function myshiftCloudArchiveAndSwitch()");const verified=source.indexOf('archived.code!=="owner-archive-persisted-and-verified"',fn);const blocked=source.indexOf("A régi mentési és JOB FILE adatbázisok még közös néven érhetők el.",verified);const archive=source.indexOf("ownerRoute.storage.setItem(localArchiveKey,",blocked);const body=source.slice(fn,source.indexOf("async function myshiftCloudUploadWithRetry(",fn));assert.ok(verified>=0&&blocked>verified&&archive>blocked);assert.doesNotMatch(body,/localStorage\.removeItem\(/);});
test("sign-out waits for active cloud operations and verifies the originating account after draining",()=>{assert.match(source,/async function myshiftCloudSignOut\(\)\{const userId=myshiftCloudUser\?\.id\|\|\"\";let authRevision=window\.MYSHIFT_RUNTIME\.revision;myshiftCloudReady=false;myshiftCloudCancelPending\(\);const idle=await myshiftCloudLifecycle\.waitForIdle\(10000\)/);assert.match(source,/window\.MYSHIFT_RUNTIME\.user\?\.id!==userId\|\|myshiftCloudUser\?\.id!==userId/);});
test("auth identity changes cancel pending work and rebind after draining",()=>{assert.match(source,/identityChanged=previousUserId!==nextUserId/);assert.match(source,/if\(identityChanged&&nextUser\)\{void myshiftCloudPrepareLifecycleSession\(nextUserId\)/);});

test("conflict resolution checks session identity before and after remote await",()=>{assert.match(source,/async function myshiftCloudResolveCore\(choice,context,userId\)[\s\S]*?myshiftCloudUser\?\.id!==userId\|\|!context\?\.isCurrent\(\)[\s\S]*?if\(!context\.isCurrent\(\)\|\|myshiftCloudUser\?\.id!==userId\)return/);assert.match(source,/myshiftCloudLifecycle\.run\("apply",userId,context=>myshiftCloudResolveCore\(choice,context,userId\)\)/);});

test("polling cannot be restarted after lifecycle quiesce",()=>{assert.match(source,/function myshiftCloudStartPolling\(\)\{if\(!myshiftCloudLifecycle\.snapshot\(\)\.syncAllowed\)return/);});
test("late initial-sync and polling errors cannot overwrite a newer account status",()=>{
 const syncStart=source.indexOf("async function myshiftCloudSyncNowCore(context)");
 const syncEnd=source.indexOf("\nasync function myshiftCloudSyncNow()",syncStart);
 const syncBody=source.slice(syncStart,syncEnd);
 assert.match(syncBody,/catch\(error\)\{if\(syncIsCurrent\(\)\)myshiftCloudStatus/);
 const pollStart=source.indexOf("async function myshiftCloudCheckRemoteCore(context)");
 const pollEnd=source.indexOf("\nasync function myshiftCloudCheckRemote()",pollStart);
 const pollBody=source.slice(pollStart,pollEnd);
 assert.match(pollBody,/catch\(error\)\{if\(isCurrent\(\)&&myshiftCloudReady\)myshiftCloudStatus/);
 assert.match(pollBody,/finally\{myshiftCloudChecking=false;\}/);
});

test("initial pull checks generation and account again after nested upload",()=>{assert.match(source,/await myshiftCloudUpload\(true,\{generation:syncGeneration,userId:syncUserId\}\);if\(!syncIsCurrent\(\)\)return/);});
test("owner archive readback is verified and shared legacy keys are retained",()=>{const fn=source.indexOf("function myshiftCloudArchiveAndSwitch()");const write=source.indexOf("ownerRoute.storage.setItem(localArchiveKey,localArchivePayload)",fn);const verify=source.indexOf("ownerRoute.storage.getItem(localArchiveKey)!==localArchivePayload",write);const body=source.slice(fn,source.indexOf("async function myshiftCloudUploadWithRetry(",fn));assert.ok(write>=0&&verify>write);assert.match(body,/ownerKeys\.some\(key=>ownerRoute\.storage\.getItem\(key\)!==ownerState\[key\]\)/);assert.doesNotMatch(body,/localStateKeys\.forEach/);});


test("personal sign-in and signup continuations are bound to their originating Auth session",()=>{
 assert.match(source,/let attemptRevision=window\.MYSHIFT_RUNTIME\.revision;try\{const data=await window\.MYSHIFT_RUNTIME\.signIn/);
 assert.match(source,/window\.MYSHIFT_RUNTIME\.user\?\.id!==userId\|\|myshiftCloudUser\?\.id!==userId/);
 assert.match(source,/else if\(window\.MYSHIFT_RUNTIME\.revision===attemptRevision\)myshiftCloudStatus\("Fiók létrehozva/);
});

test("personal sign-out waits and clears state only while its originating account remains current",()=>{
 const start=source.indexOf("async function myshiftCloudSignOut()");
 const end=source.indexOf("async function myshiftCloudDeleteAccount()",start);
 const body=source.slice(start,end);
 assert.match(body,/const userId=myshiftCloudUser\?\.id\|\|\"\";let authRevision=window\.MYSHIFT_RUNTIME\.revision/);
 assert.match(body,/window\.MYSHIFT_RUNTIME\.user\?\.id!==userId\|\|myshiftCloudUser\?\.id!==userId/);
 assert.match(body,/authRevision=window\.MYSHIFT_RUNTIME\.revision;if\(!idle\)/);
 assert.match(body,/if\(window\.MYSHIFT_RUNTIME\.user\|\|window\.MYSHIFT_RUNTIME\.revision<=authRevision\)return/);
});


test("personal account deletion binds server completion to the original Auth revision and requires sign-out before local cleanup",()=>{
 const start=source.indexOf("async function myshiftCloudDeleteAccount()");
 const end=source.indexOf("\nlet myshiftPasswordRecovery",start);
 const body=source.slice(start,end);
 assert.match(body,/const deletingUserId=myshiftCloudUser\.id,deletingAuthRevision=window\.MYSHIFT_RUNTIME\.revision/);
 assert.match(body,/const isDeletingSessionCurrent=\(\)=>window\.MYSHIFT_RUNTIME\.user\?\.id===deletingUserId&&window\.MYSHIFT_RUNTIME\.revision===deletingAuthRevision&&myshiftCloudUser\?\.id===deletingUserId/);
 assert.match(body,/await myshiftSupabase\.functions\.invoke\("delete-myshift-account"/);
 assert.match(body,/if\(!isDeletingSessionCurrent\(\)\)return;[\s\S]*?await window\.MYSHIFT_RUNTIME\.signOut\(\{scope:"local"\}\)/);
 assert.match(body,/await window\.MYSHIFT_RUNTIME\.signOut\(\{scope:"local"\}\);[\s\S]*?if\(window\.MYSHIFT_RUNTIME\.user\)return;[\s\S]*?if\(deleteLocal\)\{/);
 assert.doesNotMatch(body,/catch\(_\)\{\}/);
});

test("remote polling captures its originating lifecycle owner before remote access",()=>{
 const start=source.indexOf("async function myshiftCloudCheckRemoteCore(context)");
 const end=source.indexOf("\nasync function myshiftCloudCheckRemote()",start);
 const body=source.slice(start,end);
 assert.ok(start>=0&&end>start);
 assert.match(body,/const checkUserId=myshiftCloudUser\?\.id,checkGeneration=myshiftCloudRetryGeneration/);
 assert.ok(body.includes("const isCurrent=()=>!!ownerRoute&&ownerRoute.isCurrent()&&!!checkUserId&&!!context?.isCurrent()&&checkGeneration===myshiftCloudRetryGeneration&&myshiftCloudUser?.id===checkUserId"));
 assert.match(body,/if\(!isCurrent\(\)\|\|document\.visibilityState==="hidden"\)return;[\s\S]*?if\(!isCurrent\(\)\|\|!myshiftCloudReady/);
 assert.doesNotMatch(body,/myshiftCompanyVerifyActiveAccess|myshiftCurrentWorkspace/);
 assert.match(body,/await window\.MYSHIFT_SYNC_ENGINE\.readRemote\(myshiftSupabase,checkUserId\);[\s\S]*?if\(!isCurrent\(\)\|\|!myshiftCloudReady/);
 assert.match(source,/myshiftCloudLifecycle\.run\("poll",userId,context=>myshiftCloudCheckRemoteCore\(context\)\)/);
});
test("remote polling cannot continue under a replacement account",()=>{
 const start=source.indexOf("async function myshiftCloudCheckRemoteCore(context)");
 const end=source.indexOf("\nasync function myshiftCloudCheckRemote()",start);
 const body=source.slice(start,end);
 const capture=body.indexOf("const checkUserId=myshiftCloudUser?.id");
 const guard=body.indexOf('if(!isCurrent()||document.visibilityState==="hidden")return;');
 const remote=body.indexOf("readRemote(myshiftSupabase,checkUserId)");
 assert.ok(capture>=0&&guard>capture&&remote>guard);
 assert.ok(body.includes("const isCurrent=()=>!!ownerRoute&&ownerRoute.isCurrent()&&!!checkUserId&&!!context?.isCurrent()&&checkGeneration===myshiftCloudRetryGeneration&&myshiftCloudUser?.id===checkUserId"));
 assert.doesNotMatch(body,/myshiftCompanyVerifyActiveAccess|myshiftCurrentWorkspace/);
 assert.match(body,/catch\(error\)\{if\(isCurrent\(\)&&myshiftCloudReady\)/);
});
test("initial cloud pull checks lifecycle ownership after every remote wait before applying or saving data",()=>{
 const start=source.indexOf("async function myshiftCloudSyncNowCore(context)");
 const end=source.indexOf("\nasync function myshiftCloudSyncNow()",start);
 const body=source.slice(start,end);
 assert.ok(start>=0&&end>start);
 assert.ok(body.includes("const syncIsCurrent=()=>!!ownerRoute&&ownerRoute.isCurrent()&&!!syncUserId&&!!context?.isCurrent()&&syncGeneration===myshiftCloudRetryGeneration&&myshiftCloudUser?.id===syncUserId"));
 assert.match(body,/await window\.MYSHIFT_SYNC_ENGINE\.readRemote\(myshiftSupabase,syncUserId\);[\s\S]*?if\(!syncIsCurrent\(\)\|\|myshiftCloudSavePending/);
 assert.match(body,/if\(!syncIsCurrent\(\)\|\|myshiftCloudSavePending\|\|myshiftCloudUploading\|\|myshiftCloudTimer\)[\s\S]*?myshiftCloudApply\(remote,context\)/);
 assert.match(source,/myshiftCloudLifecycle\.run\("pull",userId,context=>myshiftCloudSyncNowCore\(context\)\)/);
 assert.match(body,/catch\(error\)\{if\(syncIsCurrent\(\)\)myshiftCloudStatus/);
});
test("initial pull cannot continue after lifecycle quiesce even when account id and retry generation are unchanged",()=>{
 const start=source.indexOf("async function myshiftCloudSyncNowCore(context)");
 const end=source.indexOf("\nasync function myshiftCloudSyncNow()",start);
 const body=source.slice(start,end);
 const read=body.indexOf("await window.MYSHIFT_SYNC_ENGINE.readRemote");
 const guard=body.indexOf("if(!syncIsCurrent()||myshiftCloudSavePending",read);
 const apply=body.indexOf("myshiftCloudApply(remote,context)");
 assert.ok(read>=0&&guard>read&&apply>guard);
 assert.match(body,/context\?\.isCurrent\(\)/);
});

test("cloud-apply backup writes are tracked by the originating lifecycle operation",()=>{
 const start=source.indexOf("function myshiftCloudQueuePreApplyBackup(");
 const end=source.indexOf("function myshiftCloudApply(",start);
 const helper=source.slice(start,end);
 assert.match(helper,/myshiftCloudLifecycle\.run\("apply",ownerId/);
 assert.match(helper,/!sourceContext\.isCurrent\(\)/);
 assert.match(helper,/await myshiftAutoBackupSave\(backup\)/);
 assert.match(helper,/return backupContext\.isCurrent\(\)&&sourceContext\.isCurrent\(\)/);
 assert.doesNotMatch(source,/setTimeout\(\(\)=>\{void myshiftAutoBackupSave\(preApplyBackup\)/);
 const applyStart=source.indexOf("function myshiftCloudApply(");
 const applyEnd=source.indexOf("\nfunction ",applyStart+10);
 assert.match(source.slice(applyStart,applyEnd),/myshiftCloudQueuePreApplyBackup\(preApplyBackup,lifecycleContext\)/);
 for(const [name,needle] of [
  ["myshiftCloudUploadCore","myshiftCloudApply(merged.value,lifecycleContext)"],
  ["myshiftCloudSyncNowCore","myshiftCloudApply(remote,context)"],
  ["myshiftCloudCheckRemoteCore","myshiftCloudApply(row.data,context)"],
  ["myshiftCloudResolveCore","myshiftCloudApply(latest.data.data,context)"]
 ]){
  const fnStart=source.indexOf("async function "+name+"(");
  const fnEnd=source.indexOf("\nasync function ",fnStart+10);
  assert.ok(source.slice(fnStart,fnEnd<0?undefined:fnEnd).includes(needle),name+" must pass its lifecycle context to cloud apply");
 }
});


test("prepared copy fails closed until every SAJÁT owner-scoped data path is verified",()=>{
 const start=source.indexOf("async executePreparedCopy()");
 const end=source.indexOf("\nconst myshiftCloudPendingWaits",start);
 const body=source.slice(start,end);
 assert.ok(start>=0&&end>start);
 const guard=body.indexOf("ownerTargetNames");
 const readiness=body.indexOf("window.MYSHIFT_SAJAT_OWNER_DATA_PATHS");
 const ownerRecheck=body.indexOf('localStorage.getItem("myshift_job_file_legacy_owner_v1")!==userId');
 const copy=body.indexOf("copyIndexedDBTargets(");
 assert.ok(guard>=0&&ownerRecheck>=0&&readiness>guard&&copy>readiness&&copy>ownerRecheck);
 assert.match(body,/getReadiness\(userId\)/);
 assert.match(body,/pathReadiness\.ownerId!==userId/);
 for(const path of ["works","drives","projects","settings","garageVehicles","cloudBaseline","ownerMarker","autoBackups","jobFiles","driveActiveSession","reminders","milestones","legacyArchiveCapture"]){
  assert.ok(body.includes('"'+path+'"'),"missing owner data path gate: "+path);
 }
 assert.match(body,/owner-data-paths-not-ready/);
 assert.match(body,/A régi adattár és a szinkron változatlanul aktív marad; másolás nem történt/);
});

test("SAJÁT owner readiness validates persisted business data and owner-only state, not just function presence",()=>{
 const start=source.indexOf("window.MYSHIFT_SAJAT_OWNER_DATA_PATHS=Object.freeze({");
 const end=source.indexOf("\nfunction myshiftJobFileRequireCurrent",start);
 const body=source.slice(start,end);
 assert.ok(start>=0&&end>start);
 assert.match(body,/route\.storage\.getItem\("personal_snapshot_v1"\)/);
 assert.match(body,/MYSHIFT_SYNC_ENGINE\.validateSnapshot\(snapshot\)/);
 assert.match(body,/myshiftCloudCanonical\(snapshot\)/);
 assert.match(body,/myshiftCloudCanonical\(liveSnapshot\)/);
 assert.match(body,/route\.storage\.getItem\("cloud_baseline_v1"\)/);
 assert.match(body,/route\.storage\.getItem\("drive_active_session_v1"\)/);
 assert.match(body,/route\.storage\.getItem\("lastReminderDate"\)/);
 assert.match(body,/route\.storage\.getItem\("unlockedWorkhourMilestones"\)/);
 assert.match(body,/checks:Object\.freeze\(checks\)/);
 assert.match(body,/const preparedPlanVerified=ownerMatches&&prepared\?\.ownerUserId===ownerId/);
 assert.match(body,/preparedPlan\?\.ownerUserId===ownerId/);
 assert.match(body,/preparedPlan\.archiveId===prepared\.archiveId/);
 assert.match(body,/preparedPlan\.protectionGeneration===prepared\.protectionGeneration/);
 assert.match(body,/preparedPlan\.databases\[0\]\?\.sourceName==="myshift_auto_backups_v1"/);
 assert.match(body,/preparedPlan\.databases\[0\]\?\.storeName==="snapshots"/);
 assert.match(body,/preparedPlan\.databases\[1\]\?\.sourceName==="myshift_job_file_v1"/);
 assert.match(body,/preparedPlan\.databases\[1\]\?\.storeName==="files"/);
 assert.match(body,/preparedPlan\.databases\[0\]\?\.targetName===MYSHIFT_AUTO_BACKUP_DB_PREFIX/);
 assert.match(body,/preparedPlan\.databases\[1\]\?\.targetName===MYSHIFT_JOBFILE_DB_PREFIX/);
 assert.match(body,/prepared\.mergePlan\?\.ok===true/);
 assert.match(body,/preparedPlan\.code==="indexeddb-copy-plan-ready"/);
 assert.match(body,/legacyFallbackAllowed:false/);
 assert.match(body,/preparedPlanVerified&&MYSHIFT_AUTO_BACKUP_DB_PREFIX/);
 assert.match(body,/preparedPlanVerified&&MYSHIFT_JOBFILE_DB_PREFIX/);
 assert.match(body,/preparedPlan\?\.readOnly===true/);
 assert.match(body,/preparedPlan\.executesMigration===false/);
 assert.match(body,/preparedPlan\.code==="existing-target-merge-preflight-ready"/);
 assert.match(body,/preparedPlan\.code==="indexeddb-copy-plan-ready"/);

 assert.doesNotMatch(body,/route\.storage\.setItem|route\.storage\.writeBatch|localStorage\.setItem|localStorage\.removeItem/);
});

test("SAJÁT owner readiness executes read-only snapshot and migration-plan checks",()=>{
 const start=source.indexOf("window.MYSHIFT_SAJAT_OWNER_DATA_PATHS=Object.freeze({");
 const end=source.indexOf("\nfunction myshiftJobFileRequireCurrent",start);
 const readinessSource=source.slice(start,end);
 const ownerId="readiness-owner";
 const snapshot={app:"MYSHIFT",works:[],drives:[],projects:[],settings:{},garageVehicles:[]};
 const values={personal_snapshot_v1:JSON.stringify(snapshot)};
 const storage={
  getItem(key){return Object.prototype.hasOwnProperty.call(values,key)?values[key]:null;},
  listKeys(){return Object.keys(values);}
 };
 const route={ok:true,ownerId,storage,isCurrent:()=>true};
 const makeContext=overrides=>{
  const context={
   window:{MYSHIFT_SAJAT_OWNER_SESSION:{getState:()=>({ready:true,ownerId,storage}),captureLegacySnapshot(){return {ok:true};}}},
   myshiftCloudResolveOwnerRoute:()=>route,
   myshiftCloudUser:{id:ownerId},
   myshiftCloudOwnerKey:"owner-marker",
   localStorage:{getItem:key=>key==="owner-marker"?ownerId:null},
   myshiftCloudSnapshot:()=>snapshot,
   myshiftCloudCanonical:value=>value,
   myshiftCloudBaseline:null,
   myshiftCloudLoadBaseline:()=>null,
   myshiftCloudSetBaseline(){},
   MYSHIFT_AUTO_BACKUP_DB_PREFIX:"myshift_sajat_auto_backups_v1:",
   MYSHIFT_JOBFILE_DB_PREFIX:"myshift_sajat_job_file_v1:",
   myshiftAutoBackupOpen(){},
   myshiftJobFileOpen(){},
   myshiftCloudPersistOwnerSnapshot(){},
   myshiftCloudReadOwnerValue(){},
   myshiftCloudWriteOwnerValue(){},
   myshiftCloudCaptureLegacyOwnerStorage(){},
   persist(){},
   driveGpsSession:null,
   lastReminderDate:"",
   myshiftPreparedMigration:{
    ownerUserId:ownerId,archiveId:"archive-readiness",protectionGeneration:7,
    strategy:"create-new-targets",mergePlan:null,
    plan:{ownerUserId:ownerId,archiveId:"archive-readiness",protectionGeneration:7,readOnly:true,executesMigration:false,code:"indexeddb-copy-plan-ready",databases:[
     {sourceName:"myshift_auto_backups_v1",storeName:"snapshots",targetName:"myshift_sajat_auto_backups_v1:"+encodeURIComponent(ownerId)},
     {sourceName:"myshift_job_file_v1",storeName:"files",targetName:"myshift_sajat_job_file_v1:"+encodeURIComponent(ownerId)}
    ]}
   },
   Object,encodeURIComponent
  };
  context.window.MYSHIFT_SYNC_ENGINE={validateSnapshot:value=>({ok:!!value&&value.app==="MYSHIFT"})};
  return Object.assign(context,overrides||{});
 };
 const context=makeContext();
 vm.runInNewContext(readinessSource,context);
 const ready=context.window.MYSHIFT_SAJAT_OWNER_DATA_PATHS.getReadiness(ownerId);
 assert.equal(ready.ready,true,JSON.stringify(ready.checks));
 assert.equal(ready.paths.length,13);
 assert.equal(ready.readOnly,true);
 assert.equal(ready.legacyFallbackAllowed,false);
 assert.equal(Object.values(ready.checks).every(Boolean),true);

 const existingTargetMerge=makeContext();
 existingTargetMerge.myshiftPreparedMigration={
  ...existingTargetMerge.myshiftPreparedMigration,
  strategy:"merge-existing-targets",
  mergePlan:{ok:true,code:"existing-target-merge-preflight-ready"},
  plan:{...existingTargetMerge.myshiftPreparedMigration.plan,code:"existing-target-merge-preflight-ready"}
 };
 vm.runInNewContext(readinessSource,existingTargetMerge);
 const mergeReadiness=existingTargetMerge.window.MYSHIFT_SAJAT_OWNER_DATA_PATHS.getReadiness(ownerId);
 assert.equal(mergeReadiness.ready,true,JSON.stringify(mergeReadiness.checks));

 const rejectedMerge=makeContext();
 rejectedMerge.myshiftPreparedMigration={
  ...rejectedMerge.myshiftPreparedMigration,
  strategy:"merge-existing-targets",
  mergePlan:{ok:false,code:"existing-target-merge-conflict"},
  plan:{...rejectedMerge.myshiftPreparedMigration.plan,code:"existing-target-merge-conflict"}
 };
 vm.runInNewContext(readinessSource,rejectedMerge);
 const rejectedMergeReadiness=rejectedMerge.window.MYSHIFT_SAJAT_OWNER_DATA_PATHS.getReadiness(ownerId);
 assert.equal(rejectedMergeReadiness.ready,false);
 assert.equal(rejectedMergeReadiness.checks.autoBackups,false);
 assert.equal(rejectedMergeReadiness.checks.jobFiles,false);

 const mismatchedSnapshot=makeContext({myshiftCloudSnapshot:()=>({...snapshot,works:[{date:"2026-12-10"}]})});
 vm.runInNewContext(readinessSource,mismatchedSnapshot);
 const staleData=mismatchedSnapshot.window.MYSHIFT_SAJAT_OWNER_DATA_PATHS.getReadiness(ownerId);
 assert.equal(staleData.ready,false);
 assert.equal(staleData.checks.works,false);
 assert.equal(staleData.checks.drives,false);

 const wrongTarget=makeContext();
 wrongTarget.myshiftPreparedMigration.plan.databases[1].targetName="shared-job-file";
 vm.runInNewContext(readinessSource,wrongTarget);
 const wrongPlan=wrongTarget.window.MYSHIFT_SAJAT_OWNER_DATA_PATHS.getReadiness(ownerId);
 assert.equal(wrongPlan.ready,false);
 assert.equal(wrongPlan.checks.autoBackups,false);
 assert.equal(wrongPlan.checks.jobFiles,false);
 assert.equal(wrongPlan.checks.legacyArchiveCapture,false);

 const staleArchive=makeContext();
 staleArchive.myshiftPreparedMigration.plan.archiveId="another-archive";
 vm.runInNewContext(readinessSource,staleArchive);
 const staleArchiveReadiness=staleArchive.window.MYSHIFT_SAJAT_OWNER_DATA_PATHS.getReadiness(ownerId);
 assert.equal(staleArchiveReadiness.ready,false);
 assert.equal(staleArchiveReadiness.checks.autoBackups,false);

 const staleProtection=makeContext();
 staleProtection.myshiftPreparedMigration.plan.protectionGeneration=6;
 vm.runInNewContext(readinessSource,staleProtection);
 const staleProtectionReadiness=staleProtection.window.MYSHIFT_SAJAT_OWNER_DATA_PATHS.getReadiness(ownerId);
 assert.equal(staleProtectionReadiness.ready,false);
 assert.equal(staleProtectionReadiness.checks.jobFiles,false);
});

test("automatic backup IndexedDB open aborts upgrades and closes connections after owner change",async()=>{
 const start=source.indexOf("function myshiftAutoBackupOpen(){");
 const end=source.indexOf("\nfunction myshiftAutoBackupCapture",start);
 const functionSource=source.slice(start,end);
 assert.ok(start>=0&&end>start);
 const makeRuntime=()=>{
  let current=true,aborted=false,created=false,closed=false;
  const db={objectStoreNames:{contains:()=>false},createObjectStore(){created=true;},close(){closed=true;}};
  const request={result:db,error:new Error("aborted")};
  const context={
   window:{indexedDB:{}},indexedDB:{open(){return request;}},
   myshiftCloudResolveOwnerRoute:()=>({ownerId:"backup-owner",isCurrent:()=>current}),
   myshiftCloudUser:{id:"backup-owner"},
   MYSHIFT_AUTO_BACKUP_DB_PREFIX:"myshift_sajat_auto_backups_v1:",
   Promise,Error,encodeURIComponent
  };
  vm.runInNewContext(functionSource,context);
  return {context,request,db,setCurrent(value){current=value;},state:()=>({aborted,created,closed}),markAbort(){aborted=true;}};
 };
 const staleOpen=makeRuntime();
 const stalePromise=staleOpen.context.myshiftAutoBackupOpen();
 staleOpen.setCurrent(false);
 staleOpen.request.onsuccess();
 await assert.rejects(stalePromise,/munkamenet.*megváltozott/i);
 assert.equal(staleOpen.state().closed,true);

 const staleUpgrade=makeRuntime();
 const upgradePromise=staleUpgrade.context.myshiftAutoBackupOpen();
 staleUpgrade.setCurrent(false);
 staleUpgrade.request.onupgradeneeded({target:{transaction:{abort(){staleUpgrade.markAbort();}}}});
 assert.equal(staleUpgrade.state().aborted,true);
 assert.equal(staleUpgrade.state().created,false);
 staleUpgrade.request.onerror();
 await assert.rejects(upgradePromise,/aborted/);

 const currentOpen=makeRuntime();
 const currentPromise=currentOpen.context.myshiftAutoBackupOpen();
 currentOpen.request.onsuccess();
 assert.equal(await currentPromise,currentOpen.db);
 assert.equal(currentOpen.state().closed,false);
});

test("JOB FILE IndexedDB upgrades abort when the captured owner session becomes stale",async()=>{
 const start=source.indexOf("async function myshiftJobFileOpen(){");
 const end=source.indexOf("\nfunction myshiftJobFileRequireCurrent",start);
 const functionSource=source.slice(start,end);
 assert.ok(start>=0&&end>start);
 const makeRuntime=()=>{
  let current=true,aborted=false,created=false,closed=false;
  const db={objectStoreNames:{contains:()=>false},createObjectStore(){created=true;},close(){closed=true;}};
  const request={result:db,error:new Error("aborted")};
  const context={
   window:{indexedDB:{}},indexedDB:{open(){return request;}},
   myshiftCloudResolveOwnerRoute:()=>({ownerId:"job-owner",isCurrent:()=>current}),
   myshiftCloudUser:{id:"job-owner"},
   localStorage:{getItem:key=>key==="myshift_job_file_legacy_owner_v1"?"job-owner":key==="owner-marker"?"job-owner":null},
   myshiftCloudOwnerKey:"owner-marker",
   MYSHIFT_JOBFILE_LEGACY_DB:"myshift_job_file_v1",
   MYSHIFT_JOBFILE_DB_PREFIX:"myshift_sajat_job_file_v1:",
   myshiftJobFileRouteByDatabase:new WeakMap(),
   Promise,Error,encodeURIComponent
  };
  vm.runInNewContext(functionSource,context);
  return {context,request,db,setCurrent(value){current=value;},state:()=>({aborted,created,closed}),markAbort(){aborted=true;}};
 };
 const staleUpgrade=makeRuntime();
 const upgradePromise=staleUpgrade.context.myshiftJobFileOpen();
 staleUpgrade.setCurrent(false);
 staleUpgrade.request.onupgradeneeded({target:{transaction:{abort(){staleUpgrade.markAbort();}}}});
 assert.equal(staleUpgrade.state().aborted,true);
 assert.equal(staleUpgrade.state().created,false);
 staleUpgrade.request.onerror();
 await assert.rejects(upgradePromise,/aborted/);

 const staleSuccess=makeRuntime();
 const successPromise=staleSuccess.context.myshiftJobFileOpen();
 staleSuccess.setCurrent(false);
 staleSuccess.request.onsuccess();
 await assert.rejects(successPromise,/munkamenet.*megváltozott/i);
 assert.equal(staleSuccess.state().closed,true);
});

test("JOB FILE switches to owner-scoped storage only after target-verified copy and refuses missing targets",()=>{
 const executeStart=source.indexOf("async executePreparedCopy()");
 const executeEnd=source.indexOf("\nconst myshiftCloudPendingWaits",executeStart);
 const execute=source.slice(executeStart,executeEnd);
 const routeStart=source.indexOf("async function myshiftJobFileOpen()");
 const routeEnd=source.indexOf("\nfunction myshiftJobFileRequireCurrent",routeStart);
 const route=source.slice(routeStart,routeEnd);
 assert.ok(executeStart>=0&&executeEnd>executeStart);
 assert.ok(routeStart>=0&&routeEnd>routeStart);
 assert.ok(execute.indexOf("copyIndexedDBTargets(")<execute.indexOf('owner-scoped-v1:"+userId'));
 assert.ok(execute.indexOf("indexedDB.databases()")<execute.indexOf('owner-scoped-v1:"+userId'));
 assert.match(route,/owner-scoped-v1:\"\+route\.ownerId/);
 assert.match(route,/await indexedDB\.databases\(\)/);
 assert.match(route,/Az átállított JOB FILE céladatbázis hiányzik/);
});


test("owner copy advances through guarded lifecycle phases before activation and sync resume",()=>{
 const copy=source.indexOf("async executePreparedCopy()");
 const readiness=source.indexOf("window.MYSHIFT_SAJAT_OWNER_DATA_PATHS",copy);
 const begin=source.indexOf("myshiftCloudLifecycle.beginCopy()",copy);
 const engine=source.indexOf("copyIndexedDBTargets(indexedDB",begin);
 assert.ok(readiness>copy&&begin>readiness,"owner data paths must be verified before quiescing/copying");
 const verify=source.indexOf("myshiftCloudLifecycle.requireVerification()",engine);
 const marker=source.indexOf('localStorage.setItem("myshift_job_file_legacy_owner_v1",jobFileOwnerMarker)',verify);
 const activate=source.indexOf("myshiftCloudLifecycle.activateNewNamespace",marker);
 const resume=source.indexOf("myshiftCloudSyncNow()",activate);
 assert.ok(copy>=0&&begin>copy&&engine>begin&&verify>engine&&marker>verify&&activate>marker&&resume>activate);
 assert.ok(source.includes("cloudSyncQuiesced:protection.quiesceComplete===true&&protection.syncAllowed===false"));
});

test("IndexedDB copy requires a separate explicit confirmation after the read-only preflight",()=>{
 const inspectStart=panelSource.indexOf('button.addEventListener("click"');
 const prepareStart=panelSource.indexOf('prepareButton.addEventListener("click"');
 const executeStart=panelSource.indexOf('executeButton.addEventListener("click"');
 assert.ok(inspectStart>=0&&prepareStart>inspectStart&&executeStart>prepareStart);
 const inspectBody=panelSource.slice(inspectStart,prepareStart);
 const prepareBody=panelSource.slice(prepareStart,executeStart);
 const executeBody=panelSource.slice(executeStart);
 assert.doesNotMatch(inspectBody,/createArchiveAndReadOnlyPlan|executePreparedCopy|copyIndexedDBTargets/);
 assert.ok(prepareBody.indexOf("window.confirm")>=0);
 assert.ok(prepareBody.indexOf("window.confirm")<prepareBody.indexOf("await preparation.createArchiveAndReadOnlyPlan()"));
 assert.ok(executeBody.indexOf("window.confirm")>=0);
 assert.ok(executeBody.indexOf("window.confirm")<executeBody.indexOf("await preparation.executePreparedCopy()"));
 assert.match(executeBody,/FIGYELEM: létrejön a két SAJÁT IndexedDB-céladatbázis/);
});


test("automatic IndexedDB backups are tracked writes and must drain before migration quiescence",()=>{
 const start=source.indexOf("async function myshiftAutoBackupSave(backup)");
 const end=source.indexOf("\nasync function exportLatestAutoBackup()",start);
 assert.ok(start>=0&&end>start);
 const wrapper=source.slice(start,end);
 assert.match(wrapper,/myshiftCloudLifecycle\.run\("write",route\.ownerId/);
 assert.match(wrapper,/myshiftAutoBackupSaveCore\(backup,route,context\)/);
 const coreStart=wrapper.indexOf("async function myshiftAutoBackupSaveCore(");
 assert.ok(coreStart>=0);
 const core=wrapper.slice(coreStart);
 assert.match(core,/lifecycleContext\?\.isCurrent\(\)===true/);
 assert.match(core,/if\(!isCurrent\(\)\)return false;/);
 assert.match(core,/if\(!isCurrent\(\)\)\{try\{tx\.abort\(\);\}catch\(_\)\{\}return;/);
});


test("legacy owner-scoped key capture is connected to every authenticated SAJÁT entry path",()=>{
 const helperStart=source.indexOf("async function myshiftCloudCaptureLegacyOwnerStorage(userId)");
 const helperEnd=source.indexOf("\nfunction myshiftCloudSnapshot()",helperStart);
 assert.ok(helperStart>=0&&helperEnd>helperStart);
 const helper=source.slice(helperStart,helperEnd);
 assert.match(helper,/MYSHIFT_SAJAT_OWNER_SESSION/);
 assert.match(helper,/myshiftCloudLifecycle\.run\("write",userId/);
 assert.match(helper,/sessionApi\.captureLegacySnapshot\(\)/);
 assert.match(helper,/context\.isCurrent\(\)/);
 assert.match(source,/async function myshiftCloudClaimLegacy\(\)[\s\S]*?await myshiftCloudCaptureLegacyOwnerStorage\(userId\)/);
 assert.match(source,/async function myshiftCloudSignIn\(\)[\s\S]*?await myshiftCloudCaptureLegacyOwnerStorage\(userId\)/);
 assert.match(source,/async function myshiftCloudSignUp\(\)[\s\S]*?await myshiftCloudCaptureLegacyOwnerStorage\(userId\)/);
 assert.match(source,/myshiftCloudPrepareLifecycleSession\(nextUserId\)\.then\(async ok=>[\s\S]*?await myshiftCloudCaptureLegacyOwnerStorage\(nextUserId\)/);
 assert.match(source,/myshiftCloudPrepareLifecycleSession\(session\.user\.id\)[\s\S]*?await myshiftCloudCaptureLegacyOwnerStorage\(session\.user\.id\)/);
});


test("prepared owner-scoped copy awaits post-activation cloud sync and reports its outcome",()=>{
 const start=source.indexOf("async executePreparedCopy()");
 const end=source.indexOf("\nconst myshiftCloudPendingWaits",start);
 const body=source.slice(start,end);
 const activation=body.indexOf("myshiftCloudLifecycle.activateNewNamespace");
 const sync=body.indexOf("await myshiftCloudSyncNow()",activation);
 const result=body.indexOf("return Object.freeze({...result,strategy:prepared.strategy,cloudSyncStatus})",sync);
 assert.ok(activation>=0&&sync>activation&&result>sync);
 assert.match(body,/const syncResult=await myshiftCloudSyncNow\(\)/);
 assert.match(body,/cloudSyncStatus=syncResult\?\.status==="synchronized"\?"synchronized":syncResult\?\.status==="conflict-review-required"\?"conflict-review-required":"retry-required"/);
 assert.match(body,/syncState\.state!=="new-namespace-active"/);
 assert.match(body,/copyPhaseEntered&&\["copying","verification-required"\]\.includes\(state\.state\)/);
 assert.match(body,/myshiftCloudLifecycle\.requireRecovery\(\)/);
 assert.match(body,/!copyPhaseEntered&&state\.state==="quiesced"/);
 assert.match(body,/myshiftCloudLifecycle\.abortQuiesce\(\)/);
});


test("legacy IndexedDB ownership claim requires explicit consent and a verified raw archive before tagging records",()=>{
 assert.match(source,/async function myshiftCloudClaimLegacyIndexedDBSources\(userId(?:,options)?\)/);
 const start=source.indexOf("async function myshiftCloudClaimLegacyIndexedDBSources(userId,options)");
 const end=source.indexOf("\nasync function myshiftCloudClaimLegacy()",start);
 const body=source.slice(start,end);
 const consent=body.indexOf("window.confirm(");
 const archive=body.indexOf("archiveOwnerSources(");
 const persist=body.indexOf('indexedDB.open("myshift_auto_backups_v1",1)');
 const marker=body.indexOf('localStorage.setItem(markerKey,userId)');
 assert.ok(consent>=0&&archive>consent&&persist>archive&&marker>persist);
 assert.match(body,/ownerId&&row\.ownerId!==userId/);
 assert.match(body,/row\.ownerId!==userId\)store\.put/);
 assert.match(body,/owner-archive-persisted-and-verified/);
 assert.match(body,/waitForQuiescence\(10000\)/);
});

test("legacy JOB FILE marker is not replaced with an unowned sentinel during explicit claim",()=>{
 const start=source.indexOf("async function myshiftCloudClaimLegacy()");
 const end=source.indexOf("\nasync function myshiftCloudArchiveAndSwitch()",start);
 const body=source.slice(start,end);
 assert.ok(start>=0&&end>start);
 assert.match(body,/await myshiftCloudClaimLegacyIndexedDBSources\(userId\)/);
 assert.doesNotMatch(body,/setItem\("myshift_job_file_legacy_owner_v1","__unowned__"\)/);
});


test("migration preparation can explicitly claim unverified legacy IndexedDB ownership without resuming sync",()=>{
 const start=source.indexOf("async createArchiveAndReadOnlyPlan()");
 const end=source.indexOf("async executePreparedCopy()",start);
 const body=source.slice(start,end);
 assert.match(body,/sourceOwnership\.code==="legacy-backup-owner-unverified"\|\|sourceOwnership\.code==="legacy-job-file-owner-mismatch"/);
 assert.match(body,/myshiftCloudClaimLegacyIndexedDBSources\(userId,\{keepQuiesced:true\}\)/);
 assert.match(body,/legacyBackups=await window\.MYSHIFT_INDEXEDDB_MIGRATION\.readDatabaseRecords/);
 const claimStart=source.indexOf("async function myshiftCloudClaimLegacyIndexedDBSources(userId,options)");
 const claimEnd=source.indexOf("async function myshiftCloudClaimLegacy()",claimStart);
 const claim=source.slice(claimStart,claimEnd);
 assert.match(claim,/if\(!keepQuiesced&&state\.state==="quiesced"/);
});


test("migration receives an explicit cloud-sync result instead of inferring success from stale globals",()=>{
 assert.doesNotMatch(source,/async async function/);
 assert.match(source,/async function myshiftCloudSyncNowCore\(context\)/);
 assert.match(source,/return Object\.freeze\(\{status:"synchronized",code:"remote-matches-local"\}\)/);
 assert.match(source,/return Object\.freeze\(\{status:"synchronized",code:"remote-applied"\}\)/);
 assert.match(source,/status:"conflict-review-required"/);
 assert.match(source,/status:"retry-required",code:"sync-error"/);
 const migrationStart=source.indexOf("async executePreparedCopy()");
 const migrationEnd=source.indexOf("\n }\n});",migrationStart);
 const migration=source.slice(migrationStart,migrationEnd);
 assert.match(migration,/const syncResult=await myshiftCloudSyncNow\(\)/);
 assert.match(migration,/syncResult\?\.status==="synchronized"/);
});

test("cloud upload reports verified write, conflict, and stale-session outcomes to its caller",()=>{
 const start=source.indexOf("async function myshiftCloudUploadCore(");
 const end=source.indexOf("\nfunction myshiftCloudEnsureLifecycleSession",start);
 const upload=source.slice(start,end);
 assert.match(upload,/status:"synchronized",code:"remote-write-verified"/);
 assert.match(upload,/status:"conflict-review-required"/);
 assert.match(upload,/status:"retry-required",code:"stale-after-write"/);
 assert.match(source,/return result\.value\|\|Object\.freeze\(\{status:"retry-required",code:"upload-returned-no-result"\}\)/);
});


test("SAJÁT inline application scripts are syntactically valid JavaScript",()=>{
 const scripts=[...source.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(match=>match[1]).filter(code=>code.trim());
 assert.ok(scripts.length>0);
 scripts.forEach((code,index)=>{try{new vm.Script(code,{filename:"sajat-inline-"+index+".js"});}catch(error){const match=String(error.stack||"").match(/sajat-inline-\\d+\\.js:(\\d+)/);const line=match?Number(match[1]):0;const excerpt=line?code.split("\n").slice(Math.max(0,line-3),line+2).join("\n"):"";throw new Error("Inline script "+index+" syntax error: "+error.message+" at line "+line+"; "+excerpt+"; stack="+error.stack);}});
});

test("cloud conflict resolution re-reads the latest row and preserves changed or failed conflicts",()=>{
 const start=source.indexOf("async function myshiftCloudResolveCore(choice,context,userId)");
 const end=source.indexOf("\nasync function myshiftCloudResolve(choice)",start);
 const body=source.slice(start,end);
 assert.ok(start>=0&&end>start);
 assert.match(body,/readRemote\(myshiftSupabase,userId\)/);
 assert.match(body,/myshiftCloudEqual\(latest\.data\.data,pending\)/);
 assert.match(body,/A felhőadat a döntés közben ismét megváltozott/);
 assert.match(body,/upload\?\.status!=="synchronized"/);
 assert.match(body,/myshiftCloudPending=null/);
 assert.doesNotMatch(body,/readRemoteVersion/);
});

test("cloud first-adoption checks contain no account-specific date exceptions",()=>{
 const start=source.indexOf("function myshiftCloudRemoteAdoptionBlocker(remote)");
 const end=source.indexOf("\nfunction ",start+10);
 const body=source.slice(start,end);
 assert.ok(start>=0&&end>start);
 assert.doesNotMatch(body,/2026-12-01|2026-12-02|expectedLocal|exactLocalTestEntries/);
 assert.match(body,/myshiftCloudArrayDiff/);
});


test("cloud first sync treats an existing owner-scoped snapshot as local data",()=>{
 const start=source.indexOf("function myshiftCloudHasLocalData()");
 const end=source.indexOf("\nfunction ",start+10);
 const body=source.slice(start,end);
 assert.ok(start>=0&&end>start);
 assert.match(body,/route\.storage\.getItem\("personal_snapshot_v1"\)!==null/);
 assert.match(body,/storedKeys\.push\("personal_snapshot_v1"\)/);
 assert.match(body,/hasLocalData\(\{works,drives,projects,garageVehicles,personalNotifications,storedKeys\}\)/);
});

test("SAJÁT owner data path readiness is bound to the active authenticated storage route",()=>{
 const start=source.indexOf("window.MYSHIFT_SAJAT_OWNER_DATA_PATHS=Object.freeze({");
 const end=source.indexOf("\nfunction myshiftJobFileRequireCurrent",start);
 const body=source.slice(start,end);
 assert.ok(start>=0&&end>start);
 assert.match(body,/route\.isCurrent\(\)/);
 assert.match(body,/sessionState\.storage===route\.storage/);
 assert.match(body,/localStorage\.getItem\(myshiftCloudOwnerKey\)===ownerId/);
 for(const path of ["works","drives","projects","settings","garageVehicles","cloudBaseline","ownerMarker","autoBackups","jobFiles","driveActiveSession","reminders","milestones","legacyArchiveCapture"]){
  assert.ok(body.includes(path+":"),"missing readiness proof: "+path);
 }
 assert.match(body,/legacyFallbackAllowed:false/);
});


test("fresh-start checks for an existing valid cloud workspace before any empty bootstrap or upload",()=>{
 const start=source.indexOf("async function myshiftCloudEnsureFreshStart(userId)");
 const end=source.indexOf("\nasync function myshiftCloudSyncNow(){",start);
 const body=source.slice(start,end);
 assert.ok(start>=0&&end>start);
 const remoteRead=body.indexOf("readRemote(myshiftSupabase,userId)");
 const readyReset=body.indexOf("myshiftCloudReady=false");
 const clearMemory=body.indexOf("myshiftCloudClearInMemoryPersonalData()");
 const emptyUpload=body.indexOf("myshiftCloudUploadCore(true,");
 assert.ok(remoteRead>=0&&remoteRead<readyReset&&remoteRead<clearMemory&&remoteRead<emptyUpload);
 assert.match(body,/remoteCheck\.data\?\.data/);
 assert.match(body,/validateSnapshot\(remoteCheck\.data\.data\)/);
 assert.match(body,/code:"remote-workspace-exists"/);
 assert.match(body,/code:"fresh-start-remote-check-failed"/);
 assert.match(body,/code:"fresh-start-remote-snapshot-invalid"/);
});

test("fresh-start bootstrap preserves existing local data and backup databases",()=>{
 const start=source.indexOf("async function myshiftCloudEnsureFreshStart(userId)");
 const end=source.indexOf("\nasync function myshiftCloudSyncNow(){",start);
 assert.ok(start>=0&&end>start,"fresh-start coordinator must exist before the pull wrapper");
 const reset=source.slice(start,end);
 assert.match(reset,/route\.storage\.listKeys\(\)/);
 assert.match(reset,/myshiftCloudCancelPending\(\)/);
 assert.match(reset,/myshiftCloudLifecycle\.waitForIdle\(10000\)/);
 assert.match(reset,/unexpectedOwnerKeys/);
 assert.match(reset,/existingSnapshot/);
 assert.match(reset,/A meglévő személyes pillanatkép adatokat tartalmaz/);
 assert.doesNotMatch(reset,/route\.storage\.removeItem\(key\)/);
 assert.doesNotMatch(reset,/myshiftCloudClearFreshOwnerStore\(/);
 assert.match(reset,/myshiftCloudPersistOwnerSnapshotCore\(\{includeDriveActive:true,driveActiveValue:null\}\)/);
 assert.match(reset,/myshiftCloudUploadCore\(true,/);
 assert.match(reset,/route\.storage\.setItem\("fresh_start_v1","complete"\)/);
 const pull=source.slice(end,source.indexOf("\nasync function myshiftCloudCheckRemoteCore",end));
 assert.ok(pull.indexOf("myshiftCloudEnsureFreshStart(userId)")<pull.indexOf("myshiftCloudSyncNowCore(context)"));
 assert.match(source,/function myshiftCloudHydrateLegacyForOwner\(userId,\{claimUnowned=false\}=\{\}\)\{[\s\S]*?fresh_start_v1/);
 assert.match(source,/legacy_capture_allowed_v1/);
});

test("legacy IndexedDB migration cannot reintroduce records after the fresh-start marker is complete",()=>{
 const preparation=source.slice(source.indexOf("async createArchiveAndReadOnlyPlan()"),source.indexOf("\n async executePreparedCopy()"));
 const execution=source.slice(source.indexOf("async executePreparedCopy()"),source.indexOf("\nconst myshiftCloudPendingWaits"));
 assert.match(preparation,/fresh_start_v1/);
 assert.match(preparation,/régi adatok visszamigrálása le van tiltva/);
 assert.match(execution,/fresh_start_v1/);
 assert.match(execution,/régi adatok visszamigrálása le van tiltva/);
});


test("pending fresh-start does not suppress hydration of an existing owner snapshot",()=>{
 const hydrateStart=source.indexOf("function myshiftCloudHydrateLegacyForOwner(");
 const hydrateEnd=source.indexOf("\nasync function myshiftCloudCaptureLegacyOwnerStorage",hydrateStart);
 const hydrate=source.slice(hydrateStart,hydrateEnd);
 assert.ok(hydrateStart>=0&&hydrateEnd>hydrateStart);
 const pendingGuard=hydrate.slice(0,hydrate.indexOf("const route="));
 assert.match(pendingGuard,/fresh_start_v1"\)!=="complete"&&freshRoute\.storage\.getItem\("personal_snapshot_v1"\)===null/);
 assert.ok(pendingGuard.includes('code:"fresh-start-pending"'));
 assert.ok(hydrate.includes('code:"owner-scoped-data-loaded"'));
});

test("fresh-start marker prevents fallback to legacy localStorage when owner values or snapshot are missing",()=>{
 const readStart=source.indexOf("function myshiftCloudReadOwnerValueCore(");
 const readEnd=source.indexOf("\nfunction myshiftCloudWriteOwnerValueCore(",readStart);
 const read=source.slice(readStart,readEnd);
 assert.match(read,/fresh_start_v1/);
 assert.ok(read.indexOf('getItem("fresh_start_v1")==="complete"')<read.indexOf("localStorage.getItem(legacyKey)"));
 const hydrateStart=source.indexOf("function myshiftCloudHydrateLegacyForOwner(");
 const hydrateEnd=source.indexOf("\nasync function myshiftCloudCaptureLegacyOwnerStorage",hydrateStart);
 const hydrate=source.slice(hydrateStart,hydrateEnd);
 assert.match(hydrate,/fresh-start-owner-snapshot-missing/);
});


test("owner-scoped local snapshots remain writable while remote cloud sync is not ready",()=>{
 const guardStart=source.indexOf("function myshiftCloudCanWriteLocalState()");
 const guardEnd=source.indexOf("\nfunction myshiftCloudBlockUnownedLocalWrite",guardStart);
 const guard=source.slice(guardStart,guardEnd);
 assert.ok(guardStart>=0&&guardEnd>guardStart);
 assert.match(guard,/route\.ownerId!==myshiftCloudUser\?\.id/);
 assert.match(guard,/localStorage\.getItem\(myshiftCloudOwnerKey\)===route\.ownerId/);
 assert.doesNotMatch(guard,/myshiftCloudReady!==true/);
 const persistStart=source.indexOf("function persist()");
 const persistEnd=source.indexOf("\nfunction monthEntries",persistStart);
 const persist=source.slice(persistStart,persistEnd);
 assert.match(persist,/const ownerSave=myshiftCloudPersistOwnerSnapshot\(\)/);
 assert.match(persist,/return ownerSave/);
 assert.match(persist,/myshiftCloudSchedule\(\)/);
});

test("daily work save reports success only after owner snapshot persistence is verified",()=>{
 const start=source.indexOf("function saveWork()");
 const end=source.indexOf("\nfunction deleteWork",start);
 const body=source.slice(start,end);
 assert.ok(start>=0&&end>start);
 assert.match(body,/const saveResult=persist\(\)/);
 assert.match(body,/if\(!saveResult\?\.ok\)\{works=previousWorks;settings=previousSettings;renderAll\(\);myshiftCloudBlockUnownedLocalWrite\(\);return;\}/);
 assert.ok(body.indexOf("saveResult?.ok")<body.indexOf('showSaveFeedback("Napi bejegyzés elmentve")'));
});

test("SAJÁT signup confirmation UI matches the configured Supabase email-link template",()=>{
 assert.match(source,/Megerősítő e-mail újraküldése/);
 assert.match(source,/Confirm email address/);
 assert.doesNotMatch(source,/E-mail megerősítő kód|Kód ellenőrzése|Új megerősítő kód küldése/);
 assert.match(source,/auth\.resend\(\{type:"signup",email,options:\{emailRedirectTo:/);
 assert.match(source,/signUp\(email,password,\{emailRedirectTo:/);
});
test("SAJÁT auth client keeps URL callback detection and persistent sessions enabled",()=>{
 const runtime=fs.readFileSync(path.join(__dirname,"../shared/runtime.js"),"utf8");
 assert.match(runtime,/detectSessionInUrl:true/);
 assert.match(runtime,/persistSession:true/);
 assert.match(runtime,/autoRefreshToken:true/);
});
