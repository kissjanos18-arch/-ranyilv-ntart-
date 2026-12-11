/*
 * Run from repository root:
 *   node --test apps/sajat/migration-coordinator.test.js
 * Pure policy tests; no browser storage, IndexedDB, or user data is accessed.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "migration-coordinator.js"), "utf8");
function ownerTargetName(kind, owner) {
  const prefix = kind === "backups" ? "myshift_sajat_auto_backups_v1:" : "myshift_sajat_job_file_v1:";
  return prefix + encodeURIComponent(owner);
}
const migrationLifecycleSource = fs.readFileSync(path.join(__dirname, "migration-lifecycle.js"), "utf8");
const cloudSyncLifecycleSource = fs.readFileSync(path.join(__dirname, "cloud-sync-lifecycle.js"), "utf8");
const indexedDBMigrationSource = fs.readFileSync(path.join(__dirname, "indexeddb-migration.js"), "utf8");
function load() {
  const window = {};
  vm.runInNewContext(source, { window, globalThis: window });
  return window.MYSHIFT_PERSONAL_MIGRATION_COORDINATOR;
}
function quiescedCloudSyncSnapshot() {
  const window = {};
  vm.runInNewContext(migrationLifecycleSource, { window, globalThis: window });
  vm.runInNewContext(cloudSyncLifecycleSource, { window, globalThis: window });
  const lifecycle = window.MYSHIFT_PERSONAL_CLOUD_SYNC_LIFECYCLE.createPersonalCloudSyncLifecycle({
    sessionUserId: "user-1"
  });
  const quiesced = lifecycle.requestQuiesce();
  assert.equal(quiesced.ok, true);
  return lifecycle.migrationProtectionSnapshot();
}
const pairs = [
  ["works", "myshift_sajat_works"],
  ["drives", "myshift_sajat_drives"],
  ["projects", "myshift_sajat_projects"],
  ["settings", "myshift_sajat_settings"],
  ["myshift_garage_vehicles_v1", "myshift_sajat_garage_vehicles_v1"],
  ["myshift_drive_active_v1", "myshift_sajat_drive_active_v1"],
  ["mp_unlocked_workhour_milestones", "myshift_sajat_unlocked_workhour_milestones"],
  ["myshift_local_owner_v1", "myshift_sajat_local_owner_v1"],
  ["myshift_cloud_baseline_v1", "myshift_sajat_cloud_baseline_v1"],
  ["mp_works", "myshift_sajat_legacy_mp_works"],
  ["mp_settings", "myshift_sajat_legacy_mp_settings"],
  ["mp_last_reminder_date", "myshift_sajat_last_reminder_date"]
];
function readyInput() {
  return {
    localStorageReport: {
      readOnly: true, contentExposed: false,
      rows: pairs.map(([legacyKey, targetKey]) => ({ legacyKey, targetKey, status: "ready-to-copy" })),
      archives: { readOnly: true, supported: true, ok: true, entries: [] }
    },
    indexedDB: {
      safe: true, revalidated: true, sourceRevision: "source-r1", targetRevision: "target-r1",
      jobFilesBlobVerified: true, verifiedBlobCount: 2, verifiedBlobBytes: 4096,
      databases: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "user-1"), storeName: "snapshots", sourceExists: true, targetExists: false, status: "inspected-ready", recordCount: 2, uniqueIdCount: 2, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0 },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "user-1"), storeName: "files", sourceExists: true, targetExists: false, status: "inspected-ready", recordCount: 3, uniqueIdCount: 3, missingIdCount: 0, duplicateIds: [], blobCount: 2, blobBytes: 4096 }
      ]
    },
    cloudSync: { state: "quiesced", status: "quiesced", activeOperations: 0, pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true, sessionUserId: "user-1", ownerUserId: "user-1", generation: "generation-7" },
    ownerArchive: { verified: true, persisted: true, ownerUserId: "user-1", archiveId: "archive-r1", journalStatus: "verified", backupsRecordCount: 2, jobFilesRecordCount: 3, jobFilesBlobCount: 2, jobFilesBlobBytes: 4096 },
    copyPlan: {
      ok: true, code: "indexeddb-copy-plan-ready", ownerUserId: "user-1",
      archiveId: "archive-r1", protectionGeneration: "generation-7",
      readOnly: true, executesMigration: false, createsTargets: false, deletesLegacyData: false,
      databases: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "user-1"), storeName: "snapshots", sourceVersion: 1, recordCount: 2, storeSchema: { keyPath: "id", indexes: [] } },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "user-1"), storeName: "files", sourceVersion: 1, recordCount: 3, storeSchema: { keyPath: "id", indexes: [] } }
      ]
    },
    ownerBaseline: { verified: true, ownerUserId: "user-1", baselineRevision: "baseline-r1", localOwnerPreserved: true, cloudBaselinePreserved: true }
  };
}

test("combined readiness matches IndexedDB inventories and copy plans by database name, not array order", () => {
  const input = readyInput();
  input.indexedDB.databases.reverse();
  input.copyPlan.databases.reverse();
  input.ownerArchive.backupsRecordCount = 2;
  input.ownerArchive.jobFilesRecordCount = 3;
  const result = load().buildPersonalMigrationReadiness(input);
  assert.equal(result.ready, true);
  assert.deepEqual(Array.from(result.reasons), []);
});

test("combined readiness rejects duplicate or unknown IndexedDB database identities", () => {
  const cases = [
    input => { input.indexedDB.databases[1].sourceName = input.indexedDB.databases[0].sourceName; },
    input => { input.indexedDB.databases[1].sourceName = "unexpected_database"; }
  ];
  for (const mutate of cases) {
    const input = readyInput();
    mutate(input);
    const result = load().buildPersonalMigrationReadiness(input);
    assert.equal(result.ready, false);
    assert.ok(Array.from(result.reasons).includes("indexeddb-preflight-incomplete-or-stale"));
  }
});

test("combined readiness rejects a numeric generation that cannot bind the IndexedDB copy-plan token",()=>{
 const input=readyInput();
 input.cloudSync.generation=7;
 input.copyPlan.protectionGeneration=7;
 const result=load().buildPersonalMigrationReadiness(input);
 assert.equal(result.ready,false);
 assert.ok(Array.from(result.reasons).includes("cloud-sync-not-quiesced"));
});

test("combined readiness rejects an incomplete cloud-sync lifecycle snapshot",()=>{
 const cases=[
  input=>{delete input.cloudSync.pendingTimers;},
  input=>{delete input.cloudSync.pendingApplies;},
  input=>{delete input.cloudSync.quiesceComplete;},
  input=>{delete input.cloudSync.migrationAllowed;}
 ];
 for(const mutate of cases){
  const input=readyInput();mutate(input);
  const result=load().buildPersonalMigrationReadiness(input);
  assert.equal(result.ready,false);
  assert.ok(Array.from(result.reasons).includes("cloud-sync-not-quiesced"));
 }
});

test("combined readiness accepts the actual quiesced cloud-sync lifecycle snapshot",()=>{
 const input=readyInput();
 input.cloudSync=quiescedCloudSyncSnapshot();
 input.copyPlan.protectionGeneration=input.cloudSync.generation;
 const result=load().buildPersonalMigrationReadiness(input);
 assert.equal(input.cloudSync.state,"quiesced");
 assert.equal(input.cloudSync.quiesceComplete,true);
 assert.equal(input.cloudSync.pendingTimers,0);
 assert.equal(result.ready,true);
 assert.deepEqual(Array.from(result.reasons),[]);
});

test("combined readiness rejects the actual fail-closed IndexedDB copy-plan result", async () => {
  const window = {};
  vm.runInNewContext(indexedDBMigrationSource, { window, globalThis: window });
  const blockedPlan = await window.MYSHIFT_INDEXEDDB_MIGRATION.buildIndexedDBCopyPlan(null, {});
  assert.equal(blockedPlan.ok, false);
  assert.equal(blockedPlan.readOnly, true);
  assert.equal(blockedPlan.executesMigration, false);
  assert.equal(blockedPlan.createsTargets, false);
  assert.equal(blockedPlan.deletesLegacyData, false);

  const input = readyInput();
  input.copyPlan = blockedPlan;
  const result = load().buildPersonalMigrationReadiness(input);
  assert.equal(result.ready, false);
  assert.ok(Array.from(result.reasons).includes("indexeddb-copy-plan-not-verified"));
  assert.equal(result.executesMigration, false);
  assert.equal(result.deletesLegacyData, false);
});

test("combined readiness opens only when every independent safety gate is satisfied", () => {
  const result = load().buildPersonalMigrationReadiness(readyInput());
  assert.equal(result.ready, true);
  assert.equal(result.status, "ready-for-explicit-migration-review");
  assert.equal(result.readOnly, true);
  assert.equal(result.executesMigration, false);
  assert.equal(result.deletesLegacyData, false);
  assert.deepEqual(Array.from(result.reasons), []);
});

test("combined readiness fails closed for each missing independent gate", () => {
  const cases = [
    input => { input.indexedDB.safe = false; },
    input => { input.indexedDB.revalidated = false; },
    input => { input.indexedDB.jobFilesBlobVerified = false; },
    input => { input.cloudSync.pendingWrites = 1; },
    input => { input.cloudSync.activeOperations = 1; },
    input => { input.cloudSync.pendingApplies = 1; },
    input => { input.cloudSync.pendingPolls = 1; },
    input => { input.cloudSync.pendingTimers = 1; },
    input => { input.cloudSync.quiesceComplete = false; },
    input => { input.cloudSync.migrationAllowed = false; },
    input => { input.cloudSync.syncAllowed = true; },
    input => { input.cloudSync.failClosed = false; },
    input => { input.cloudSync.state = "legacy-active"; },
    input => { input.ownerBaseline.ownerUserId = "different-user"; }
  ];
  for (const mutate of cases) {
    const input = readyInput();
    mutate(input);
    const result = load().buildPersonalMigrationReadiness(input);
    assert.equal(result.ready, false);
    assert.ok(result.reasons.length > 0);
  }
});

test("combined readiness requires a copy plan bound to the verified archive and cloud generation", () => {
  const cases = [
    input => { delete input.copyPlan; },
    input => { input.copyPlan.ok = false; },
    input => { input.copyPlan.ownerUserId = "other-user"; },
    input => { input.copyPlan.archiveId = "other-archive"; },
    input => { input.copyPlan.protectionGeneration = "stale-generation"; },
    input => { input.copyPlan.databases[1].storeSchema = null; },
    input => { input.copyPlan.createsTargets = true; }
  ];
  for (const mutate of cases) {
    const input = readyInput();
    mutate(input);
    const result = load().buildPersonalMigrationReadiness(input);
    assert.equal(result.ready, false);
    assert.ok(Array.from(result.reasons).includes("indexeddb-copy-plan-not-verified"));
  }
});

test("combined readiness rejects an incomplete or conflicting local key inventory", () => {
  const input = readyInput();
  input.localStorageReport.rows[0].status = "target-conflict";
  const result = load().buildPersonalMigrationReadiness(input);
  assert.equal(result.ready, false);
  assert.ok(Array.from(result.reasons).some(reason => reason.includes("works")));
});

test("combined readiness rejects missing archive and JOB FILE verification", () => {
  const input = readyInput();
  input.localStorageReport.archives.ok = false;
  input.indexedDB.jobFilesBlobVerified = false;
  const result = load().buildPersonalMigrationReadiness(input);
  assert.equal(result.ready, false);
  assert.ok(Array.from(result.reasons).includes("personal-archives-not-ready"));
  assert.ok(Array.from(result.reasons).includes("job-file-blob-verification-missing"));
});

test("combined readiness rejects unexpected legacy key sets and invalid reports", () => {
  const input = readyInput();
  input.localStorageReport.rows.push({ legacyKey: "unknown", targetKey: "unknown-target", status: "ready-to-copy" });
  assert.ok(Array.from(load().buildPersonalMigrationReadiness(input).reasons).includes("unexpected-local-storage-key-set"));
  assert.equal(load().buildPersonalMigrationReadiness({}).ready, false);
});


test("combined readiness rejects an IndexedDB inventory that is only asserted by a boolean", () => {
  const input = readyInput();
  input.indexedDB.databases[1].targetExists = true;
  const result = load().buildPersonalMigrationReadiness(input);
  assert.equal(result.ready, false);
  assert.ok(Array.from(result.reasons).includes("indexeddb-preflight-incomplete-or-stale"));
});

test("combined readiness binds cloud quiescence and owner baseline to the same session", () => {
  const input = readyInput();
  input.cloudSync.pendingRetries = 1;
  input.ownerBaseline.ownerUserId = "other-user";
  const result = load().buildPersonalMigrationReadiness(input);
  assert.equal(result.ready, false);
  assert.ok(Array.from(result.reasons).includes("cloud-sync-not-quiesced"));
  assert.ok(Array.from(result.reasons).includes("owner-baseline-transition-not-verified"));
});

test("combined readiness requires exact JOB FILE Blob count and byte verification", () => {
  const input = readyInput();
  input.indexedDB.verifiedBlobBytes = 4095;
  const result = load().buildPersonalMigrationReadiness(input);
  assert.equal(result.ready, false);
  assert.ok(Array.from(result.reasons).includes("job-file-blob-verification-missing"));
});


test("combined readiness requires a persisted owner-bound archive matching live source inventory", () => {
  const cases = [
    input => { delete input.ownerArchive; },
    input => { input.ownerArchive.verified = false; },
    input => { input.ownerArchive.persisted = false; },
    input => { input.ownerArchive.journalStatus = "stored"; },
    input => { input.ownerArchive.ownerUserId = "other-user"; },
    input => { input.ownerArchive.archiveId = ""; },
    input => { input.ownerArchive.backupsRecordCount = 1; },
    input => { input.ownerArchive.jobFilesRecordCount = 2; },
    input => { input.ownerArchive.jobFilesBlobCount = 1; },
    input => { input.ownerArchive.jobFilesBlobBytes = 4095; }
  ];
  for (const mutate of cases) {
    const input = readyInput();
    mutate(input);
    const result = load().buildPersonalMigrationReadiness(input);
    assert.equal(result.ready, false);
    assert.ok(Array.from(result.reasons).includes("persisted-owner-archive-not-verified"));
  }
});

test("combined readiness accepts only an archive belonging to the active cloud session", () => {
  const input = readyInput();
  input.cloudSync.sessionUserId = "user-2";
  const result = load().buildPersonalMigrationReadiness(input);
  assert.equal(result.ready, false);
  assert.ok(Array.from(result.reasons).includes("persisted-owner-archive-not-verified"));
});
