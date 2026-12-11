"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const { webcrypto } = require("node:crypto");
const { TextEncoder } = require("node:util");
const source = fs.readFileSync(path.join(__dirname, "indexeddb-copy-engine.js"), "utf8");
function ownerTargetName(kind, owner) {
  const prefix = kind === "backups" ? "myshift_sajat_auto_backups_v1:" : "myshift_sajat_job_file_v1:";
  return prefix + encodeURIComponent(owner);
}
const migrationSource = fs.readFileSync(path.join(__dirname, "indexeddb-migration.js"), "utf8");

function load() {
  const window = {};
  window.crypto = webcrypto;
  window.TextEncoder = TextEncoder;
  vm.runInNewContext(source, { window, Blob, ArrayBuffer, Uint8Array, Map, Set, Promise, Date, Error, TypeError, Object, Array, String, Number });
  return window.MYSHIFT_INDEXEDDB_COPY_ENGINE;
}

function loadMigrationApi() {
  const window = {};
  vm.runInNewContext(migrationSource, { window, Blob, ArrayBuffer, Uint8Array, Map, Set, Promise, Date, Error, TypeError, Object, Array, String, Number });
  return window.MYSHIFT_INDEXEDDB_MIGRATION;
}

class FakeTransaction {
  constructor(db) { this.db = db; this.pending = 0; this.aborted = false; this.error = null; }
  objectStore(name) {
    if (!this.db.stores.has(name)) throw new Error("missing-store");
    return this.db.stores.get(name);
  }
  enqueue(fn) {
    this.pending += 1;
    queueMicrotask(() => {
      if (!this.aborted) {
        try { fn(); } catch (error) { this.error = error; this.abort(); }
      }
      this.pending -= 1;
      this.maybeComplete();
    });
  }
  maybeComplete() {
    if (this.aborted || this.pending !== 0 || this.completionQueued) return;
    this.completionQueued = true;
    queueMicrotask(() => {
      this.completionQueued = false;
      if (!this.aborted && this.pending === 0 && this.oncomplete) this.oncomplete();
    });
  }
  abort() {
    if (this.aborted) return;
    this.aborted = true;
    queueMicrotask(() => { if (this.onabort) this.onabort(); });
  }
}

class FakeStore {
  constructor(options) {
    this.keyPath = options.keyPath;
    this.autoIncrement = options.autoIncrement === true;
    this.indexNames = [];
    this.rows = new Map();
  }
  get(key) {
    const request = {};
    this.tx.enqueue(() => { request.result = this.rows.get(key); if (request.onsuccess) request.onsuccess(); });
    return request;
  }
  getAll() {
    const request = {};
    this.tx.enqueue(() => { request.result = Array.from(this.rows.values()); if (request.onsuccess) request.onsuccess(); });
    return request;
  }
  add(value) {
    const request = {};
    this.tx.enqueue(() => {
      const key = value[this.keyPath];
      if (this.rows.has(key)) throw new Error("constraint-error");
      this.rows.set(key, value);
      request.result = key;
      if (request.onsuccess) request.onsuccess();
    });
    return request;
  }
  put(value) {
    const request = {};
    this.tx.enqueue(() => {
      this.rows.set(value[this.keyPath], value);
      request.result = value[this.keyPath];
      if (request.onsuccess) request.onsuccess();
    });
    return request;
  }
}

class FakeDatabase {
  constructor(name, version) {
    this.name = name;
    this.version = version;
    this.stores = new Map();
    this.objectStoreNames = [];
    this.objectStoreNames.contains = value => this.objectStoreNames.includes(value);
  }
  createObjectStore(name, options) {
    const store = new FakeStore(options);
    this.stores.set(name, store);
    this.objectStoreNames.push(name);
    return store;
  }
  transaction(names) {
    const tx = new FakeTransaction(this);
    const requested = Array.isArray(names) ? names : [names];
    tx.objectStore = name => {
      if (!requested.includes(name)) throw new Error("store-not-in-transaction");
      const store = this.stores.get(name);
      if (!store) throw new Error("missing-store");
      store.tx = tx;
      return store;
    };
    return tx;
  }
  close() {}
}

class FakeIndexedDBFactory {
  constructor() { this.dbs = new Map(); }
  async databases() { return Array.from(this.dbs.values(), db => ({ name: db.name, version: db.version })); }
  open(name, version) {
    const request = {};
    queueMicrotask(() => {
      let db = this.dbs.get(name);
      if (!db) {
        db = new FakeDatabase(name, version || 1);
        this.dbs.set(name, db);
        let aborted = false;
        request.result = db;
        request.transaction = { abort() { aborted = true; } };
        if (request.onupgradeneeded) request.onupgradeneeded({ target: request });
        if (aborted) {
          request.error = new Error("upgrade-aborted");
          if (request.onerror) request.onerror();
          return;
        }
      }
      request.result = db;
      if (request.onsuccess) request.onsuccess();
    });
    return request;
  }
}

test("copy engine import is inert and exposes only explicit operations", () => {
  const api = load();
  assert.deepEqual(Object.keys(api).sort(), ["copyIndexedDBTargets", "restoreOwnerArchiveToIsolatedTargets", "inspectPersistentMigrationJournal", "inspectPersistentMigrationRecovery", "appendPersistentMigrationJournalEvent", "readPersistentMigrationLifecycle", "appendPersistentMigrationLifecycleEvent", "hashRecordSet"].sort());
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

test("copy engine requires the lifecycle validator before any IndexedDB access", async () => {
  const api = load();
  let opens = 0;
  const migrationApi = {
    readDatabaseRecords: async () => ({}),
    compareRecords: async () => ({ ok: true }),
    inspectRecordSet: () => ({ ok: true }),
    isSupportedLegacyStoreSchema: () => true,
    isComparisonSafeForMigration: () => true,
    validateMigrationJournalTransitions: () => ({ ok: true })
  };
  const result = await api.copyIndexedDBTargets({
    open() { opens += 1; },
    databases: async () => []
  }, {
    copyPlan: { ok: true },
    attemptId: "attempt-a",
    migrationId: "migration-a",
    verificationId: "verification-a",
    getProtectionSnapshot: async () => ({})
  }, migrationApi);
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
    migrationId: "migration-a",
    attemptId: "attempt-a",
    verificationId: "verification-a",
    getProtectionSnapshot: async () => ({}),
    verifyPersistedArchive: async () => ({ ok: true, ownerArchive: { ownerUserId: "owner-a", archiveId: "archive-a" } })
  }, {
    readDatabaseRecords: async () => { throw new Error("must not be called"); },
    compareRecords: async () => ({ ok: true }),
    inspectRecordSet: () => ({ ok: true }),
    isSupportedLegacyStoreSchema: () => true,
    isComparisonSafeForMigration: () => true,
    validateMigrationJournalTransitions: () => ({ ok: true }),
    validateMigrationLifecycleJournal: loadMigrationApi().validateMigrationLifecycleJournal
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
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-a"), storeName: "snapshots", sourceVersion: 1, storeSchema: { keyPath: "id", autoIncrement: false, indexes: [] }, recordCount: 0, blobCount: 0, blobBytes: 0 },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-a"), storeName: "files", sourceVersion: 1, storeSchema: { keyPath: "id", autoIncrement: false, indexes: [] }, recordCount: 0, blobCount: 0, blobBytes: 0 }
      ]
    },
    migrationId: "migration-a",
    attemptId: "attempt-a",
    verificationId: "verification-a",
    getProtectionSnapshot: async () => ({
      status: "syncing", pendingWrites: 1, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
      sessionUserId: "owner-b", ownerUserId: "owner-b", generation: "generation-b"
    }),
    verifyPersistedArchive: async () => ({ ok: true })
  }, {
    readDatabaseRecords: async () => { throw new Error("must not be called"); },
    compareRecords: async () => ({ ok: true }),
    inspectRecordSet: () => ({ ok: true }),
    isSupportedLegacyStoreSchema: () => true,
    isComparisonSafeForMigration: () => true,
    validateMigrationJournalTransitions: () => ({ ok: true }),
    validateMigrationLifecycleJournal: loadMigrationApi().validateMigrationLifecycleJournal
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
    migrationId: "migration-a",
    protectionGeneration: "generation-a",
    getProtectionSnapshot: async () => ({
      state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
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
    validateMigrationLifecycleJournal: loadMigrationApi().validateMigrationLifecycleJournal,
    isSupportedLegacyStoreSchema: () => true,
    readDatabaseRecords: async () => ({})
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "restore-archive-owner-or-shape-mismatch");
  assert.equal(opens, 0);
});

