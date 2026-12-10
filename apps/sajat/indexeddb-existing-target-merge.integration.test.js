"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const source = fs.readFileSync(path.join(__dirname, "indexeddb-migration.js"), "utf8");

function load() {
  const window = {};
  vm.runInNewContext(source, { window, Blob, ArrayBuffer, Uint8Array, Date, Map, Set, RegExp });
  return window.MYSHIFT_INDEXEDDB_MIGRATION;
}

function makeNames(values) {
  const list = Array.from(values);
  list.contains = value => list.includes(value);
  return list;
}

function createMergeIndexedDB(options = {}) {
  const databases = new Map();
  const calls = { writes: [], opened: [], closed: 0 };
  function createDatabase(name, version, stores = []) {
    const db = {
      name, version, _stores: new Map(), closed: false,
      get objectStoreNames() { return makeNames(this._stores.keys()); },
      createObjectStore(storeName, definition = {}) {
        if (this._stores.has(storeName)) throw new Error("ConstraintError");
        const store = { keyPath: definition.keyPath || null, autoIncrement: definition.autoIncrement === true, indexNames: makeNames([]), records: new Map() };
        this._stores.set(storeName, store);
        return store;
      },
      transaction(storeNames, mode = "readonly") {
        const requested = Array.isArray(storeNames) ? storeNames : [storeNames];
        for (const name of requested) if (!this._stores.has(name)) throw new Error("NotFoundError");
        const tx = { error: null, mode, _pending: 0, _finished: false, _aborted: false };
        const finishIfIdle = () => queueMicrotask(() => {
          if (!tx._finished && !tx._aborted && tx._pending === 0) {
            tx._finished = true;
            if (tx.oncomplete) tx.oncomplete();
          }
        });
        tx.abort = () => {
          if (tx._finished || tx._aborted) return;
          tx._aborted = true;
          tx.error = tx.error || new Error("AbortError");
          queueMicrotask(() => tx.onabort && tx.onabort());
        };
        tx.objectStore = storeName => {
          if (!requested.includes(storeName)) throw new Error("NotFoundError");
          const backing = this._stores.get(storeName);
          const schedule = (operation, write = false) => {
            const request = {};
            tx._pending += 1;
            queueMicrotask(() => {
              if (tx._aborted) { tx._pending -= 1; return; }
              try {
                request.result = operation(backing);
                if (request.onsuccess) request.onsuccess();
              } catch (error) {
                request.error = error;
                tx.error = error;
                if (request.onerror) request.onerror();
                if (tx.onerror) tx.onerror();
                if (write) tx.abort();
              }
              tx._pending -= 1;
              finishIfIdle();
            });
            return request;
          };
          return {
            keyPath: backing.keyPath, autoIncrement: backing.autoIncrement, indexNames: backing.indexNames,
            index() { throw new Error("No indexes exist"); },
            getAll() { return schedule(store => Array.from(store.records.values())); },
            get(key) { return schedule(store => store.records.get(key)); },
            add(value) {
              calls.writes.push({ database: this.name, store: storeName, operation: "add", id: value && value[backing.keyPath] });
              return schedule(store => {
                if (options.failAdd && options.failAdd({ database: db.name, store: storeName, value })) {
                  options.failAdd = null;
                  throw new Error("Injected deterministic write interruption");
                }
                const key = value && value[backing.keyPath];
                if (store.records.has(key)) throw new Error("ConstraintError");
                store.records.set(key, value);
                return key;
              }, true);
            },
            put(value) {
              calls.writes.push({ database: db.name, store: storeName, operation: "put", id: value && value[backing.keyPath] });
              return schedule(store => { store.records.set(value[backing.keyPath], value); return value[backing.keyPath]; }, true);
            }
          };
        };
        return tx;
      },
      close() { this.closed = true; calls.closed += 1; }
    };
    for (const [storeName, definition] of stores) db.createObjectStore(storeName, definition);
    databases.set(name, db);
    return db;
  }
  return {
    calls,
    databases: async () => Array.from(databases.values(), db => ({ name: db.name, version: db.version })),
    open(name, requestedVersion) {
      calls.opened.push(name);
      const request = {};
      queueMicrotask(() => {
        let db = databases.get(name);
        let upgrade = false;
        if (!db) {
          if (!requestedVersion) { request.error = new Error("NotFoundError"); request.onerror && request.onerror(); return; }
          db = createDatabase(name, requestedVersion);
          upgrade = true;
        } else if (requestedVersion && requestedVersion > db.version) {
          db.version = requestedVersion;
          upgrade = true;
        } else if (requestedVersion && requestedVersion < db.version) {
          request.error = new Error("VersionError"); request.onerror && request.onerror(); return;
        }
        request.result = db;
        if (upgrade && request.onupgradeneeded) {
          const upgradeTx = { abort() { request.error = new Error("AbortError"); } };
          request.transaction = upgradeTx;
          request.onupgradeneeded({ target: { result: db, transaction: upgradeTx } });
        }
        if (request.error) { if (request.onerror) request.onerror(); return; }
        if (request.onsuccess) request.onsuccess();
      });
      return request;
    },
    seed(name, version, stores) { return createDatabase(name, version, stores); },
    seedRecord(name, storeName, value) {
      const db = databases.get(name);
      if (!db || !db._stores.has(storeName)) throw new Error("Missing store: " + name + "/" + storeName);
      db._stores.get(storeName).records.set(value.id, value);
    },
    rows(name, storeName) {
      const db = databases.get(name);
      if (!db) throw new Error("Missing database: " + name);
      return Array.from(db._stores.get(storeName).records.values());
    }
  };
}

