"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const source = fs.readFileSync(path.join(__dirname, "indexeddb-copy-engine.js"), "utf8");

function load() {
  const window = {};
  vm.runInNewContext(source, { window, Blob, ArrayBuffer, Uint8Array, Map, Set, Promise, Date, Error, TypeError, Object, Array, String, Number });
  return window.MYSHIFT_INDEXEDDB_COPY_ENGINE;
}

test("copy engine import is inert and exposes only the explicit copy operation", () => {
  const api = load();
  assert.deepEqual(Object.keys(api).sort(), ["copyIndexedDBTargets", "restoreOwnerArchiveToIsolatedTargets", "inspectPersistentMigrationJournal"].sort());
});

test("copy engine refuses missing dependencies without opening or creating a database", async () => {
  const api = load();
  let opens = 0;
  const result = await api.copyIndexedDBTargets({
    open() { opens += 1; },
    databases: async () => []
  }, {}, {});
  assert.equal(result.ok, false);
  assert.equal(result.code, "copy-engine-dependencies-missing");
  assert.equal(opens, 0);
});

test("copy engine refuses an unreviewed plan before touching IndexedDB", async () => {
  const api = load();
  let opens = 0;
  const result = await api.copyIndexedDBTargets({
    open() { opens += 1; },
    databases: async () => []
  }, {
    copyPlan: { ok: true, ownerUserId: "owner-a" },
    attemptId: "attempt-a",
    verificationId: "verification-a",
    getProtectionSnapshot: async () => ({})
  }, {
    readDatabaseRecords: async () => { throw new Error("must not be called"); },
    compareRecords: async () => ({ ok: true }),
    inspectRecordSet: () => ({ ok: true }),
    isSupportedLegacyStoreSchema: () => true,
    isComparisonSafeForMigration: () => true,
    validateMigrationJournalTransitions: () => ({ ok: true })
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "indexeddb-copy-recovery-required");
  assert.equal(result.reason, "reviewed-copy-plan-required");
  assert.equal(opens, 0);
});

test("copy engine refuses a non-quiesced or switched owner before target creation", async () => {
  const api = load();
  let opens = 0;
  const result = await api.copyIndexedDBTargets({
    open() { opens += 1; },
    databases: async () => []
  }, {
    copyPlan: {
      ok: true, code: "indexeddb-copy-plan-ready", readOnly: true,
      executesMigration: false, createsTargets: false, deletesLegacyData: false,
      ownerUserId: "owner-a", archiveId: "archive-a",
      protectionGeneration: "generation-a",
      databases: [
        { sourceName: "myshift_auto_backups_v1", targetName: "myshift_sajat_auto_backups_v1", storeName: "snapshots", sourceVersion: 1, storeSchema: { keyPath: "id", autoIncrement: false, indexes: [] }, recordCount: 0, blobCount: 0, blobBytes: 0 },
        { sourceName: "myshift_job_file_v1", targetName: "myshift_sajat_job_file_v1", storeName: "files", sourceVersion: 1, storeSchema: { keyPath: "id", autoIncrement: false, indexes: [] }, recordCount: 0, blobCount: 0, blobBytes: 0 }
      ]
    },
    attemptId: "attempt-a",
    verificationId: "verification-a",
    getProtectionSnapshot: async () => ({
      status: "syncing", pendingWrites: 1, pendingRetries: 0, pendingPulls: 0,
      sessionUserId: "owner-b", ownerUserId: "owner-b", generation: "generation-b"
    }),
    verifyPersistedArchive: async () => ({ ok: true })
  }, {
    readDatabaseRecords: async () => { throw new Error("must not be called"); },
    compareRecords: async () => ({ ok: true }),
    inspectRecordSet: () => ({ ok: true }),
    isSupportedLegacyStoreSchema: () => true,
    isComparisonSafeForMigration: () => true,
    validateMigrationJournalTransitions: () => ({ ok: true })
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "owner-session-or-cloud-sync-not-stable");
  assert.equal(opens, 0);
});

test("restore engine refuses missing dependencies without creating an isolated target", async () => {
  const api = load();
  let opens = 0;
  const result = await api.restoreOwnerArchiveToIsolatedTargets({
    open() { opens += 1; },
    databases: async () => []
  }, {}, {});
  assert.equal(result.ok, false);
  assert.equal(result.code, "restore-engine-dependencies-missing");
  assert.equal(opens, 0);
});

test("restore engine rejects an archive belonging to another owner before target creation", async () => {
  const api = load();
  let opens = 0;
  const result = await api.restoreOwnerArchiveToIsolatedTargets({
    open() { opens += 1; },
    databases: async () => []
  }, {
    ownerUserId: "owner-a",
    archiveId: "archive-a",
    protectionGeneration: "generation-a",
    getProtectionSnapshot: async () => ({
      status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0,
      sessionUserId: "owner-a", ownerUserId: "owner-a", generation: "generation-a"
    }),
    readPersistedArchive: async () => ({
      ok: true,
      envelope: {
        schemaVersion: 1, ownerUserId: "owner-b", archiveId: "archive-a",
        records: { backups: [], jobFiles: [] }
      }
    }),
    verifyPersistedArchive: async () => ({ ok: true, ownerArchive: { ownerUserId: "owner-a", archiveId: "archive-a" } })
  }, {
    compareRecords: async () => ({ ok: true }),
    inspectRecordSet: () => ({ ok: true }),
    isComparisonSafeForMigration: () => true,
    isSupportedLegacyStoreSchema: () => true,
    readDatabaseRecords: async () => ({})
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "restore-archive-owner-or-shape-mismatch");
  assert.equal(opens, 0);
});

test("copy engine requires explicit attempt and verification identifiers for durable journaling", async () => {
  const api = load();
  let opens = 0;
  const result = await api.copyIndexedDBTargets({
    open() { opens += 1; },
    databases: async () => []
  }, {
    copyPlan: { ok: true, ownerUserId: "owner-a" },
    getProtectionSnapshot: async () => ({})
  }, {
    readDatabaseRecords: async () => ({}),
    compareRecords: async () => ({ ok: true }),
    inspectRecordSet: () => ({ ok: true }),
    isSupportedLegacyStoreSchema: () => true,
    isComparisonSafeForMigration: () => true,
    validateMigrationJournalTransitions: () => ({ ok: true })
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "copy-engine-dependencies-missing");
  assert.equal(opens, 0);
});

test("persistent journal inspection rejects missing IndexedDB support", async () => {
  const api = load();
  await assert.rejects(
    api.inspectPersistentMigrationJournal({}, "owner-a", "archive-a", "attempt-a", {
      validateMigrationJournalTransitions: () => ({ ok: true })
    })
  );
});