test("copy records recovery-required when the second target cannot be created", async () => {
  const api = load();
  const migrationApi = loadMigrationApi();
  const factory = new FakeIndexedDBFactory();
  for (const [name, storeName] of [
    ["myshift_auto_backups_v1", "snapshots"],
    ["myshift_job_file_v1", "files"]
  ]) {
    const sourceDb = new FakeDatabase(name, 1);
    sourceDb.createObjectStore(storeName, { keyPath: "id" });
    factory.dbs.set(name, sourceDb);
  }
  const originalOpen = factory.open.bind(factory);
  factory.open = (name, version) => {
    if (name === ownerTargetName("jobFiles", "owner-a")) throw new Error("simulated-second-target-create-failure");
    return originalOpen(name, version);
  };
  const plan = {
    ok: true, code: "indexeddb-copy-plan-ready", readOnly: true,
    executesMigration: false, createsTargets: false, deletesLegacyData: false,
    ownerUserId: "owner-a", archiveId: "archive-a",
    protectionGeneration: "generation-a",
    databases: [
      { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-a"), storeName: "snapshots", sourceVersion: 1, storeSchema: { keyPath: "id", autoIncrement: false, indexes: [] }, recordCount: 0, blobCount: 0, blobBytes: 0 },
      { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-a"), storeName: "files", sourceVersion: 1, storeSchema: { keyPath: "id", autoIncrement: false, indexes: [] }, recordCount: 0, blobCount: 0, blobBytes: 0 }
    ]
  };
  const result = await api.copyIndexedDBTargets(factory, {
    copyPlan: plan, attemptId: "attempt-partial", migrationId: "migration-partial",
    verificationId: "verification-partial",
    getProtectionSnapshot: async () => ({
      state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
      sessionUserId: "owner-a", ownerUserId: "owner-a", generation: "generation-a"
    }),
    verifyPersistedArchive: async () => ({
      ok: true, ownerArchive: { ownerUserId: "owner-a", archiveId: "archive-a" }
    })
  }, {
    readDatabaseRecords: async (_factory, name, storeName) => ({
      databaseVersion: 1, records: [],
      storeNames: name.startsWith("myshift_sajat_") ? [storeName, "__myshift_migration_meta"] : [storeName],
      storeSchema: { keyPath: "id", autoIncrement: false, indexes: [] }
    }),
    compareRecords: async () => ({ ok: true }),
    inspectRecordSet: records => ({
      ok: true, recordCount: records.length, uniqueIdCount: records.length,
      blobCount: 0, blobBytes: 0
    }),
    isSupportedLegacyStoreSchema: () => true,
    isComparisonSafeForMigration: () => true,
    validateMigrationJournalTransitions: migrationApi.validateMigrationJournalTransitions,
    validateMigrationLifecycleJournal: migrationApi.validateMigrationLifecycleJournal
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /simulated-second-target-create-failure/);
  assert.deepEqual(Array.from(result.createdTargets), [ownerTargetName("backups", "owner-a")]);
  const lifecycle = await api.readPersistentMigrationLifecycle(factory, {
    ownerUserId: "owner-a", archiveId: "archive-a", migrationId: "migration-partial"
  }, migrationApi);
  assert.equal(lifecycle.ok, true);
  assert.equal(lifecycle.validation.state, "recovery-required");
  assert.equal(lifecycle.validation.committed, false);
  const names = new Set((await factory.databases()).map(row => row.name));
  assert.equal(names.has("myshift_auto_backups_v1"), true);
  assert.equal(names.has("myshift_job_file_v1"), true);
  assert.equal(names.has(ownerTargetName("backups", "owner-a")), true);
  assert.equal(names.has(ownerTargetName("jobFiles", "owner-a")), false);
});

test("copy fails closed when target-created lifecycle journaling is rejected", async () => {
  const api = load();
  const baseMigrationApi = loadMigrationApi();
  const migrationApi = {
    ...baseMigrationApi,
    validateMigrationLifecycleJournal(journal) {
      const states = (journal.events || []).map(event => event.state);
      if (states[states.length - 1] === "target-created") {
        return { ok: false, code: "simulated-target-created-journal-failure" };
      }
      return baseMigrationApi.validateMigrationLifecycleJournal(journal);
    }
  };
  const factory = new FakeIndexedDBFactory();
  for (const [name, storeName] of [
    ["myshift_auto_backups_v1", "snapshots"],
    ["myshift_job_file_v1", "files"]
  ]) {
    const sourceDb = new FakeDatabase(name, 1);
    sourceDb.createObjectStore(storeName, { keyPath: "id" });
    factory.dbs.set(name, sourceDb);
  }
  const plan = {
    ok: true, code: "indexeddb-copy-plan-ready", readOnly: true,
    executesMigration: false, createsTargets: false, deletesLegacyData: false,
    ownerUserId: "owner-a", archiveId: "archive-a",
    protectionGeneration: "generation-a",
    databases: [
      { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-a"), storeName: "snapshots", sourceVersion: 1, storeSchema: { keyPath: "id", autoIncrement: false, indexes: [] }, recordCount: 0, blobCount: 0, blobBytes: 0 },
      { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-a"), storeName: "files", sourceVersion: 1, storeSchema: { keyPath: "id", autoIncrement: false, indexes: [] }, recordCount: 0, blobCount: 0, blobBytes: 0 }
    ]
  };
  const result = await api.copyIndexedDBTargets(factory, {
    copyPlan: plan, attemptId: "attempt-event-fail", migrationId: "migration-event-fail",
    verificationId: "verification-event-fail",
    getProtectionSnapshot: async () => ({
      state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
      sessionUserId: "owner-a", ownerUserId: "owner-a", generation: "generation-a"
    }),
    verifyPersistedArchive: async () => ({
      ok: true, ownerArchive: { ownerUserId: "owner-a", archiveId: "archive-a" }
    })
  }, {
    readDatabaseRecords: async (_factory, name, storeName) => ({
      databaseVersion: 1, records: [],
      storeNames: name.startsWith("myshift_sajat_") ? [storeName, "__myshift_migration_meta"] : [storeName],
      storeSchema: { keyPath: "id", autoIncrement: false, indexes: [] }
    }),
    compareRecords: async () => ({ ok: true }),
    inspectRecordSet: records => ({
      ok: true, recordCount: records.length, uniqueIdCount: records.length,
      blobCount: 0, blobBytes: 0
    }),
    isSupportedLegacyStoreSchema: () => true,
    isComparisonSafeForMigration: () => true,
    validateMigrationJournalTransitions: baseMigrationApi.validateMigrationJournalTransitions,
    validateMigrationLifecycleJournal: migrationApi.validateMigrationLifecycleJournal
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "migration-lifecycle-transition-rejected");
  assert.equal(result.createdTargets.includes(ownerTargetName("backups", "owner-a")), true);
  assert.equal(result.lifecycleRecoveryError, null);
  const lifecycle = await api.readPersistentMigrationLifecycle(factory, {
    ownerUserId: "owner-a", archiveId: "archive-a", migrationId: "migration-event-fail"
  }, baseMigrationApi);
  assert.equal(lifecycle.ok, true);
  assert.equal(lifecycle.validation.state, "recovery-required");
});

test("copy fails closed when records-copied or target-verified lifecycle append is rejected", async () => {
  const api = load();
  const baseMigrationApi = loadMigrationApi();
  for (const rejectedState of ["records-copied", "target-verified"]) {
    const migrationApi = {
      ...baseMigrationApi,
      validateMigrationLifecycleJournal(journal) {
        const states = (journal.events || []).map(event => event.state);
        if (states[states.length - 1] === rejectedState) {
          return { ok: false, code: "simulated-" + rejectedState + "-append-failure" };
        }
        return baseMigrationApi.validateMigrationLifecycleJournal(journal);
      }
    };
    const factory = new FakeIndexedDBFactory();
    for (const [name, storeName] of [
      ["myshift_auto_backups_v1", "snapshots"],
      ["myshift_job_file_v1", "files"]
    ]) {
      const sourceDb = new FakeDatabase(name, 1);
      sourceDb.createObjectStore(storeName, { keyPath: "id" });
      factory.dbs.set(name, sourceDb);
    }
    const plan = {
      ok: true, code: "indexeddb-copy-plan-ready", readOnly: true,
      executesMigration: false, createsTargets: false, deletesLegacyData: false,
      ownerUserId: "owner-a", archiveId: "archive-a",
      protectionGeneration: "generation-a",
      databases: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-a"), storeName: "snapshots", sourceVersion: 1, storeSchema: { keyPath: "id", autoIncrement: false, indexes: [] }, recordCount: 0, blobCount: 0, blobBytes: 0 },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-a"), storeName: "files", sourceVersion: 1, storeSchema: { keyPath: "id", autoIncrement: false, indexes: [] }, recordCount: 0, blobCount: 0, blobBytes: 0 }
      ]
    };
    const migrationId = "migration-" + rejectedState;
    const result = await api.copyIndexedDBTargets(factory, {
      copyPlan: plan, attemptId: "attempt-" + rejectedState,
      migrationId, verificationId: "verification-" + rejectedState,
      getProtectionSnapshot: async () => ({
        state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
        sessionUserId: "owner-a", ownerUserId: "owner-a", generation: "generation-a"
      }),
      verifyPersistedArchive: async () => ({
        ok: true, ownerArchive: { ownerUserId: "owner-a", archiveId: "archive-a" }
      })
    }, {
      readDatabaseRecords: async (_factory, name, storeName) => ({
        databaseVersion: 1, records: [],
        storeNames: name.startsWith("myshift_sajat_") ? [storeName, "__myshift_migration_meta"] : [storeName],
        storeSchema: { keyPath: "id", autoIncrement: false, indexes: [] }
      }),
      compareRecords: async () => ({ ok: true }),
      inspectRecordSet: records => ({
        ok: true, recordCount: records.length, uniqueIdCount: records.length,
        blobCount: 0, blobBytes: 0
      }),
      isSupportedLegacyStoreSchema: () => true,
      isComparisonSafeForMigration: () => true,
      validateMigrationJournalTransitions: baseMigrationApi.validateMigrationJournalTransitions,
      validateMigrationLifecycleJournal: migrationApi.validateMigrationLifecycleJournal
    });
    assert.equal(result.ok, false, rejectedState);
    assert.equal(result.reason, "migration-lifecycle-transition-rejected", rejectedState);
    assert.equal(result.lifecycleRecoveryError, null, rejectedState);
    assert.equal(result.createdTargets.length, 2, rejectedState);
    const lifecycle = await api.readPersistentMigrationLifecycle(factory, {
      ownerUserId: "owner-a", archiveId: "archive-a", migrationId
    }, baseMigrationApi);
    assert.equal(lifecycle.ok, true, rejectedState);
    assert.equal(lifecycle.validation.state, "recovery-required", rejectedState);
    assert.equal(lifecycle.validation.committed, false, rejectedState);
  }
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

test("persistent journal read rejects unsupported journal schema versions", async () => {
  const api = load();
  const factory = new FakeIndexedDBFactory();
  const identity = {
    ownerUserId: "owner-a", archiveId: "archive-a", attemptId: "attempt-schema-version",
    verificationId: "verification-a",
    context: {
      schemaVersion: 1, migrationId: "migration-schema-version", ownerUserId: "owner-a",
      archiveId: "archive-a",
      targetDbNames: [ownerTargetName("backups", "owner-a"), ownerTargetName("jobFiles", "owner-a")],
      sourceSnapshots: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-a"), sourceVersion: 1, storeName: "snapshots", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "a".repeat(64) },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-a"), sourceVersion: 1, storeName: "files", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "b".repeat(64) }
      ],
      protectionGeneration: "generation-a", createdAt: "2026-12-10T00:00:00.000Z"
    }
  };
  const saved = await api.appendPersistentMigrationJournalEvent(factory, identity, {
    sequence: 1, eventId: identity.attemptId + ":1", attemptId: identity.attemptId,
    verificationId: identity.verificationId, step: "backups",
    type: "inspection-started", timestamp: "2026-12-10T00:00:00.000Z"
  }, { validateMigrationJournalTransitions: () => ({ ok: true }) });
  assert.equal(saved.ok, true);
  const db = await new Promise((resolve, reject) => {
    const request = factory.open("myshift_sajat_indexeddb_migration_journal_v1", 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  await new Promise((resolve, reject) => {
    const tx = db.transaction("attempts", "readwrite");
    const store = tx.objectStore("attempts");
    const key = identity.ownerUserId.length + ":" + identity.ownerUserId +
      identity.archiveId.length + ":" + identity.archiveId + identity.attemptId;
    const get = store.get(key);
    get.onsuccess = () => {
      const row = get.result;
      row.journal.schemaVersion = 2;
      store.put(row);
    };
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  db.close();
  const read = await api.inspectPersistentMigrationJournal(factory, "owner-a", "archive-a", identity.attemptId, {
    validateMigrationJournalTransitions: () => ({ ok: true })
  });
  assert.equal(read.ok, false);
  assert.equal(read.code, "migration-journal-record-malformed");
  assert.equal(read.readOnly, true);
});

test("persistent journal write abort leaves no partially committed record", async () => {
  const api = load();
  const factory = new FakeIndexedDBFactory();
  const identity = {
    ownerUserId: "owner-write-failure", archiveId: "archive-write-failure",
    attemptId: "attempt-write-failure", verificationId: "verification-write-failure",
    context: {
      schemaVersion: 1, migrationId: "migration-write-failure",
      ownerUserId: "owner-write-failure", archiveId: "archive-write-failure",
      targetDbNames: [ownerTargetName("backups", "owner-write-failure"), ownerTargetName("jobFiles", "owner-write-failure")],
      sourceSnapshots: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-write-failure"), sourceVersion: 1, storeName: "snapshots", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "a".repeat(64) },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-write-failure"), sourceVersion: 1, storeName: "files", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "b".repeat(64) }
      ],
      protectionGeneration: "generation-write-failure", createdAt: "2026-12-10T00:00:00.000Z"
    }
  };
  const originalPut = FakeStore.prototype.put;
  FakeStore.prototype.put = function () {
    const request = {};
    this.tx.enqueue(() => {
      request.error = new Error("simulated-write-failure");
      if (request.onerror) request.onerror();
      this.tx.abort();
    });
    return request;
  };
  let result;
  try {
    result = await api.appendPersistentMigrationJournalEvent(factory, identity, {
      sequence: 1, eventId: identity.attemptId + ":1", attemptId: identity.attemptId,
      verificationId: identity.verificationId, step: "backups",
      type: "inspection-started", timestamp: "2026-12-10T00:00:00.000Z"
    }, { validateMigrationJournalTransitions: () => ({ ok: true }) });
  } finally {
    FakeStore.prototype.put = originalPut;
  }
  assert.equal(result.ok, false);
  assert.equal(result.code, "migration-journal-write-failed");
  const read = await api.inspectPersistentMigrationJournal(
    factory, identity.ownerUserId, identity.archiveId, identity.attemptId,
    { validateMigrationJournalTransitions: () => ({ ok: true }) }
  );
  assert.equal(read.ok, false);
  assert.equal(read.code, "migration-journal-not-found");
});

test("persistent journal read reports validator exceptions without rejecting", async () => {
  const api = load();
  const factory = new FakeIndexedDBFactory();
  const identity = {
    ownerUserId: "owner-a", archiveId: "archive-a", attemptId: "attempt-read-validator",
    verificationId: "verification-a",
    context: {
      schemaVersion: 1, migrationId: "migration-read-validator", ownerUserId: "owner-a",
      archiveId: "archive-a",
      targetDbNames: [ownerTargetName("backups", "owner-a"), ownerTargetName("jobFiles", "owner-a")],
      sourceSnapshots: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-a"), sourceVersion: 1, storeName: "snapshots", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "a".repeat(64) },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-a"), sourceVersion: 1, storeName: "files", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "b".repeat(64) }
      ],
      protectionGeneration: "generation-a", createdAt: "2026-12-10T00:00:00.000Z"
    }
  };
  const saved = await api.appendPersistentMigrationJournalEvent(factory, identity, {
    sequence: 1, eventId: identity.attemptId + ":1", attemptId: identity.attemptId,
    verificationId: identity.verificationId, step: "backups",
    type: "inspection-started", timestamp: "2026-12-10T00:00:00.000Z"
  }, { validateMigrationJournalTransitions: () => ({ ok: true }) });
  assert.equal(saved.ok, true);
  const read = await api.inspectPersistentMigrationJournal(factory, "owner-a", "archive-a", identity.attemptId, {
    validateMigrationJournalTransitions() { throw new Error("read-validator-crashed"); }
  });
  assert.equal(read.ok, false);
  assert.equal(read.code, "migration-journal-validation-failed");
  assert.match(read.reason, /read-validator-crashed/);
  assert.equal(read.readOnly, true);
});

test("persistent journal refuses to append over a malformed stored journal", async () => {
  const api = load();
  const factory = new FakeIndexedDBFactory();
  const identity = {
    ownerUserId: "owner-a", archiveId: "archive-a", attemptId: "attempt-malformed-existing",
    verificationId: "verification-a",
    context: {
      schemaVersion: 1, migrationId: "migration-malformed-existing", ownerUserId: "owner-a",
      archiveId: "archive-a",
      targetDbNames: [ownerTargetName("backups", "owner-a"), ownerTargetName("jobFiles", "owner-a")],
      sourceSnapshots: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-a"), sourceVersion: 1, storeName: "snapshots", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "a".repeat(64) },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-a"), sourceVersion: 1, storeName: "files", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "b".repeat(64) }
      ],
      protectionGeneration: "generation-a", createdAt: "2026-12-10T00:00:00.000Z"
    }
  };
  const db = await new Promise((resolve, reject) => {
    const request = factory.open("myshift_sajat_indexeddb_migration_journal_v1", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("attempts", { keyPath: "key" });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  await new Promise((resolve, reject) => {
    const tx = db.transaction("attempts", "readwrite");
    tx.objectStore("attempts").put({
      key: identity.ownerUserId.length + ":" + identity.ownerUserId +
        identity.archiveId.length + ":" + identity.archiveId + identity.attemptId,
      ownerUserId: identity.ownerUserId, archiveId: identity.archiveId,
      attemptId: identity.attemptId, verificationId: identity.verificationId,
      migrationId: identity.context.migrationId, context: identity.context,
      journal: { schemaVersion: 1, attemptId: identity.attemptId, events: null }
    });
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  db.close();
  const result = await api.appendPersistentMigrationJournalEvent(factory, identity, {
    sequence: 1, eventId: identity.attemptId + ":1", attemptId: identity.attemptId,
    verificationId: identity.verificationId, step: "backups",
    type: "inspection-started", timestamp: "2026-12-10T00:00:00.000Z"
  }, { validateMigrationJournalTransitions: () => ({ ok: true }) });
  assert.equal(result.ok, false);
  assert.equal(result.code, "migration-journal-existing-record-malformed");
});

test("persistent migration journal aborts cleanly when transition validation throws", async () => {
  const api = load();
  const factory = new FakeIndexedDBFactory();
  const identity = {
    ownerUserId: "owner-a", archiveId: "archive-a", attemptId: "attempt-validator-throws",
    verificationId: "verification-a",
    context: {
      schemaVersion: 1, migrationId: "migration-validator-throws", ownerUserId: "owner-a",
      archiveId: "archive-a",
      targetDbNames: [ownerTargetName("backups", "owner-a"), ownerTargetName("jobFiles", "owner-a")],
      sourceSnapshots: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-a"), sourceVersion: 1, storeName: "snapshots", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "a".repeat(64) },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-a"), sourceVersion: 1, storeName: "files", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "b".repeat(64) }
      ],
      protectionGeneration: "generation-a", createdAt: "2026-12-10T00:00:00.000Z"
    }
  };
  const result = await api.appendPersistentMigrationJournalEvent(factory, identity, {
    sequence: 1, eventId: "attempt-validator-throws:1", attemptId: identity.attemptId,
    verificationId: identity.verificationId, step: "backups",
    type: "inspection-started", timestamp: "2026-12-10T00:00:00.000Z"
  }, {
    validateMigrationJournalTransitions() { throw new Error("validator-crashed"); }
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "migration-journal-transition-validation-failed");
  assert.match(result.reason, /validator-crashed/);
  const read = await api.inspectPersistentMigrationJournal(factory, "owner-a", "archive-a", identity.attemptId, {
    validateMigrationJournalTransitions: () => ({ ok: true })
  });
  assert.equal(read.code, "migration-journal-not-found");
});

test("persistent migration journal rejects completion events without a recognized source step", async () => {
  const api = load();
  const factory = new FakeIndexedDBFactory();
  const identity = {
    ownerUserId: "owner-a", archiveId: "archive-a", attemptId: "attempt-invalid-step",
    verificationId: "verification-a",
    context: {
      schemaVersion: 1, migrationId: "migration-invalid-step", ownerUserId: "owner-a",
      archiveId: "archive-a",
      targetDbNames: [ownerTargetName("backups", "owner-a"), ownerTargetName("jobFiles", "owner-a")],
      sourceSnapshots: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-a"), sourceVersion: 1, storeName: "snapshots", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "a".repeat(64) },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-a"), sourceVersion: 1, storeName: "files", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "b".repeat(64) }
      ],
      protectionGeneration: "generation-a", createdAt: "2026-12-10T00:00:00.000Z"
    }
  };
  const result = await api.appendPersistentMigrationJournalEvent(factory, identity, {
    sequence: 1, eventId: "attempt-invalid-step:1", attemptId: identity.attemptId,
    verificationId: identity.verificationId, step: "unexpected-step",
    type: "inspection-finished", sourceSha256: "a".repeat(64),
    sourceRevision: "revision-a", timestamp: "2026-12-10T00:00:00.000Z"
  }, { validateMigrationJournalTransitions: () => ({ ok: true }) });
  assert.equal(result.ok, false);
  assert.equal(result.code, "migration-journal-must-start-with-inspection");
  assert.equal((await api.inspectPersistentMigrationJournal(factory, "owner-a", "archive-a", identity.attemptId, {
    validateMigrationJournalTransitions: () => ({ ok: true })
  })).code, "migration-journal-not-found");
});