function protection(ownerUserId = "owner-integration") {
  return {
    state: "quiesced", status: "quiesced",
    pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0,
    pendingPolls: 0, pendingTimers: 0, quiesceComplete: true,
    migrationAllowed: true, syncAllowed: false, failClosed: true,
    sessionUserId: ownerUserId, ownerUserId, generation: "stable-generation-1"
  };
}

async function fixture(options = {}) {
  const ownerUserId = "owner-integration";
  const archiveId = "archive-integration";
  const factory = createMergeIndexedDB(options);
  const backups = [
    { id: "backup-existing", ownerId: ownerUserId, createdAt: "2026-01-01", data: { hours: 8 } },
    { id: "backup-missing", ownerId: ownerUserId, createdAt: "2026-01-02", data: { hours: 6 } }
  ];
  const jobFiles = [
    { id: "file-existing", name: "existing.pdf", blob: new Blob(["existing"], { type: "application/pdf" }) },
    { id: "file-missing", name: "missing.pdf", blob: new Blob(["missing"], { type: "application/pdf" }) }
  ];
  const backupTarget = [backups[0]];
  const jobFileTarget = [jobFiles[0]];
  factory.seed("myshift_auto_backups_v1", 1, [["snapshots", { keyPath: "id" }]]);
  factory.seed("myshift_job_file_v1", 1, [["files", { keyPath: "id" }]]);
  factory.seed("myshift_sajat_auto_backups_v1:" + encodeURIComponent(ownerUserId), 1, [["snapshots", { keyPath: "id" }]]);
  factory.seed("myshift_sajat_job_file_v1:" + encodeURIComponent(ownerUserId), 1, [["files", { keyPath: "id" }]]);
  for (const record of backups) factory.seedRecord("myshift_auto_backups_v1", "snapshots", record);
  for (const record of jobFiles) factory.seedRecord("myshift_job_file_v1", "files", record);
  for (const record of backupTarget) factory.seedRecord("myshift_sajat_auto_backups_v1:" + encodeURIComponent(ownerUserId), "snapshots", record);
  for (const record of jobFileTarget) factory.seedRecord("myshift_sajat_job_file_v1:" + encodeURIComponent(ownerUserId), "files", record);

  const api = load();
  const envelope = api.createOwnerArchiveEnvelope({
    ownerUserId, archiveId, createdAt: "2026-12-10T12:00:00.000Z",
    backups: { databaseName: "myshift_auto_backups_v1", storeName: "snapshots", records: backups },
    jobFiles: { databaseName: "myshift_job_file_v1", storeName: "files", records: jobFiles }
  });
  assert.equal(envelope.ok, true, envelope.code);
  const stored = await api.storeOwnerArchiveEnvelope(factory, envelope.envelope, {
    ownerUserId, archiveId, sources: { backups, jobFiles }
  });
  assert.equal(stored.ok, true, stored.code + ": " + JSON.stringify(stored.verification || stored));
  return {
    api, factory, ownerUserId, archiveId, backups, jobFiles,
    input: { ownerUserId, archiveId, jobFileOwnerMarker: ownerUserId, getProtectionSnapshot: async () => protection(ownerUserId) }
  };
}

test("existing-target merge executes both add-only transactions, verifies Blob bytes, and is idempotent", async () => {
  const state = await fixture();
  const result = await state.api.executeExistingTargetMerge(state.factory, state.input);
  assert.equal(result.ok, true, result.code + ": " + JSON.stringify(result.details || {}));
  assert.equal(result.code, "existing-target-merge-verified");
  assert.equal(result.backups.added, 1);
  assert.equal(result.jobFiles.added, 1);
  assert.equal(result.overwritesTargetRecords, false);
  assert.equal(result.deletesSourceRecords, false);
  const backupTargetName = "myshift_sajat_auto_backups_v1:" + encodeURIComponent(state.ownerUserId);
  const jobTargetName = "myshift_sajat_job_file_v1:" + encodeURIComponent(state.ownerUserId);
  assert.deepEqual(state.factory.rows(backupTargetName, "snapshots").map(row => row.id).sort(), ["backup-existing", "backup-missing"]);
  assert.deepEqual(state.factory.rows(jobTargetName, "files").map(row => row.id).sort(), ["file-existing", "file-missing"]);
  const copiedBlob = state.factory.rows(jobTargetName, "files").find(row => row.id === "file-missing").blob;
  assert.equal(copiedBlob instanceof ArrayBuffer, true);
  assert.equal(await new Blob([copiedBlob], { type: "application/pdf" }).text(), "missing");
  assert.deepEqual(state.factory.rows("myshift_auto_backups_v1", "snapshots").map(row => row.id).sort(), ["backup-existing", "backup-missing"]);
  assert.deepEqual(state.factory.rows("myshift_job_file_v1", "files").map(row => row.id).sort(), ["file-existing", "file-missing"]);
  assert.equal(result.journal.status, "verified");
  const retry = await state.api.executeExistingTargetMerge(state.factory, state.input);
  assert.equal(retry.ok, true);
  assert.equal(retry.code, "existing-target-merge-already-verified");
  assert.equal(retry.backups.added, 0);
  assert.equal(retry.jobFiles.added, 0);
});