test("persistent migration journal stores validated owner-bound phase transitions", async () => {
  const api = load();
  const migrationApi = loadMigrationApi();
  const factory = new FakeIndexedDBFactory();
  const identity = {
    ownerUserId: "owner-a",
    archiveId: "archive-a",
    attemptId: "attempt-a",
    verificationId: "verification-a",
    context: {
      schemaVersion: 1, migrationId: "migration-a", ownerUserId: "owner-a",
      archiveId: "archive-a", targetDbNames: [ownerTargetName("backups", "owner-a"), ownerTargetName("jobFiles", "owner-a")],
      sourceSnapshots: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-a"), sourceVersion: 1, storeName: "snapshots", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "a".repeat(64) },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-a"), sourceVersion: 1, storeName: "files", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "b".repeat(64) }
      ],
      protectionGeneration: "generation-a", createdAt: "2026-12-10T00:00:00.000Z"
    }
  };
  const phases = [
    ["inspection-started", {}],
    ["inspection-finished", { sourceRevision: "1:0:0:0", sourceSha256: "a".repeat(64) }],
    ["copy-started", {}],
    ["copy-finished", {}],
    ["verification-finished", {
      verified: true,
      sourceRevision: "1:0:0:0",
      targetRevision: "1:0:0:0",
      sourceSha256: "a".repeat(64),
      targetSha256: "a".repeat(64)
    }]
  ];
  for (let i = 0; i < phases.length; i += 1) {
    const [type, extra] = phases[i];
    const result = await api.appendPersistentMigrationJournalEvent(factory, identity, {
      sequence: i + 1,
      eventId: "attempt-a:" + (i + 1),
      attemptId: identity.attemptId,
      verificationId: identity.verificationId,
      step: "backups",
      type,
      timestamp: new Date(1700000000000 + i * 1000).toISOString(),
      ...extra
    }, migrationApi);
    assert.equal(result.ok, true, type);
  }
  const inspected = await api.inspectPersistentMigrationJournal(
    factory, identity.ownerUserId, identity.archiveId, identity.attemptId, migrationApi
  );
  assert.equal(inspected.ok, true);
  assert.equal(inspected.validation.stepStates.backups, "verified");
  assert.equal(inspected.validation.stepStates.jobFiles, "new");
  assert.equal(inspected.record.ownerUserId, identity.ownerUserId);
  assert.equal(inspected.record.archiveId, identity.archiveId);
  assert.equal(inspected.record.context.migrationId, "migration-a");
  assert.equal(inspected.record.migrationId, "migration-a");
  assert.equal(inspected.record.context.sourceSnapshots[0].sha256, "a".repeat(64));
  const journalDb = factory.dbs.get("myshift_sajat_indexeddb_migration_journal_v1");
  const journalStore = journalDb.stores.get("attempts");
  const key = Array.from(journalStore.rows.keys())[0];
  const tampered = journalStore.rows.get(key);
  tampered.context.sourceSnapshots[0].sha256 = "c".repeat(64);
  const rejected = await api.inspectPersistentMigrationJournal(
    factory, identity.ownerUserId, identity.archiveId, identity.attemptId, migrationApi
  );
  assert.equal(rejected.ok, false);
  assert.equal(rejected.code, "migration-journal-owner-binding-mismatch");
});

test("persistent migration journal fails closed when identity scanning is unsupported", async () => {
  const api = load();
  const migrationApi = loadMigrationApi();
  const factory = new FakeIndexedDBFactory();
  const journalDb = new FakeDatabase("myshift_sajat_indexeddb_migration_journal_v1", 1);
  journalDb.createObjectStore("attempts", { keyPath: "key" });
  journalDb.stores.get("attempts").getAll = undefined;
  factory.dbs.set(journalDb.name, journalDb);
  const identity = {
    ownerUserId: "owner-a", archiveId: "archive-a", attemptId: "attempt-no-getall",
    verificationId: "verification-a",
    context: {
      schemaVersion: 1, migrationId: "migration-no-getall", ownerUserId: "owner-a",
      archiveId: "archive-a",
      targetDbNames: [ownerTargetName("backups", "owner-a"), ownerTargetName("jobFiles", "owner-a")],
      sourceSnapshots: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-a"), sourceVersion: 1, storeName: "snapshots", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "a".repeat(64) },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-a"), sourceVersion: 1, storeName: "files", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "b".repeat(64) }
      ]
    }
  };
  const event = {
    sequence: 1, eventId: "attempt-no-getall:1", attemptId: identity.attemptId,
    verificationId: identity.verificationId, step: "backups",
    type: "inspection-started", timestamp: "2026-12-10T00:00:00.000Z"
  };
  const result = await api.appendPersistentMigrationJournalEvent(factory, identity, event, migrationApi);
  assert.equal(result.ok, false);
  assert.equal(result.code, "migration-journal-identity-scan-unavailable");
  assert.equal(journalDb.stores.get("attempts").rows.size, 0);
});

test("persistent migration journal rejects malformed identity scan results", async () => {
  const api = load();
  const migrationApi = loadMigrationApi();
  const factory = new FakeIndexedDBFactory();
  const journalDb = new FakeDatabase("myshift_sajat_indexeddb_migration_journal_v1", 1);
  journalDb.createObjectStore("attempts", { keyPath: "key" });
  journalDb.stores.get("attempts").getAll = function () {
    const request = {};
    this.tx.enqueue(() => { request.result = { unexpected: true }; if (request.onsuccess) request.onsuccess(); });
    return request;
  };
  factory.dbs.set(journalDb.name, journalDb);
  const identity = {
    ownerUserId: "owner-a", archiveId: "archive-a", attemptId: "attempt-malformed-scan",
    verificationId: "verification-a",
    context: {
      schemaVersion: 1, migrationId: "migration-malformed-scan", ownerUserId: "owner-a",
      archiveId: "archive-a",
      targetDbNames: [ownerTargetName("backups", "owner-a"), ownerTargetName("jobFiles", "owner-a")],
      sourceSnapshots: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-a"), sourceVersion: 1, storeName: "snapshots", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "a".repeat(64) },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-a"), sourceVersion: 1, storeName: "files", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "b".repeat(64) }
      ]
    }
  };
  const result = await api.appendPersistentMigrationJournalEvent(factory, identity, {
    sequence: 1, eventId: "attempt-malformed-scan:1", attemptId: identity.attemptId,
    verificationId: identity.verificationId, step: "backups",
    type: "inspection-started", timestamp: "2026-12-10T00:00:00.000Z"
  }, migrationApi);
  assert.equal(result.ok, false);
  assert.equal(result.code, "migration-journal-identity-scan-invalid");
  assert.equal(journalDb.stores.get("attempts").rows.size, 0);
});

test("persistent migration journal fails closed when the identity scan errors", async () => {
  const api = load();
  const migrationApi = loadMigrationApi();
  const factory = new FakeIndexedDBFactory();
  await api.appendPersistentMigrationLifecycleEvent(factory, {
    ownerUserId: "owner-a", archiveId: "archive-a", migrationId: "migration-scan-error"
  }, "prepared", migrationApi);
  const journalDb = factory.dbs.get("myshift_sajat_indexeddb_migration_journal_v1");
  journalDb.stores.get("attempts").getAll = function () {
    const failed = {};
    queueMicrotask(() => {
      failed.error = new Error("identity-scan-failed");
      if (failed.onerror) failed.onerror();
    });
    return failed;
  };
  const identity = {
    ownerUserId: "owner-a", archiveId: "archive-a", attemptId: "attempt-scan-error",
    verificationId: "verification-a",
    context: {
      schemaVersion: 1, migrationId: "migration-scan-error", ownerUserId: "owner-a",
      archiveId: "archive-a",
      targetDbNames: [ownerTargetName("backups", "owner-a"), ownerTargetName("jobFiles", "owner-a")],
      sourceSnapshots: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-a"), sourceVersion: 1, storeName: "snapshots", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "a".repeat(64) },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-a"), sourceVersion: 1, storeName: "files", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "b".repeat(64) }
      ],
      protectionGeneration: "generation-a", createdAt: "2026-12-10T00:00:00.000Z"
    }
  };
  const result = await api.appendPersistentMigrationJournalEvent(factory, identity, {
    sequence: 1, eventId: "attempt-scan-error:1", attemptId: identity.attemptId,
    verificationId: identity.verificationId, step: "backups",
    type: "inspection-started", timestamp: "2026-12-10T00:00:00.000Z"
  }, migrationApi);
  assert.equal(result.ok, false);
  assert.equal(result.code, "migration-journal-identity-scan-failed");
  const journal = await api.inspectPersistentMigrationJournal(
    factory, identity.ownerUserId, identity.archiveId, identity.attemptId, migrationApi
  );
  assert.equal(journal.ok, false);
  assert.equal(journal.code, "migration-journal-not-found");
});