test("existing-target merge resumes safely after the second database transaction fails", async () => {
  const ownerTarget = "myshift_sajat_job_file_v1:" + encodeURIComponent("owner-integration");
  const state = await fixture({
    failAdd: ({ database, store }) => database === ownerTarget && store === "files"
  });
  const interrupted = await state.api.executeExistingTargetMerge(state.factory, state.input);
  assert.equal(interrupted.ok, false);
  assert.equal(interrupted.code, "existing-target-merge-job-files-failed");
  const backupTargetName = "myshift_sajat_auto_backups_v1:" + encodeURIComponent(state.ownerUserId);
  const jobTargetName = ownerTarget;
  assert.deepEqual(state.factory.rows(backupTargetName, "snapshots").map(row => row.id).sort(), ["backup-existing", "backup-missing"]);
  assert.deepEqual(state.factory.rows(jobTargetName, "files").map(row => row.id), ["file-existing"]);
  const journalAfterFailure = await state.api.readExistingTargetMergeJournal(state.factory, state.ownerUserId, state.archiveId);
  assert.equal(journalAfterFailure.ok, true);
  assert.equal(journalAfterFailure.record.status, "recovery-required");
  assert.equal(journalAfterFailure.record.backupStatus, "committed");
  assert.equal(journalAfterFailure.record.jobFilesStatus, "review-required");

  const resumed = await state.api.executeExistingTargetMerge(state.factory, state.input);
  assert.equal(resumed.ok, true, resumed.code + ": " + JSON.stringify(resumed.details || {}));
  assert.equal(resumed.code, "existing-target-merge-verified");
  assert.equal(resumed.backups.added, 0);
  assert.equal(resumed.jobFiles.added, 1);
  assert.equal(resumed.journal.status, "verified");
  assert.deepEqual(state.factory.rows(jobTargetName, "files").map(row => row.id).sort(), ["file-existing", "file-missing"]);
});


test("existing-target merge rejects a same-ID different-content collision before any target write", async () => {
  const state = await fixture();
  const backupTargetName = "myshift_sajat_auto_backups_v1:" + encodeURIComponent(state.ownerUserId);
  state.factory.seedRecord(backupTargetName, "snapshots", {
    id: "backup-existing", ownerId: state.ownerUserId,
    createdAt: "2026-01-01", data: { hours: 999 }
  });

  const result = await state.api.executeExistingTargetMerge(state.factory, state.input);
  assert.equal(result.ok, false);
  assert.equal(result.code, "existing-target-merge-conflict-or-incomplete-comparison");
  assert.deepEqual(state.factory.rows(backupTargetName, "snapshots").map(row => row.data.hours), [999]);
  assert.deepEqual(state.factory.rows(
    "myshift_sajat_job_file_v1:" + encodeURIComponent(state.ownerUserId), "files"
  ).map(row => row.id), ["file-existing"]);
  assert.equal(state.factory.calls.writes.some(write =>
    write.database === backupTargetName || String(write.database || "").startsWith("myshift_sajat_job_file_v1:")
  ), false);
});

test("existing-target merge rejects legacy source drift after the persisted archive was verified", async () => {
  const state = await fixture();
  state.factory.seedRecord("myshift_job_file_v1", "files", {
    id: "file-missing", name: "missing.pdf",
    blob: new Blob(["changed-after-archive"], { type: "application/pdf" })
  });

  const result = await state.api.executeExistingTargetMerge(state.factory, state.input);
  assert.equal(result.ok, false);
  assert.equal(result.code, "existing-target-merge-live-source-differs-from-archive");
  assert.deepEqual(state.factory.rows(
    "myshift_sajat_auto_backups_v1:" + encodeURIComponent(state.ownerUserId), "snapshots"
  ).map(row => row.id), ["backup-existing"]);
  assert.deepEqual(state.factory.rows(
    "myshift_sajat_job_file_v1:" + encodeURIComponent(state.ownerUserId), "files"
  ).map(row => row.id), ["file-existing"]);
  assert.equal(state.factory.calls.writes.some(write =>
    String(write.database || "").startsWith("myshift_sajat_auto_backups_v1:") ||
    String(write.database || "").startsWith("myshift_sajat_job_file_v1:")
  ), false);
});