test("migration identity scan ignores the separate lifecycle journal record", async () => {
  const api = load();
  const migrationApi = loadMigrationApi();
  const factory = new FakeIndexedDBFactory();
  const identity = {
    ownerUserId: "owner-a", archiveId: "archive-a", migrationId: "migration-shared",
  };
  const lifecycle = await api.appendPersistentMigrationLifecycleEvent(
    factory, identity, "prepared", migrationApi
  );
  assert.equal(lifecycle.ok, true);
  const attemptIdentity = {
    ...identity,
    attemptId: "attempt-a",
    verificationId: "verification-a",
    context: {
      schemaVersion: 1, migrationId: identity.migrationId, ownerUserId: identity.ownerUserId,
      archiveId: identity.archiveId,
      targetDbNames: [ownerTargetName("backups", "owner-a"), ownerTargetName("jobFiles", "owner-a")],
      sourceSnapshots: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-a"), sourceVersion: 1, storeName: "snapshots", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "a".repeat(64) },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-a"), sourceVersion: 1, storeName: "files", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "b".repeat(64) }
      ],
      protectionGeneration: "generation-a", createdAt: "2026-12-10T00:00:00.000Z"
    }
  };
  const attempt = await api.appendPersistentMigrationJournalEvent(factory, attemptIdentity, {
    sequence: 1, eventId: "attempt-a:1", attemptId: attemptIdentity.attemptId,
    verificationId: attemptIdentity.verificationId, step: "backups",
    type: "inspection-started", timestamp: "2026-12-10T00:00:01.000Z"
  }, migrationApi);
  assert.equal(attempt.ok, true);
});

test("persistent migration journal rejects a migration ID rebound to another attempt ID", async () => {
  const api = load();
  const migrationApi = loadMigrationApi();
  const factory = new FakeIndexedDBFactory();
  const identity = {
    ownerUserId: "owner-a", archiveId: "archive-a", attemptId: "attempt-first",
    verificationId: "verification-a",
    context: {
      schemaVersion: 1, migrationId: "migration-single-use", ownerUserId: "owner-a",
      archiveId: "archive-a",
      targetDbNames: [ownerTargetName("backups", "owner-a"), ownerTargetName("jobFiles", "owner-a")],
      sourceSnapshots: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-a"), sourceVersion: 1, storeName: "snapshots", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "a".repeat(64) },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-a"), sourceVersion: 1, storeName: "files", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "b".repeat(64) }
      ],
      protectionGeneration: "generation-a", createdAt: "2026-12-10T00:00:00.000Z"
    }
  };
  const first = await api.appendPersistentMigrationJournalEvent(factory, identity, {
    sequence: 1, eventId: "attempt-first:1", attemptId: identity.attemptId,
    verificationId: identity.verificationId, step: "backups",
    type: "inspection-started", timestamp: "2026-12-10T00:00:00.000Z"
  }, migrationApi);
  assert.equal(first.ok, true);
  const reboundIdentity = {
    ...identity,
    attemptId: "attempt-second",
    verificationId: "verification-b"
  };
  const rebound = await api.appendPersistentMigrationJournalEvent(factory, reboundIdentity, {
    sequence: 1, eventId: "attempt-second:1", attemptId: reboundIdentity.attemptId,
    verificationId: reboundIdentity.verificationId, step: "backups",
    type: "inspection-started", timestamp: "2026-12-10T00:00:01.000Z"
  }, migrationApi);
  assert.equal(rebound.ok, false);
  assert.equal(rebound.code, "migration-journal-migration-id-already-bound");
  const journal = await api.inspectPersistentMigrationJournal(
    factory, identity.ownerUserId, identity.archiveId, identity.attemptId, migrationApi
  );
  assert.equal(journal.ok, true);
  assert.equal(journal.record.migrationId, "migration-single-use");
});

test("persistent migration journal binds one attempt ID to exactly one migration ID", async () => {
  const api = load();
  const migrationApi = loadMigrationApi();
  const factory = new FakeIndexedDBFactory();
  const identity = {
    ownerUserId: "owner-a", archiveId: "archive-a", attemptId: "attempt-bound",
    verificationId: "verification-a",
    context: {
      schemaVersion: 1, migrationId: "migration-original", ownerUserId: "owner-a",
      archiveId: "archive-a",
      targetDbNames: [ownerTargetName("backups", "owner-a"), ownerTargetName("jobFiles", "owner-a")],
      sourceSnapshots: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-a"), sourceVersion: 1, storeName: "snapshots", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "a".repeat(64) },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-a"), sourceVersion: 1, storeName: "files", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "b".repeat(64) }
      ],
      protectionGeneration: "generation-a", createdAt: "2026-12-10T00:00:00.000Z"
    }
  };
  const first = await api.appendPersistentMigrationJournalEvent(factory, identity, {
    sequence: 1, eventId: "attempt-bound:1", attemptId: identity.attemptId,
    verificationId: identity.verificationId, step: "backups",
    type: "inspection-started", timestamp: "2026-12-10T00:00:00.000Z"
  }, migrationApi);
  assert.equal(first.ok, true);
  const rebound = await api.appendPersistentMigrationJournalEvent(factory, {
    ...identity,
    context: { ...identity.context, migrationId: "migration-other" }
  }, {
    sequence: 2, eventId: "attempt-bound:2", attemptId: identity.attemptId,
    verificationId: identity.verificationId, step: "backups",
    type: "inspection-finished", sourceRevision: "1:0:0:0",
    sourceSha256: "a".repeat(64), timestamp: "2026-12-10T00:00:01.000Z"
  }, migrationApi);
  assert.equal(rebound.ok, false);
  assert.equal(rebound.code, "migration-journal-identity-conflict");
  const persisted = await api.inspectPersistentMigrationJournal(
    factory, identity.ownerUserId, identity.archiveId, identity.attemptId, migrationApi
  );
  assert.equal(persisted.ok, true);
  assert.equal(persisted.record.migrationId, "migration-original");
});

test("persistent migration journal rejects owner identity changes and invalid event order", async () => {
  const api = load();
  const migrationApi = loadMigrationApi();
  const factory = new FakeIndexedDBFactory();
  const identity = {
    ownerUserId: "owner-a",
    archiveId: "archive-a",
    attemptId: "attempt-a",
    verificationId: "verification-a",
    context: {
      schemaVersion: 1, migrationId: "migration-a", ownerUserId: "owner-a",
      archiveId: "archive-a", targetDbNames: [ownerTargetName("backups", "owner-a"), ownerTargetName("jobFiles", "owner-a")],
      sourceSnapshots: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-a"), sourceVersion: 1, storeName: "snapshots", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "a".repeat(64) },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-a"), sourceVersion: 1, storeName: "files", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "b".repeat(64) }
      ],
      protectionGeneration: "generation-a", createdAt: "2026-12-10T00:00:00.000Z"
    }
  };
  const first = await api.appendPersistentMigrationJournalEvent(factory, identity, {
    sequence: 1, eventId: "attempt-a:1", attemptId: "attempt-a",
    verificationId: "verification-a", step: "backups",
    type: "inspection-started", timestamp: new Date(1700000000000).toISOString()
  }, migrationApi);
  assert.equal(first.ok, true);
  const switched = await api.appendPersistentMigrationJournalEvent(factory, {
    ...identity, ownerUserId: "owner-b"
  }, {
    sequence: 2, eventId: "attempt-a:2", attemptId: "attempt-a",
    verificationId: "verification-a", step: "backups",
    type: "inspection-finished", timestamp: new Date(1700000001000).toISOString()
  }, migrationApi);
  assert.equal(switched.ok, false);
  assert.equal(switched.code, "migration-journal-identity-conflict");
  const invalidOrder = await api.appendPersistentMigrationJournalEvent(factory, identity, {
    sequence: 2, eventId: "attempt-a:2", attemptId: "attempt-a",
    verificationId: "verification-a", step: "backups",
    type: "copy-started", timestamp: new Date(1700000001000).toISOString()
  }, migrationApi);
  assert.equal(invalidOrder.ok, false);
  assert.equal(invalidOrder.code, "migration-journal-transition-rejected");
});

test("record set SHA-256 changes when a Blob payload changes", async () => {
  const api = load();
  const first = await api.hashRecordSet([{ id: "file-1", blob: new Blob(["alpha"], { type: "application/pdf" }) }]);
  const second = await api.hashRecordSet([{ id: "file-1", blob: new Blob(["bravo"], { type: "application/pdf" }) }]);
  const same = await api.hashRecordSet([{ id: "file-1", blob: new Blob(["alpha"], { type: "application/pdf" }) }]);
  const normalized = await api.hashRecordSet([{ id: "file-1", blob: await new Blob(["alpha"], { type: "application/pdf" }).arrayBuffer() }]);
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.equal(first, same);
  assert.equal(first, normalized);
  assert.notEqual(first, second);
});

test("persistent recovery inspection is read-only and refuses reused attempts", async () => {
  const api = load();
  const factory = new FakeIndexedDBFactory();
  const identity = {
    ownerUserId: "owner-a", archiveId: "archive-a",
    attemptId: "attempt-old", verificationId: "verify-old",
    context: {
      schemaVersion: 1, migrationId: "migration-old", ownerUserId: "owner-a",
      archiveId: "archive-a",
      targetDbNames: [ownerTargetName("backups", "owner-a"), ownerTargetName("jobFiles", "owner-a")],
      sourceSnapshots: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-a"), sourceVersion: 1, storeName: "snapshots", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "a".repeat(64) },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-a"), sourceVersion: 1, storeName: "files", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "b".repeat(64) }
      ],
      protectionGeneration: "generation-a", createdAt: "2026-12-10T00:00:00.000Z"
    }
  };
  const migrationApi = {
    validateMigrationJournalTransitions: () => ({ ok: true, stepStates: { backups: "inspecting", jobFiles: "new" } }),
    isMigrationPreflightRevalidated: () => true,
    isComparisonSafeForMigration: () => true,
    classifyMigrationRecoveryAttempt: input => {
      assert.equal(input.previousJournal.attemptId, "attempt-old");
      assert.equal(input.currentJournal.attemptId, "attempt-new");
      assert.equal(input.currentJournal.events.length, 0);
      return "manual-recovery-review-required";
    }
  };
  const saved = await api.appendPersistentMigrationJournalEvent(factory, identity, {
    sequence: 1, eventId: "attempt-old:1", attemptId: "attempt-old",
    verificationId: "verify-old", step: "backups",
    type: "inspection-started", timestamp: "2026-12-10T00:00:01.000Z"
  }, migrationApi);
  assert.equal(saved.ok, true);
  const result = await api.inspectPersistentMigrationRecovery(factory, {
    ownerUserId: "owner-a", archiveId: "archive-a", migrationId: "migration-old",
    previousAttemptId: "attempt-old", nextAttemptId: "attempt-new",
    previousPreflight: {}, currentPreflight: {},
    currentTargets: { backups: { exists: false }, jobFiles: { exists: false } }
  }, migrationApi);
  assert.equal(result.ok, true);
  assert.equal(result.classification, "manual-recovery-review-required");
  assert.equal(result.resumeAllowed, false);
  assert.equal(result.restartFromEmptyAllowed, false);
  assert.equal(result.manualReviewRequired, true);
  assert.equal(result.readOnly, true);
  assert.equal(result.writesJournal, false);
  assert.equal(result.createsTargets, false);
  assert.equal(result.previousMigrationId, "migration-old");
});


test("recovery inspector never authorizes restart when only one target database exists", async () => {
  const api = load();
  const factory = new FakeIndexedDBFactory();
  const partialTarget = new FakeDatabase(ownerTargetName("backups", "owner-partial"), 1);
  const partialStore = partialTarget.createObjectStore("snapshots", { keyPath: "id" });
  partialStore.rows.set("preserve-me", { id: "preserve-me", value: "manual review fixture" });
  factory.dbs.set(partialTarget.name, partialTarget);

  const identity = {
    ownerUserId: "owner-partial", archiveId: "archive-partial",
    attemptId: "attempt-partial-old", verificationId: "verify-partial-old",
    context: {
      schemaVersion: 1, migrationId: "migration-partial", ownerUserId: "owner-partial",
      archiveId: "archive-partial",
      targetDbNames: [ownerTargetName("backups", "owner-partial"), ownerTargetName("jobFiles", "owner-partial")],
      sourceSnapshots: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-partial"), sourceVersion: 1, storeName: "snapshots", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "a".repeat(64) },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-partial"), sourceVersion: 1, storeName: "files", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "b".repeat(64) }
      ],
      protectionGeneration: "generation-partial", createdAt: "2026-12-10T00:00:00.000Z"
    }
  };
  const migrationApi = {
    validateMigrationJournalTransitions: () => ({ ok: true, stepStates: { backups: "inspecting", jobFiles: "new" } }),
    isMigrationPreflightRevalidated: () => true,
    isComparisonSafeForMigration: () => true,
    classifyMigrationRecoveryAttempt: input => {
      assert.equal(input.previousJournal.attemptId, "attempt-partial-old");
      assert.deepEqual(input.currentTargets, {
        backups: { exists: true }, jobFiles: { exists: false }
      });
      // Even an overly permissive classifier cannot override the two-target empty gate.
      return "safe-to-restart-from-empty";
    },
    inspectExistingMigrationTargets: async () => ({
      readOnly: true, ready: true,
      databases: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-partial"), storeName: "snapshots", status: "target-exact-match", recordCount: 0, uniqueIdCount: 0, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0, comparison: { ok: true, sourceCount: 1, targetCount: 1, missingIds: [], mismatchedIds: [], extraIds: [] } },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-partial"), storeName: "files", status: "target-missing" }
      ]
    })
  };
  const saved = await api.appendPersistentMigrationJournalEvent(factory, identity, {
    sequence: 1, eventId: "attempt-partial-old:1", attemptId: "attempt-partial-old",
    verificationId: "verify-partial-old", step: "backups",
    type: "inspection-started", timestamp: "2026-12-10T00:00:01.000Z"
  }, migrationApi);
  assert.equal(saved.ok, true);

  const result = await api.inspectPersistentMigrationRecovery(factory, {
    ownerUserId: "owner-partial", archiveId: "archive-partial", migrationId: "migration-partial",
    previousAttemptId: "attempt-partial-old", nextAttemptId: "attempt-partial-new",
    previousPreflight: {}, currentPreflight: {},
    currentTargets: { backups: { exists: true }, jobFiles: { exists: false } }
  }, migrationApi);

  assert.equal(result.ok, false);
  assert.equal(result.code, "recovery-target-content-review-required");
  assert.equal(result.classification, "manual-recovery-review-required");
  assert.equal(result.resumeAllowed, undefined);
  assert.equal(result.restartFromEmptyAllowed, false);
  assert.equal(result.manualReviewRequired, true);
  assert.equal(result.readOnly, true);
  assert.equal(result.createsTargets, false);
  assert.equal(result.writesJournal, false);
  assert.equal(result.deletesLegacyData, false);
  assert.deepEqual(Array.from(partialStore.rows.values()), [
    { id: "preserve-me", value: "manual review fixture" }
  ]);
  assert.equal((await factory.databases()).some(row => row.name === ownerTargetName("jobFiles", "owner-partial")), false);
});


test("recovery inspector requires manual review when both targets exist after an incomplete journal", async () => {
  const api = load();
  const factory = new FakeIndexedDBFactory();
  const backupsTarget = new FakeDatabase(ownerTargetName("backups", "owner-both-targets"), 1);
  const backupsStore = backupsTarget.createObjectStore("snapshots", { keyPath: "id" });
  backupsStore.rows.set("backup-kept", { id: "backup-kept", value: "preserve backup target" });
  factory.dbs.set(backupsTarget.name, backupsTarget);
  const filesTarget = new FakeDatabase(ownerTargetName("jobFiles", "owner-both-targets"), 1);
  const filesStore = filesTarget.createObjectStore("files", { keyPath: "id" });
  filesStore.rows.set("file-kept", { id: "file-kept", value: "preserve file target" });
  factory.dbs.set(filesTarget.name, filesTarget);

  const identity = {
    ownerUserId: "owner-both-targets", archiveId: "archive-both-targets",
    attemptId: "attempt-both-old", verificationId: "verify-both-old",
    context: {
      schemaVersion: 1, migrationId: "migration-both", ownerUserId: "owner-both-targets",
      archiveId: "archive-both-targets",
      targetDbNames: [ownerTargetName("backups", "owner-both-targets"), ownerTargetName("jobFiles", "owner-both-targets")],
      sourceSnapshots: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-both-targets"), sourceVersion: 1, storeName: "snapshots", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "c".repeat(64) },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-both-targets"), sourceVersion: 1, storeName: "files", recordCount: 0, blobCount: 0, blobBytes: 0, sha256: "d".repeat(64) }
      ],
      protectionGeneration: "generation-both", createdAt: "2026-12-10T00:00:00.000Z"
    }
  };
  const migrationApi = {
    validateMigrationJournalTransitions: () => ({ ok: true, stepStates: { backups: "inspecting", jobFiles: "new" } }),
    isMigrationPreflightRevalidated: (previous, current) => previous !== current,
    classifyMigrationRecoveryAttempt: input => {
      assert.deepEqual(input.currentTargets, {
        backups: {
          exists: true, inspected: true, recordCount: 1, uniqueIdCount: 1,
          missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0
        },
        jobFiles: {
          exists: true, inspected: true, recordCount: 1, uniqueIdCount: 1,
          missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0
        }
      });
      assert.equal(input.currentPreflight.comparisons.backups.status, "complete");
      assert.equal(input.currentPreflight.comparisons.jobFiles.status, "complete");
      return "already-migrated-verified";
    },
    inspectExistingMigrationTargets: async () => ({
      readOnly: true, ready: true,
      databases: [
        { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-both-targets"), storeName: "snapshots", status: "target-exact-match", recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0, comparison: { ok: true, sourceCount: 1, targetCount: 1, missingIds: [], mismatchedIds: [], extraIds: [] } },
        { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-both-targets"), storeName: "files", status: "target-exact-match", recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0, comparison: { ok: true, sourceCount: 1, targetCount: 1, missingIds: [], mismatchedIds: [], extraIds: [] } }
      ]
    })
  };
  const saved = await api.appendPersistentMigrationJournalEvent(factory, identity, {
    sequence: 1, eventId: "attempt-both-old:1", attemptId: "attempt-both-old",
    verificationId: "verify-both-old", step: "backups",
    type: "inspection-started", timestamp: "2026-12-10T00:00:01.000Z"
  }, migrationApi);
  assert.equal(saved.ok, true);

  const result = await api.inspectPersistentMigrationRecovery(factory, {
    ownerUserId: "owner-both-targets", archiveId: "archive-both-targets", migrationId: "migration-both",
    previousAttemptId: "attempt-both-old", nextAttemptId: "attempt-both-new",
    previousPreflight: {}, currentPreflight: {},
    currentTargets: { backups: { exists: true }, jobFiles: { exists: true } }
  }, migrationApi);

  assert.equal(result.ok, false);
  assert.equal(result.code, "recovery-target-journal-hash-binding-review-required");
  assert.equal(result.classification, "manual-recovery-review-required");
  assert.equal(result.targetStatus, "target-journal-hash-binding-mismatch");
  assert.equal(result.resumeAllowed, undefined);
  assert.equal(result.restartFromEmptyAllowed, false);
  assert.equal(result.manualReviewRequired, true);
  assert.equal(result.readOnly, true);
  assert.equal(result.createsTargets, false);
  assert.equal(result.writesJournal, false);
  assert.equal(result.deletesLegacyData, false);
  assert.deepEqual(Array.from(backupsStore.rows.values()), [
    { id: "backup-kept", value: "preserve backup target" }
  ]);
  assert.deepEqual(Array.from(filesStore.rows.values()), [
    { id: "file-kept", value: "preserve file target" }
  ]);
});

test("copy engine fails closed for malformed plans without opening IndexedDB", async () => {
  const api = load();
  let opens = 0;
  const result = await api.copyIndexedDBTargets({
    open() { opens += 1; },
    databases: async () => []
  }, {
    copyPlan: { ok: true, ownerUserId: "owner-a", databases: null },
    attemptId: "attempt-a",
    migrationId: "migration-a",
    verificationId: "verification-a",
    getProtectionSnapshot: async () => ({ status: "quiesced" }),
    verifyPersistedArchive: async () => ({ ok: true })
  }, {
    readDatabaseRecords: async () => ({}),
    compareRecords: async () => ({ ok: true }),
    inspectRecordSet: () => ({ ok: true }),
    isSupportedLegacyStoreSchema: () => true,
    isComparisonSafeForMigration: () => true,
    validateMigrationJournalTransitions: () => ({ ok: true }),
    validateMigrationLifecycleJournal: loadMigrationApi().validateMigrationLifecycleJournal
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "indexeddb-copy-recovery-required");
  assert.equal(result.reason, "reviewed-copy-plan-required");
  assert.equal(opens, 0);
});

function makeCompletePreflight() {
  const databases = [
    { sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-a"), storeName: "snapshots", sourceExists: true, targetExists: false, status: "inspected-ready", sourceVersion: 1, recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0 },
    { sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-a"), storeName: "files", sourceExists: true, targetExists: false, status: "inspected-ready", sourceVersion: 1, recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0 }
  ];
  const comparison = () => ({ ok: true, incomplete: false, status: "complete", sourceCount: 1, targetCount: 1, missingIds: [], mismatchedIds: [], extraIds: [] });
  return {
    inventory: { supported: true, ownerUserId: "owner-a", readOnly: true, ready: true, databases },
    comparisons: { backups: comparison(), jobFiles: comparison() }
  };
}

test("recovery target classification blocks partial and changed target inventories", () => {
  const api = loadMigrationApi();
  const preflight = makeCompletePreflight();
  const partial = api.classifyMigrationTarget({
    sourcePreflight: preflight,
    sourceName: "myshift_auto_backups_v1",
    targetInventory: { exists: true, inspected: true, recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 1 },
    comparison: { ok: true, incomplete: false, status: "complete", sourceCount: 1, targetCount: 1, missingIds: [], mismatchedIds: [], extraIds: [] }
  });
  const missing = api.classifyMigrationTarget({
    sourcePreflight: preflight,
    sourceName: "myshift_job_file_v1",
    targetInventory: { exists: false },
    comparison: null
  });
  assert.equal(partial, "target-conflict-review-required");
  assert.equal(missing, "target-missing");
});

test("recovery inspector rejects incomplete target inventory before opening journal storage", async () => {
  const api = load();
  let opens = 0;
  const result = await api.inspectPersistentMigrationRecovery({
    open() { opens += 1; },
    databases: async () => []
  }, {
    ownerUserId: "owner-a", archiveId: "archive-a", migrationId: "migration-a",
    previousAttemptId: "old", nextAttemptId: "new",
    previousPreflight: {}, currentPreflight: {}, currentTargets: { backups: { exists: false } }
  }, {
    validateMigrationJournalTransitions: () => ({ ok: true }),
    classifyMigrationRecoveryAttempt: () => "safe-to-restart-from-empty",
    isMigrationPreflightRevalidated: () => true
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "migration-recovery-inspection-input-invalid");
  assert.equal(result.readOnly, true);
  assert.equal(opens, 0);
});


test("recovery inspector reports unavailable inventory when IndexedDB enumeration rejects", async () => {
  const api = load();
  let opens = 0;
  const result = await api.inspectPersistentMigrationRecovery({
    open() { opens += 1; },
    databases: async () => { throw new Error("simulated-inventory-denied"); }
  }, {
    ownerUserId: "owner-a", archiveId: "archive-a", migrationId: "migration-a",
    previousAttemptId: "attempt-old", nextAttemptId: "attempt-new",
    previousPreflight: {}, currentPreflight: {},
    currentTargets: { backups: { exists: false }, jobFiles: { exists: false } }
  }, {
    validateMigrationJournalTransitions: () => ({ ok: true }),
    classifyMigrationRecoveryAttempt: () => "safe-to-restart-from-empty",
    isMigrationPreflightRevalidated: () => true
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "recovery-target-inventory-unavailable");
  assert.match(result.reason, /simulated-inventory-denied/);
  assert.equal(result.restartFromEmptyAllowed, undefined);
  assert.equal(result.readOnly, true);
  assert.equal(result.createsTargets, false);
  assert.equal(result.writesJournal, false);
  assert.equal(opens, 0);
});

test("recovery inspector rejects non-array IndexedDB inventory", async () => {
  const api = load();
  const result = await api.inspectPersistentMigrationRecovery({
    open() { throw new Error("journal-open-must-not-run"); },
    databases: async () => null
  }, {
    ownerUserId: "owner-a", archiveId: "archive-a", migrationId: "migration-a",
    previousAttemptId: "attempt-old", nextAttemptId: "attempt-new",
    previousPreflight: {}, currentPreflight: {},
    currentTargets: { backups: { exists: false }, jobFiles: { exists: false } }
  }, {
    validateMigrationJournalTransitions: () => ({ ok: true }),
    classifyMigrationRecoveryAttempt: () => "safe-to-restart-from-empty",
    isMigrationPreflightRevalidated: () => true
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "recovery-target-inventory-unavailable");
  assert.equal(result.restartFromEmptyAllowed, undefined);
  assert.equal(result.readOnly, true);
  assert.equal(result.createsTargets, false);
  assert.equal(result.writesJournal, false);
});

test("recovery inspector rejects caller-reported missing targets that exist in IndexedDB", async () => {
  const api = load();
  const factory = new FakeIndexedDBFactory();
  const existingTarget = new FakeDatabase(ownerTargetName("backups", "owner-a"), 1);
  existingTarget.createObjectStore("snapshots", { keyPath: "id" });
  factory.dbs.set(existingTarget.name, existingTarget);
  const result = await api.inspectPersistentMigrationRecovery(factory, {
    ownerUserId: "owner-a", archiveId: "archive-a", migrationId: "migration-a",
    previousAttemptId: "attempt-old", nextAttemptId: "attempt-new",
    previousPreflight: {}, currentPreflight: {},
    currentTargets: { backups: { exists: false }, jobFiles: { exists: false } }
  }, {
    validateMigrationJournalTransitions: () => ({ ok: true }),
    classifyMigrationRecoveryAttempt: () => "safe-to-restart-from-empty",
    isMigrationPreflightRevalidated: () => true
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "recovery-target-inventory-stale-or-mismatched");
  assert.equal(result.restartFromEmptyAllowed, false);
  assert.equal(result.manualReviewRequired, true);
  assert.deepEqual({ ...result.actualTargets }, { backups: true, jobFiles: false });
  assert.equal(result.writesJournal, false);
  assert.equal(result.createsTargets, false);
});

test("recovery classifier permits restart only when both target databases are absent", () => {
  const api = loadMigrationApi();
  const previousPreflight = makeCompletePreflight();
  const currentPreflight = makeCompletePreflight();
  const previousJournal = {
    schemaVersion: 1,
    attemptId: "attempt-old",
    events: [{
      sequence: 1, eventId: "attempt-old:1", attemptId: "attempt-old",
      verificationId: "verification-old", step: "backups",
      type: "inspection-started", timestamp: "2026-12-10T00:00:00.000Z"
    }]
  };
  const currentJournal = { schemaVersion: 1, attemptId: "attempt-new", events: [] };
  const missingTargets = {
    backups: { exists: false },
    jobFiles: { exists: false }
  };
  assert.equal(api.classifyMigrationRecoveryAttempt({
    previousJournal, currentJournal, previousPreflight, currentPreflight,
    currentTargets: missingTargets
  }), "safe-to-restart-from-empty");

  const exactTargets = {
    backups: { exists: true, inspected: true, recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0 },
    jobFiles: { exists: true, inspected: true, recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0 }
  };
  assert.equal(api.classifyMigrationRecoveryAttempt({
    previousJournal, currentJournal, previousPreflight, currentPreflight,
    currentTargets: exactTargets
  }), "already-migrated-verified");
  assert.notEqual(api.classifyMigrationRecoveryAttempt({
    previousJournal, currentJournal, previousPreflight, currentPreflight,
    currentTargets: exactTargets
  }), "safe-to-restart-from-empty");
});


test("restore requires the matching target-verified lifecycle before creating restore targets", async () => {
  const api = load();
  const factory = new FakeIndexedDBFactory();
  const envelope = {
    schemaVersion: 1, ownerUserId: "owner-a", archiveId: "archive-a",
    records: { backups: [], jobFiles: [] },
    sources: {
      backups: { databaseName: "myshift_auto_backups_v1", storeName: "snapshots", recordCount: 0, uniqueIdCount: 0, blobCount: 0, blobBytes: 0 },
      jobFiles: { databaseName: "myshift_job_file_v1", storeName: "files", recordCount: 0, uniqueIdCount: 0, blobCount: 0, blobBytes: 0 }
    }
  };
  const result = await api.restoreOwnerArchiveToIsolatedTargets(factory, {
    ownerUserId: "owner-a", archiveId: "archive-a", migrationId: "migration-a",
    protectionGeneration: "generation-a",
    getProtectionSnapshot: async () => ({
      state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
      sessionUserId: "owner-a", ownerUserId: "owner-a", generation: "generation-a"
    }),
    readPersistedArchive: async () => ({ ok: true, envelope }),
    verifyPersistedArchive: async () => ({
      ok: true, ownerArchive: { ownerUserId: "owner-a", archiveId: "archive-a" }
    })
  }, {
    compareRecords: async () => ({ ok: true }),
    inspectRecordSet: records => ({
      ok: true, recordCount: records.length, uniqueIdCount: records.length,
      blobCount: 0, blobBytes: 0
    }),
    isComparisonSafeForMigration: () => true,
    validateMigrationLifecycleJournal: loadMigrationApi().validateMigrationLifecycleJournal,
    isSupportedLegacyStoreSchema: () => true,
    readDatabaseRecords: async () => ({})
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "restore-requires-matching-target-verified-lifecycle");
  const names = new Set((await factory.databases()).map(row => row.name));
  assert.equal(names.has("myshift_sajat_restore_auto_backups_v1"), false);
  assert.equal(names.has("myshift_sajat_restore_job_file_v1"), false);
});

test("restore refuses a lifecycle journal from a different migration ID", async () => {
  const api = load();
  const migrationApi = loadMigrationApi();
  const factory = new FakeIndexedDBFactory();
  const originalIdentity = { ownerUserId: "owner-a", archiveId: "archive-a", migrationId: "migration-original" };
  for (const state of ["prepared", "target-created", "records-copied", "target-verified"]) {
    const event = await api.appendPersistentMigrationLifecycleEvent(factory, originalIdentity, state, migrationApi);
    assert.equal(event.ok, true, state);
  }
  const envelope = {
    schemaVersion: 1, ownerUserId: "owner-a", archiveId: "archive-a",
    records: { backups: [], jobFiles: [] },
    sources: {
      backups: { databaseName: "myshift_auto_backups_v1", storeName: "snapshots", recordCount: 0, uniqueIdCount: 0, blobCount: 0, blobBytes: 0 },
      jobFiles: { databaseName: "myshift_job_file_v1", storeName: "files", recordCount: 0, uniqueIdCount: 0, blobCount: 0, blobBytes: 0 }
    }
  };
  const result = await api.restoreOwnerArchiveToIsolatedTargets(factory, {
    ownerUserId: "owner-a", archiveId: "archive-a", migrationId: "migration-other",
    protectionGeneration: "generation-a",
    getProtectionSnapshot: async () => ({
      state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
      sessionUserId: "owner-a", ownerUserId: "owner-a", generation: "generation-a"
    }),
    readPersistedArchive: async () => ({ ok: true, envelope }),
    verifyPersistedArchive: async () => ({
      ok: true, ownerArchive: { ownerUserId: "owner-a", archiveId: "archive-a" }
    })
  }, {
    compareRecords: async () => ({ ok: true }),
    inspectRecordSet: records => ({
      ok: true, recordCount: records.length, uniqueIdCount: records.length,
      blobCount: 0, blobBytes: 0
    }),
    isComparisonSafeForMigration: () => true,
    isSupportedLegacyStoreSchema: () => true,
    validateMigrationLifecycleJournal: migrationApi.validateMigrationLifecycleJournal,
    readDatabaseRecords: async () => ({})
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "restore-requires-matching-target-verified-lifecycle");
  const names = new Set((await factory.databases()).map(row => row.name));
  assert.equal(names.has("myshift_sajat_restore_auto_backups_v1"), false);
  assert.equal(names.has("myshift_sajat_restore_job_file_v1"), false);
  const original = await api.readPersistentMigrationLifecycle(factory, originalIdentity, migrationApi);
  assert.equal(original.validation.state, "target-verified");
});

test("restore target-open failure records recovery-required in the matching lifecycle", async () => {
  const api = load();
  const migrationApi = loadMigrationApi();
  const factory = new FakeIndexedDBFactory();
  const identity = { ownerUserId: "owner-a", archiveId: "archive-a", migrationId: "migration-a" };
  for (const state of ["prepared", "target-created", "records-copied", "target-verified"]) {
    const event = await api.appendPersistentMigrationLifecycleEvent(factory, identity, state, migrationApi);
    assert.equal(event.ok, true, state);
  }
  const envelope = {
    schemaVersion: 1, ownerUserId: "owner-a", archiveId: "archive-a",
    records: { backups: [], jobFiles: [] },
    sources: {
      backups: { databaseName: "myshift_auto_backups_v1", storeName: "snapshots", recordCount: 0, uniqueIdCount: 0, blobCount: 0, blobBytes: 0 },
      jobFiles: { databaseName: "myshift_job_file_v1", storeName: "files", recordCount: 0, uniqueIdCount: 0, blobCount: 0, blobBytes: 0 }
    }
  };
  const originalOpen = factory.open.bind(factory);
  factory.open = (name, version) => {
    if (name === "myshift_sajat_restore_auto_backups_v1") throw new Error("simulated-target-open-failure");
    return originalOpen(name, version);
  };
  const result = await api.restoreOwnerArchiveToIsolatedTargets(factory, {
    ...identity, protectionGeneration: "generation-a",
    getProtectionSnapshot: async () => ({
      state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
      sessionUserId: "owner-a", ownerUserId: "owner-a", generation: "generation-a"
    }),
    readPersistedArchive: async () => ({ ok: true, envelope }),
    verifyPersistedArchive: async () => ({
      ok: true, ownerArchive: { ownerUserId: "owner-a", archiveId: "archive-a" }
    })
  }, {
    compareRecords: async () => ({ ok: true }),
    inspectRecordSet: records => ({
      ok: true, recordCount: records.length, uniqueIdCount: records.length,
      blobCount: 0, blobBytes: 0
    }),
    isComparisonSafeForMigration: () => true,
    isSupportedLegacyStoreSchema: () => true,
    validateMigrationLifecycleJournal: migrationApi.validateMigrationLifecycleJournal,
    readDatabaseRecords: async () => ({})
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /simulated-target-open-failure/);
  const lifecycle = await api.readPersistentMigrationLifecycle(factory, identity, migrationApi);
  assert.equal(lifecycle.ok, true);
  assert.equal(lifecycle.validation.state, "recovery-required");
});

test("restore refuses committed and recovery-required lifecycle journals", async () => {
  const api = load();
  const migrationApi = loadMigrationApi();
  const statesToReject = [
    ["prepared", "target-created", "recovery-required"],
    ["prepared", "target-created", "records-copied", "target-verified", "restore-verified", "committed"]
  ];
  for (const states of statesToReject) {
    const factory = new FakeIndexedDBFactory();
    const identity = { ownerUserId: "owner-a", archiveId: "archive-a", migrationId: "migration-a" };
    for (const state of states) {
      const event = await api.appendPersistentMigrationLifecycleEvent(factory, identity, state, migrationApi);
      assert.equal(event.ok, true, state);
    }
    const envelope = {
      schemaVersion: 1, ownerUserId: "owner-a", archiveId: "archive-a",
      records: { backups: [], jobFiles: [] },
      sources: {
        backups: { databaseName: "myshift_auto_backups_v1", storeName: "snapshots", recordCount: 0, uniqueIdCount: 0, blobCount: 0, blobBytes: 0 },
        jobFiles: { databaseName: "myshift_job_file_v1", storeName: "files", recordCount: 0, uniqueIdCount: 0, blobCount: 0, blobBytes: 0 }
      }
    };
    const result = await api.restoreOwnerArchiveToIsolatedTargets(factory, {
      ...identity, protectionGeneration: "generation-a",
      getProtectionSnapshot: async () => ({
        state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
        sessionUserId: "owner-a", ownerUserId: "owner-a", generation: "generation-a"
      }),
      readPersistedArchive: async () => ({ ok: true, envelope }),
      verifyPersistedArchive: async () => ({
        ok: true, ownerArchive: { ownerUserId: "owner-a", archiveId: "archive-a" }
      })
    }, {
      compareRecords: async () => ({ ok: true }),
      inspectRecordSet: records => ({
        ok: true, recordCount: records.length, uniqueIdCount: records.length,
        blobCount: 0, blobBytes: 0
      }),
      isComparisonSafeForMigration: () => true,
      validateMigrationLifecycleJournal: migrationApi.validateMigrationLifecycleJournal,
      isSupportedLegacyStoreSchema: () => true,
      readDatabaseRecords: async () => ({})
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "restore-requires-matching-target-verified-lifecycle");
    const names = new Set((await factory.databases()).map(row => row.name));
    assert.equal(names.has("myshift_sajat_restore_auto_backups_v1"), false);
    assert.equal(names.has("myshift_sajat_restore_job_file_v1"), false);
  }
});

test("restore reports recovery-required when commit append fails after restore verification", async () => {
  const api = load();
  const baseMigrationApi = loadMigrationApi();
  const migrationApi = {
    ...baseMigrationApi,
    validateMigrationLifecycleJournal(journal) {
      const result = baseMigrationApi.validateMigrationLifecycleJournal(journal);
      if (result.ok && result.state === "committed") {
        return { ...result, ok: false, status: "simulated-commit-append-failure" };
      }
      return result;
    }
  };
  const factory = new FakeIndexedDBFactory();
  const identity = { ownerUserId: "owner-a", archiveId: "archive-a", migrationId: "migration-a" };
  for (const state of ["prepared", "target-created", "records-copied", "target-verified"]) {
    assert.equal((await api.appendPersistentMigrationLifecycleEvent(factory, identity, state, migrationApi)).ok, true);
  }
  const envelope = {
    schemaVersion: 1, ownerUserId: "owner-a", archiveId: "archive-a",
    records: { backups: [], jobFiles: [] },
    sources: {
      backups: { databaseName: "myshift_auto_backups_v1", storeName: "snapshots", recordCount: 0, uniqueIdCount: 0, blobCount: 0, blobBytes: 0 },
      jobFiles: { databaseName: "myshift_job_file_v1", storeName: "files", recordCount: 0, uniqueIdCount: 0, blobCount: 0, blobBytes: 0 }
    }
  };
  const result = await api.restoreOwnerArchiveToIsolatedTargets(factory, {
    ...identity, protectionGeneration: "generation-a",
    getProtectionSnapshot: async () => ({
      state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
      sessionUserId: "owner-a", ownerUserId: "owner-a", generation: "generation-a"
    }),
    readPersistedArchive: async () => ({ ok: true, envelope }),
    verifyPersistedArchive: async () => ({
      ok: true, ownerArchive: { ownerUserId: "owner-a", archiveId: "archive-a" }
    })
  }, {
    compareRecords: async () => ({ ok: true }),
    inspectRecordSet: records => ({
      ok: true, recordCount: records.length, uniqueIdCount: records.length,
      blobCount: 0, blobBytes: 0
    }),
    isComparisonSafeForMigration: () => true,
    validateMigrationLifecycleJournal: migrationApi.validateMigrationLifecycleJournal,
    isSupportedLegacyStoreSchema: () => true,
    readDatabaseRecords: async (_factory, name, storeName) => ({
      databaseVersion: 1,
      storeNames: [storeName, "__myshift_migration_meta"],
      storeSchema: {},
      records: []
    })
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /migration-lifecycle-transition-rejected/);
  const lifecycle = await api.readPersistentMigrationLifecycle(factory, identity, migrationApi);
  assert.equal(lifecycle.ok, true);
  assert.equal(lifecycle.validation.state, "recovery-required");
  assert.equal(lifecycle.validation.committed, false);
});

test("restore fails closed when restore-verified lifecycle append is rejected", async () => {
  const api = load();
  const baseMigrationApi = loadMigrationApi();
  const migrationApi = {
    ...baseMigrationApi,
    validateMigrationLifecycleJournal(journal) {
      const states = (journal.events || []).map(event => event.state);
      if (states[states.length - 1] === "restore-verified") {
        return { ok: false, code: "simulated-restore-verified-append-failure" };
      }
      return baseMigrationApi.validateMigrationLifecycleJournal(journal);
    }
  };
  const factory = new FakeIndexedDBFactory();
  const identity = { ownerUserId: "owner-a", archiveId: "archive-a", migrationId: "migration-restore-event-fail" };
  for (const state of ["prepared", "target-created", "records-copied", "target-verified"]) {
    assert.equal((await api.appendPersistentMigrationLifecycleEvent(factory, identity, state, migrationApi)).ok, true);
  }
  const envelope = {
    schemaVersion: 1, ownerUserId: "owner-a", archiveId: "archive-a",
    records: { backups: [], jobFiles: [] },
    sources: {
      backups: { databaseName: "myshift_auto_backups_v1", storeName: "snapshots", recordCount: 0, uniqueIdCount: 0, blobCount: 0, blobBytes: 0 },
      jobFiles: { databaseName: "myshift_job_file_v1", storeName: "files", recordCount: 0, uniqueIdCount: 0, blobCount: 0, blobBytes: 0 }
    }
  };
  const result = await api.restoreOwnerArchiveToIsolatedTargets(factory, {
    ...identity, protectionGeneration: "generation-a",
    getProtectionSnapshot: async () => ({
      state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
      sessionUserId: "owner-a", ownerUserId: "owner-a", generation: "generation-a"
    }),
    readPersistedArchive: async () => ({ ok: true, envelope }),
    verifyPersistedArchive: async () => ({
      ok: true, ownerArchive: { ownerUserId: "owner-a", archiveId: "archive-a" }
    })
  }, {
    compareRecords: async () => ({ ok: true }),
    inspectRecordSet: records => ({
      ok: true, recordCount: records.length, uniqueIdCount: records.length,
      blobCount: 0, blobBytes: 0
    }),
    isComparisonSafeForMigration: () => true,
    validateMigrationLifecycleJournal: migrationApi.validateMigrationLifecycleJournal,
    isSupportedLegacyStoreSchema: () => true,
    readDatabaseRecords: async (_factory, name, storeName) => ({
      databaseVersion: 1, records: [],
      storeNames: [storeName, "__myshift_migration_meta"],
      storeSchema: { keyPath: "id", autoIncrement: false, indexes: [] }
    })
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "migration-lifecycle-transition-rejected");
  assert.equal(result.lifecycleRecoveryError, null);
  assert.deepEqual(Array.from(result.createdTargets), [
    "myshift_sajat_restore_auto_backups_v1",
    "myshift_sajat_restore_job_file_v1"
  ]);
  const lifecycle = await api.readPersistentMigrationLifecycle(factory, identity, baseMigrationApi);
  assert.equal(lifecycle.ok, true);
  assert.equal(lifecycle.validation.state, "recovery-required");
  assert.equal(lifecycle.validation.committed, false);
});

test("restore rejects archive source inventory mismatch before creating targets", async () => {
  const api = load();
  let opens = 0;
  const envelope = {
    schemaVersion: 1, ownerUserId: "owner-a", archiveId: "archive-a",
    records: { backups: [], jobFiles: [] },
    sources: {
      backups: { databaseName: "myshift_auto_backups_v1", storeName: "snapshots", recordCount: 1, uniqueIdCount: 1, blobCount: 0, blobBytes: 0 },
      jobFiles: { databaseName: "myshift_job_file_v1", storeName: "files", recordCount: 0, uniqueIdCount: 0, blobCount: 0, blobBytes: 0 }
    }
  };
  const result = await api.restoreOwnerArchiveToIsolatedTargets({
    open() { opens += 1; },
    databases: async () => []
  }, {
    ownerUserId: "owner-a", archiveId: "archive-a", migrationId: "migration-a", protectionGeneration: "generation-a",
    getProtectionSnapshot: async () => ({
      state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
      sessionUserId: "owner-a", ownerUserId: "owner-a", generation: "generation-a"
    }),
    readPersistedArchive: async () => ({ ok: true, envelope }),
    verifyPersistedArchive: async () => ({ ok: true, ownerArchive: { ownerUserId: "owner-a", archiveId: "archive-a" } })
  }, {
    compareRecords: async () => ({ ok: true }),
    inspectRecordSet: records => ({
      ok: true, recordCount: records.length, uniqueIdCount: records.length,
      blobCount: 0, blobBytes: 0
    }),
    isComparisonSafeForMigration: () => true,
    validateMigrationLifecycleJournal: loadMigrationApi().validateMigrationLifecycleJournal,
    isSupportedLegacyStoreSchema: () => true,
    readDatabaseRecords: async () => ({})
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "restore-archive-record-integrity-failed:backups");
  assert.equal(opens, 0);
});



test("copy engine copies and verifies isolated backup and JOB FILE databases including Blob bytes", async () => {
  const api = load();
  const migrationApi = loadMigrationApi();
  const factory = new FakeIndexedDBFactory();
  const backupSource = new FakeDatabase("myshift_auto_backups_v1", 1);
  const backupStore = backupSource.createObjectStore("snapshots", { keyPath: "id" });
  const backupRecords = [
    { id: "backup-1", createdAt: "2026-12-10T08:00:00.000Z", payload: { hours: 8, note: "isolated backup fixture" } }
  ];
  for (const record of backupRecords) backupStore.rows.set(record.id, record);
  factory.dbs.set(backupSource.name, backupSource);

  const jobSource = new FakeDatabase("myshift_job_file_v1", 1);
  const jobStore = jobSource.createObjectStore("files", { keyPath: "id" });
  const fileBlob = new Blob(["MYSHIFT isolated JOB FILE fixture"], { type: "text/plain" });
  const jobRecords = [
    { id: "job-file-1", name: "fixture.txt", mimeType: "text/plain", blob: fileBlob, metadata: { category: "job" } }
  ];
  for (const record of jobRecords) jobStore.rows.set(record.id, record);
  factory.dbs.set(jobSource.name, jobSource);

  const backupSummary = migrationApi.inspectRecordSet(backupRecords);
  const jobSummary = migrationApi.inspectRecordSet(jobRecords);
  assert.equal(backupSummary.ok, true);
  assert.equal(jobSummary.ok, true);
  assert.equal(jobSummary.blobCount, 1);
  assert.equal(jobSummary.blobBytes, fileBlob.size);

  const plan = {
    ok: true, code: "indexeddb-copy-plan-ready", readOnly: true,
    executesMigration: false, createsTargets: false, deletesLegacyData: false,
    ownerUserId: "owner-copy-test", archiveId: "archive-copy-test",
    protectionGeneration: "generation-copy-test",
    databases: [
      {
        sourceName: "myshift_auto_backups_v1", targetName: ownerTargetName("backups", "owner-copy-test"),
        storeName: "snapshots", sourceVersion: 1,
        storeSchema: { keyPath: "id", autoIncrement: false, indexes: [] },
        recordCount: backupSummary.recordCount, blobCount: backupSummary.blobCount, blobBytes: backupSummary.blobBytes
      },
      {
        sourceName: "myshift_job_file_v1", targetName: ownerTargetName("jobFiles", "owner-copy-test"),
        storeName: "files", sourceVersion: 1,
        storeSchema: { keyPath: "id", autoIncrement: false, indexes: [] },
        recordCount: jobSummary.recordCount, blobCount: jobSummary.blobCount, blobBytes: jobSummary.blobBytes
      }
    ]
  };
  const protection = {
    state: "quiesced", state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0,
    pendingApplies: 0, pendingPolls: 0, pendingTimers: 0,
    quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
    sessionUserId: "owner-copy-test", ownerUserId: "owner-copy-test", generation: "generation-copy-test"
  };
  const result = await api.copyIndexedDBTargets(factory, {
    copyPlan: plan,
    attemptId: "attempt-copy-success",
    migrationId: "migration-copy-success",
    verificationId: "verification-copy-success",
    getProtectionSnapshot: async () => ({ ...protection }),
    verifyPersistedArchive: async () => ({
      ok: true, ownerArchive: { ownerUserId: "owner-copy-test", archiveId: "archive-copy-test" }
    })
  }, migrationApi);

  assert.equal(result.ok, true, result.reason || result.code + ": " + JSON.stringify(result));
  assert.equal(result.code, "indexeddb-targets-copied-and-verified");
  assert.equal(result.createsTargets, true);
  assert.equal(result.deletesLegacyData, false);
  assert.deepEqual(Array.from(result.databases, row => row.status), ["verified", "verified"]);
  assert.deepEqual(Array.from(result.databases, row => row.recordCount), [1, 1]);
  assert.equal(result.databases[1].blobCount, 1);
  assert.equal(result.databases[1].blobBytes, fileBlob.size);

  // File targets intentionally store ArrayBuffer while preserving source bytes and metadata.
  for (const [sourceName, targetName, storeName, expectedRecords] of [
    ["myshift_auto_backups_v1", ownerTargetName("backups", "owner-copy-test"), "snapshots", backupRecords],
    ["myshift_job_file_v1", ownerTargetName("jobFiles", "owner-copy-test"), "files", jobRecords]
  ]) {
    const source = await migrationApi.readDatabaseRecords(factory, sourceName, storeName);
    const target = await migrationApi.readDatabaseRecords(factory, targetName, storeName);
    if (storeName === "files") {
      const expected = expectedRecords[0];
      const actual = target.records[0];
      const { blob: expectedBlob, ...expectedMetadata } = expected;
      const { blob: actualBlob, ...actualMetadata } = actual;
      assert.deepEqual(actualMetadata, expectedMetadata);
      assert.equal(actualBlob instanceof ArrayBuffer, true);
      assert.equal(await new Blob([actualBlob], { type: expectedBlob.type }).text(), await expectedBlob.text());
    } else {
      assert.deepEqual(Array.from(target.records), expectedRecords);
    }
    assert.equal(target.databaseVersion, 1);
    assert.deepEqual(Array.from(target.storeNames).sort(), [storeName, "__myshift_migration_meta"].sort());
    assert.equal(migrationApi.isComparisonSafeForMigration(
      await migrationApi.compareRecords(source.records, target.records)
    ), true);
    assert.equal(source.records.length, 1);
  }

  const copiedJob = await migrationApi.readDatabaseRecords(factory, ownerTargetName("jobFiles", "owner-copy-test"), "files");
  assert.equal(copiedJob.records[0].blob instanceof ArrayBuffer, true);
  assert.equal(copiedJob.records[0].blob.byteLength, fileBlob.size);
  assert.equal(await new Blob([copiedJob.records[0].blob], { type: fileBlob.type }).text(), await fileBlob.text());

  const lifecycle = await api.readPersistentMigrationLifecycle(factory, {
    ownerUserId: "owner-copy-test", archiveId: "archive-copy-test", migrationId: "migration-copy-success"
  }, migrationApi);
  assert.equal(lifecycle.ok, true);
  assert.equal(lifecycle.validation.state, "target-verified");
  assert.equal(lifecycle.validation.committed, false);

  const names = new Set((await factory.databases()).map(row => row.name));
  for (const name of [
    "myshift_auto_backups_v1", "myshift_job_file_v1",
    ownerTargetName("backups", "owner-copy-test"), ownerTargetName("jobFiles", "owner-copy-test")
  ]) assert.equal(names.has(name), true);
  assert.deepEqual(Array.from(backupStore.rows.values()), backupRecords);
  assert.deepEqual(Array.from(jobStore.rows.values()), jobRecords);
});

function lifecycleJournal(states) {
  return {
    schemaVersion: 1, migrationId: "migration-a", ownerUserId: "owner-a",
    archiveId: "archive-a",
    events: states.map((state, index) => ({
      sequence: index + 1, eventId: "lifecycle:" + (index + 1),
      migrationId: "migration-a", ownerUserId: "owner-a", archiveId: "archive-a",
      state, timestamp: new Date(Date.UTC(2026, 11, 10, 0, index, 0)).toISOString()
    }))
  };
}

test("persistent lifecycle journal appends validated states and refuses premature commit", async () => {
  const api = load();
  const migrationApi = loadMigrationApi();
  const factory = new FakeIndexedDBFactory();
  const identity = { ownerUserId: "owner-a", archiveId: "archive-a", migrationId: "migration-a" };
  for (const state of ["prepared", "target-created", "records-copied", "target-verified"]) {
    const saved = await api.appendPersistentMigrationLifecycleEvent(factory, identity, state, migrationApi);
    assert.equal(saved.ok, true);
  }
  const premature = await api.appendPersistentMigrationLifecycleEvent(factory, identity, "committed", migrationApi);
  assert.equal(premature.ok, false);
  assert.equal(premature.code, "migration-lifecycle-transition-rejected");
  const read = await api.readPersistentMigrationLifecycle(factory, identity, migrationApi);
  assert.equal(read.ok, true);
  assert.equal(read.validation.state, "target-verified");
  assert.equal(read.validation.committed, false);
  const restore = await api.appendPersistentMigrationLifecycleEvent(factory, identity, "restore-verified", migrationApi);
  assert.equal(restore.ok, true);
  const committed = await api.appendPersistentMigrationLifecycleEvent(factory, identity, "committed", migrationApi);
  assert.equal(committed.ok, true);
  const finalRead = await api.readPersistentMigrationLifecycle(factory, identity, migrationApi);
  assert.equal(finalRead.validation.committed, true);
});

test("persistent lifecycle journal rejects owner/archive rebinding", async () => {
  const api = load();
  const migrationApi = loadMigrationApi();
  const factory = new FakeIndexedDBFactory();
  const identity = { ownerUserId: "owner-a", archiveId: "archive-a", migrationId: "migration-a" };
  assert.equal((await api.appendPersistentMigrationLifecycleEvent(factory, identity, "prepared", migrationApi)).ok, true);
  const foreign = await api.readPersistentMigrationLifecycle(factory, {
    ownerUserId: "owner-b", archiveId: "archive-a", migrationId: "migration-a"
  }, migrationApi);
  assert.equal(foreign.ok, false);
  assert.equal(foreign.code, "migration-lifecycle-not-found");
  const rebound = await api.appendPersistentMigrationLifecycleEvent(factory, {
    ownerUserId: "owner-a", archiveId: "archive-b", migrationId: "migration-a"
  }, "target-created", migrationApi);
  assert.equal(rebound.ok, false);
  assert.equal(rebound.code, "migration-lifecycle-identity-conflict");
  const original = await api.readPersistentMigrationLifecycle(factory, identity, migrationApi);
  assert.equal(original.validation.state, "prepared");
});

test("persistent lifecycle journal makes recovery-required terminal", async () => {
  const api = load();
  const migrationApi = loadMigrationApi();
  const factory = new FakeIndexedDBFactory();
  const identity = { ownerUserId: "owner-a", archiveId: "archive-a", migrationId: "migration-a" };
  assert.equal((await api.appendPersistentMigrationLifecycleEvent(factory, identity, "prepared", migrationApi)).ok, true);
  assert.equal((await api.appendPersistentMigrationLifecycleEvent(factory, identity, "target-created", migrationApi)).ok, true);
  assert.equal((await api.appendPersistentMigrationLifecycleEvent(factory, identity, "recovery-required", migrationApi)).ok, true);
  const afterFailure = await api.appendPersistentMigrationLifecycleEvent(factory, identity, "records-copied", migrationApi);
  assert.equal(afterFailure.ok, false);
  assert.equal(afterFailure.code, "migration-lifecycle-transition-rejected");
  const read = await api.readPersistentMigrationLifecycle(factory, identity, migrationApi);
  assert.equal(read.validation.state, "recovery-required");
  assert.equal(read.validation.committed, false);
});

test("global lifecycle commits only after restore verification", () => {
  const api = loadMigrationApi();
  const valid = api.validateMigrationLifecycleJournal(lifecycleJournal([
    "prepared", "target-created", "records-copied",
    "target-verified", "restore-verified", "committed"
  ]));
  assert.equal(valid.ok, true);
  assert.equal(valid.state, "committed");
  assert.equal(valid.committed, true);
  const incomplete = api.validateMigrationLifecycleJournal(lifecycleJournal([
    "prepared", "target-created", "records-copied", "target-verified"
  ]));
  assert.equal(incomplete.ok, true);
  assert.equal(incomplete.committed, false);
  assert.equal(incomplete.requiresRestoreVerification, true);
});

test("global lifecycle rejects commit without restore verification", () => {
  const api = loadMigrationApi();
  const result = api.validateMigrationLifecycleJournal(lifecycleJournal([
    "prepared", "target-created", "records-copied", "target-verified", "committed"
  ]));
  assert.equal(result.ok, false);
  assert.equal(result.status, "invalid-lifecycle-transition");
  assert.equal(result.committed, false);
});

test("global lifecycle rejects changed owner or archive bindings", () => {
  const api = loadMigrationApi();
  const journal = lifecycleJournal(["prepared", "target-created"]);
  journal.events[1].ownerUserId = "owner-b";
  const result = api.validateMigrationLifecycleJournal(journal);
  assert.equal(result.ok, false);
  assert.equal(result.status, "invalid-lifecycle-event");
});

test("global lifecycle recovery-required is terminal and never committed", () => {
  const api = loadMigrationApi();
  const result = api.validateMigrationLifecycleJournal(lifecycleJournal([
    "prepared", "target-created", "recovery-required"
  ]));
  assert.equal(result.ok, true);
  assert.equal(result.state, "recovery-required");
  assert.equal(result.committed, false);
  assert.equal(api.validateMigrationLifecycleJournal(lifecycleJournal([
    "prepared", "target-created", "recovery-required", "records-copied"
  ])).ok, false);
});


test("recovery target inspection rejects unexpected object stores and schema drift", async () => {
  const migrationApi = loadMigrationApi();
  const engineApi = load();
  const factory = new FakeIndexedDBFactory();

  const backupSource = new FakeDatabase("myshift_auto_backups_v1", 1);
  const backupSourceStore = backupSource.createObjectStore("snapshots", { keyPath: "id" });
  backupSourceStore.rows.set("backup-1", { id: "backup-1", value: "source" });
  factory.dbs.set(backupSource.name, backupSource);

  const backupTarget = new FakeDatabase(ownerTargetName("backups", "owner-1"), 1);
  const backupTargetStore = backupTarget.createObjectStore("snapshots", { keyPath: "id" });
  backupTargetStore.rows.set("backup-1", { id: "backup-1", value: "source" });
  const backupMeta = backupTarget.createObjectStore("__myshift_migration_meta", { keyPath: "id" });
  backupMeta.rows.set("owner-bound-copy-v1", {
    id: "owner-bound-copy-v1", schemaVersion: 1, ownerUserId: "owner-1",
    archiveId: "archive-1", sourceName: "myshift_auto_backups_v1",
    targetName: ownerTargetName("backups", "owner-1"), migrationId: "migration-1",
    sourceSha256: await engineApi.hashRecordSet(Array.from(backupSourceStore.rows.values())), recordCount: 1, createdAt: "2026-12-10T00:00:00.000Z"
  });
  // This extra store must prevent an exact-match recovery classification.
  backupTarget.createObjectStore("unexpected-store", { keyPath: "id" });
  factory.dbs.set(backupTarget.name, backupTarget);

  const filesSource = new FakeDatabase("myshift_job_file_v1", 1);
  filesSource.createObjectStore("files", { keyPath: "id" });
  factory.dbs.set(filesSource.name, filesSource);

  const filesTarget = new FakeDatabase(ownerTargetName("jobFiles", "owner-1"), 1);
  filesTarget.createObjectStore("files", { keyPath: "id" });
  const filesMeta = filesTarget.createObjectStore("__myshift_migration_meta", { keyPath: "id" });
  filesMeta.rows.set("owner-bound-copy-v1", {
    id: "owner-bound-copy-v1", schemaVersion: 1, ownerUserId: "owner-1",
    archiveId: "archive-1", sourceName: "myshift_job_file_v1",
    targetName: ownerTargetName("jobFiles", "owner-1"), migrationId: "migration-1",
    sourceSha256: await engineApi.hashRecordSet([]), recordCount: 0, createdAt: "2026-12-10T00:00:00.000Z"
  });
  factory.dbs.set(filesTarget.name, filesTarget);

  const report = await migrationApi.inspectExistingMigrationTargets(factory, {
    ownerUserId: "owner-1", archiveId: "archive-1", migrationId: "migration-1"
  }, engineApi.hashRecordSet);
  assert.equal(report.readOnly, true);
  assert.equal(report.ready, false);
  assert.equal(report.createsDatabases, false);
  assert.equal(report.overwritesTargets, false);
  assert.equal(
    report.databases.find(row => row.targetName === ownerTargetName("backups", "owner-1")).status,
    "target-schema-review-required"
  );
  const exactFilesEntry = report.databases.find(row => row.targetName === ownerTargetName("jobFiles", "owner-1"));
  assert.equal(exactFilesEntry.status, "target-exact-match");
  assert.equal(exactFilesEntry.targetMetadata.sourceSha256, await engineApi.hashRecordSet([]));
  assert.equal(exactFilesEntry.targetMetadata.sourceSha256MatchesCurrentSource, true);
  assert.equal((await factory.databases()).length, 4);
  assert.equal(backupTarget.stores.get("snapshots").rows.get("backup-1").value, "source");
});


test("recovery target inspection rejects owner, archive, and migration metadata mismatches", async () => {
  const migrationApi = loadMigrationApi();
  const engineApi = load();
  const factory = new FakeIndexedDBFactory();
  const pairs = [
    { source: "myshift_auto_backups_v1", target: ownerTargetName("backups", "owner-1"), store: "snapshots", wrongOwner: true },
    { source: "myshift_job_file_v1", target: ownerTargetName("jobFiles", "owner-1"), store: "files", wrongOwner: false }
  ];
  for (const pair of pairs) {
    const source = new FakeDatabase(pair.source, 1);
    source.createObjectStore(pair.store, { keyPath: "id" });
    factory.dbs.set(pair.source, source);
    const target = new FakeDatabase(pair.target, 1);
    target.createObjectStore(pair.store, { keyPath: "id" });
    const meta = target.createObjectStore("__myshift_migration_meta", { keyPath: "id" });
    meta.rows.set("owner-bound-copy-v1", {
      id: "owner-bound-copy-v1", schemaVersion: 1,
      ownerUserId: pair.wrongOwner ? "different-owner" : "owner-1",
      archiveId: "archive-1", sourceName: pair.source, targetName: pair.target,
      migrationId: "migration-1", sourceSha256: await engineApi.hashRecordSet([]),
      recordCount: 0, createdAt: "2026-12-10T00:00:00.000Z"
    });
    factory.dbs.set(pair.target, target);
  }
  const report = await migrationApi.inspectExistingMigrationTargets(factory, {
    ownerUserId: "owner-1", archiveId: "archive-1", migrationId: "migration-1"
  }, engineApi.hashRecordSet);
  assert.equal(report.readOnly, true);
  assert.equal(report.ready, false);
  assert.equal(
    report.databases.find(row => row.targetName === ownerTargetName("backups", "owner-1")).status,
    "target-meta-identity-review-required"
  );
  assert.equal(
    report.databases.find(row => row.targetName === ownerTargetName("jobFiles", "owner-1")).status,
    "target-exact-match"
  );
  const backupMetaRecord = factory.dbs.get(ownerTargetName("backups", "owner-1"))
    .stores.get("__myshift_migration_meta").rows.get("owner-bound-copy-v1");
  assert.equal(backupMetaRecord.ownerUserId, "different-owner");

  // Correcting the owner must not hide an archive mismatch.
  backupMetaRecord.ownerUserId = "owner-1";
  backupMetaRecord.archiveId = "different-archive";
  const archiveMismatch = await migrationApi.inspectExistingMigrationTargets(factory, {
    ownerUserId: "owner-1", archiveId: "archive-1", migrationId: "migration-1"
  }, engineApi.hashRecordSet);
  assert.equal(archiveMismatch.ready, false);
  assert.equal(
    archiveMismatch.databases.find(row => row.targetName === ownerTargetName("backups", "owner-1")).status,
    "target-meta-identity-review-required"
  );

  // Correcting the archive must still leave a migration-ID mismatch blocked.
  backupMetaRecord.archiveId = "archive-1";
  backupMetaRecord.migrationId = "different-migration";
  const migrationMismatch = await migrationApi.inspectExistingMigrationTargets(factory, {
    ownerUserId: "owner-1", archiveId: "archive-1", migrationId: "migration-1"
  }, engineApi.hashRecordSet);
  assert.equal(migrationMismatch.ready, false);
  assert.equal(
    migrationMismatch.databases.find(row => row.targetName === ownerTargetName("backups", "owner-1")).status,
    "target-meta-identity-review-required"
  );

  // A syntactically valid but stale SHA-256 must also be rejected.
  backupMetaRecord.migrationId = "migration-1";
  backupMetaRecord.sourceSha256 = "d".repeat(64);
  const staleHash = await migrationApi.inspectExistingMigrationTargets(factory, {
    ownerUserId: "owner-1", archiveId: "archive-1", migrationId: "migration-1"
  }, engineApi.hashRecordSet);
  assert.equal(staleHash.ready, false);
  assert.equal(
    staleHash.databases.find(row => row.targetName === ownerTargetName("backups", "owner-1")).status,
    "target-meta-identity-review-required"
  );
  assert.equal((await factory.databases()).length, 4);
});
