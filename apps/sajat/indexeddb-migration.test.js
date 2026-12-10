"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const source = fs.readFileSync(path.join(__dirname, "indexeddb-migration.js"), "utf8");
function ownerTargetName(kind, owner) {
  const prefix = kind === "backups" ? "myshift_sajat_auto_backups_v1:" : "myshift_sajat_job_file_v1:";
  return prefix + encodeURIComponent(owner);
}

function createFakeArchiveIndexedDB() {
  const databases = new Map();
  return {
    open(name) {
      const request = {};
      queueMicrotask(() => {
        let db = databases.get(name);
        if (!db) {
          const stores = new Map();
          const names = { contains: value => stores.has(value) };
          db = {
            objectStoreNames: names,
            _stores: stores,
            createObjectStore(storeName, options) {
              stores.set(storeName, { keyPath: options.keyPath, records: new Map() });
            },
            transaction(storeName) {
              const definition = stores.get(storeName);
              const tx = {};
              let finished = false;
              const finish = () => { if (!finished) { finished = true; queueMicrotask(() => tx.oncomplete && tx.oncomplete()); } };
              tx.objectStore = () => ({
                add(value) {
                  const req = {};
                  queueMicrotask(() => {
                    if (definition.records.has(value[definition.keyPath])) {
                      req.error = new Error("ConstraintError");
                      if (req.onerror) req.onerror();
                      tx.error = req.error;
                      if (tx.onerror) tx.onerror();
                      return;
                    }
                    definition.records.set(value[definition.keyPath], value);
                    req.result = value[definition.keyPath];
                    if (req.onsuccess) req.onsuccess();
                    finish();
                  });
                  return req;
                },
                get(key) {
                  const req = {};
                  queueMicrotask(() => {
                    req.result = definition.records.get(key);
                    if (req.onsuccess) req.onsuccess();
                    finish();
                  });
                  return req;
                },
                put(value) {
                  const req = {};
                  queueMicrotask(() => {
                    definition.records.set(value[definition.keyPath], value);
                    req.result = value[definition.keyPath];
                    if (req.onsuccess) req.onsuccess();
                    finish();
                  });
                  return req;
                }
              });
              tx.abort = () => { tx.error = new Error("AbortError"); if (tx.onabort) tx.onabort(); };
              return tx;
            },
            close() {}
          };
          databases.set(name, db);
          request.result = db;
          if (request.onupgradeneeded) request.onupgradeneeded();
          if (request.onsuccess) request.onsuccess();
        } else {
          request.result = db;
          if (request.onsuccess) request.onsuccess();
        }
      });
      return request;
    },
    seed(databaseName, storeName, value) {
      const db = databases.get(databaseName);
      if (!db || !db._stores.has(storeName)) throw new Error("Fake store is not initialized.");
      const store = db._stores.get(storeName);
      store.records.set(value[store.keyPath], value);
    }
  };
}
function load(factory) {
  const window = {};
  vm.runInNewContext(source, { window, Blob, ArrayBuffer, Uint8Array, Date, Map, Set, RegExp });
  return window.MYSHIFT_INDEXEDDB_MIGRATION;
}
test("lists the two legacy databases without opening or creating databases", async () => {
  let opened = false;
  const result = await load().inspectIndexedDB({
    async databases() { return [
      { name: "myshift_auto_backups_v1", version: 1 },
      { name: "myshift_job_file_v1", version: 1 }
    ]; },
    open() { opened = true; throw new Error("must not open"); }
  });
  assert.equal(result.supported, true);
  assert.equal(result.readOnly, true);
  assert.deepEqual(Array.from(result.databases, row => row.storeName), ["snapshots", "files"]);
  assert.ok(result.databases.every(row => row.sourceExists && !row.targetExists));
  assert.equal(opened, false);
});
test("existing target is flagged for review and never treated as overwriteable", async () => {
  const result = await load().inspectIndexedDB({ async databases() { return [
    { name: "myshift_auto_backups_v1", version: 1 },
    { name: "myshift_sajat_auto_backups_v1", version: 1 }
  ]; } });
  assert.equal(result.databases[0].status, "target-exists-review-required");
  assert.equal(result.databases[1].status, "source-missing");
});
test("owner-scoped existing backup and JOB FILE targets are both review-only", async () => {
  let opened = false;
  const ownerId = "owner-existing-targets";
  const result = await load().inspectIndexedDB({
    async databases() {
      return [
        { name: "myshift_auto_backups_v1", version: 1 },
        { name: "myshift_job_file_v1", version: 1 },
        { name: "myshift_sajat_auto_backups_v1:" + encodeURIComponent(ownerId), version: 1 },
        { name: "myshift_sajat_job_file_v1:" + encodeURIComponent(ownerId), version: 1 }
      ];
    },
    open() { opened = true; throw new Error("read-only inventory must not open databases"); }
  }, ownerId);
  assert.equal(result.supported, true);
  assert.equal(result.readOnly, true);
  assert.equal(result.databases.length, 2);
  assert.deepEqual(Array.from(result.databases, row => row.status), [
    "target-exists-review-required",
    "target-exists-review-required"
  ]);
  assert.ok(result.databases.every(row => row.sourceExists && row.targetExists));
  assert.equal(opened, false);
});

function existingTargetMergeInput(overrides = {}) {
  const ownerUserId = "owner-merge-test";
  const protection = {
    state: "quiesced", status: "quiesced",
    pendingWrites: 0, pendingRetries: 0, pendingPulls: 0,
    pendingApplies: 0, pendingPolls: 0, pendingTimers: 0,
    quiesceComplete: true, migrationAllowed: true,
    syncAllowed: false, failClosed: true,
    sessionUserId: ownerUserId, ownerUserId, generation: "generation-1"
  };
  const backupsSource = [
    { id: "b1", ownerId: ownerUserId, createdAt: "2026-01-01", data: { hours: 8 } },
    { id: "b2", ownerId: ownerUserId, createdAt: "2026-01-02", data: { hours: 6 } }
  ];
  const jobFilesSource = [
    { id: "f1", projectName: "P1", name: "one.pdf", type: "application/pdf", size: 3, createdAt: "2026-01-01", blob: new Blob(["one"], { type: "application/pdf" }) },
    { id: "f2", projectName: "P2", name: "two.pdf", type: "application/pdf", size: 3, createdAt: "2026-01-02", blob: new Blob(["two"], { type: "application/pdf" }) }
  ];
  const schema = { keyPath: "id", autoIncrement: false, indexes: [] };
  return Object.assign({
    ownerUserId, archiveId: "archive-1", jobFileOwnerMarker: ownerUserId,
    protection,
    archiveVerification: { ok: true, ownerArchive: { verified: true, persisted: true, ownerUserId, archiveId: "archive-1", journalStatus: "verified" } },
    backups: {
      sourceName: "myshift_auto_backups_v1",
      targetName: ownerTargetName("backups", ownerUserId),
      storeName: "snapshots", sourceVersion: 1, targetVersion: 1,
      sourceSchema: schema, targetSchema: schema,
      sourceRecords: backupsSource, targetRecords: [backupsSource[0]]
    },
    jobFiles: {
      sourceName: "myshift_job_file_v1",
      targetName: ownerTargetName("jobFiles", ownerUserId),
      storeName: "files", sourceVersion: 1, targetVersion: 1,
      sourceSchema: schema, targetSchema: schema,
      sourceRecords: jobFilesSource, targetRecords: [jobFilesSource[0]]
    }
  }, overrides);
}

test("existing-target merge preflight plans add-only backup and JOB FILE records", async () => {
  const plan = await load().buildExistingTargetMergePlan(existingTargetMergeInput());
  assert.equal(plan.ok, true);
  assert.equal(plan.code, "existing-target-merge-preflight-ready");
  assert.equal(plan.plans.backups.addCount, 1);
  assert.deepEqual(Array.from(plan.plans.backups.addRecords, row => row.id), ["b2"]);
  assert.equal(plan.plans.jobFiles.addCount, 1);
  assert.deepEqual(Array.from(plan.plans.jobFiles.addRecords, row => row.id), ["f2"]);
  assert.equal(plan.overwritesTargetRecords, false);
  assert.equal(plan.deletesSourceRecords, false);
  assert.equal(plan.executesMigration, false);
});

test("existing-target merge preflight accepts identical IDs as no-op duplicates", async () => {
  const input = existingTargetMergeInput();
  input.backups.targetRecords = input.backups.sourceRecords.map(row => ({ ...row }));
  input.jobFiles.targetRecords = input.jobFiles.sourceRecords.slice();
  const plan = await load().buildExistingTargetMergePlan(input);
  assert.equal(plan.ok, true);
  assert.equal(plan.plans.backups.addCount, 0);
  assert.equal(plan.plans.jobFiles.addCount, 0);
});

test("existing-target merge preflight rejects same-ID content conflicts before any write plan", async () => {
  const input = existingTargetMergeInput();
  input.backups.targetRecords = [{ ...input.backups.sourceRecords[0], data: { hours: 99 } }];
  const plan = await load().buildExistingTargetMergePlan(input);
  assert.equal(plan.ok, false);
  assert.equal(plan.code, "existing-target-merge-conflict-or-incomplete-comparison");
});

test("existing-target merge preflight rejects unverified JOB FILE owner marker", async () => {
  const input = existingTargetMergeInput({ jobFileOwnerMarker: "another-owner" });
  const plan = await load().buildExistingTargetMergePlan(input);
  assert.equal(plan.ok, false);
  assert.equal(plan.code, "existing-target-merge-job-file-owner-mismatch");
});

test("existing-target merge preflight rejects non-quiesced sessions and unverified archives", async () => {
  const input = existingTargetMergeInput();
  input.protection = { ...input.protection, syncAllowed: true };
  const notQuiesced = await load().buildExistingTargetMergePlan(input);
  assert.equal(notQuiesced.code, "existing-target-merge-session-not-quiesced");
  const noArchive = await load().buildExistingTargetMergePlan(existingTargetMergeInput({
    archiveVerification: { ok: false }
  }));
  assert.equal(noArchive.code, "existing-target-merge-archive-not-verified");
});

test("existing-target merge executor refuses to run without a stable quiesced owner session", async () => {
  let opened = false;
  const api = load();
  const result = await api.executeExistingTargetMerge({
    async databases() { return []; },
    open() { opened = true; throw new Error("must not open"); }
  }, {
    ownerUserId: "owner-merge-test",
    archiveId: "archive-1",
    jobFileOwnerMarker: "owner-merge-test",
    async getProtectionSnapshot() { return { state: "legacy-active" }; }
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "existing-target-merge-session-not-quiesced");
  assert.equal(opened, false);
});

test("existing-target merge executor rejects malformed inputs without opening IndexedDB", async () => {
  let opened = false;
  const result = await load().executeExistingTargetMerge({
    async databases() { return []; },
    open() { opened = true; throw new Error("must not open"); }
  }, null);
  assert.equal(result.ok, false);
  assert.equal(result.code, "existing-target-merge-execution-input-invalid");
  assert.equal(opened, false);
});

test("unsupported browsers fail closed without opening a database", async () => {
  const result = await load().inspectIndexedDB({ open() { throw new Error("must not open"); } });
  assert.equal(result.supported, false);
  assert.equal(result.readOnly, true);
  assert.equal(result.databases.length, 0);
});

test("database inventory API failures are reported without creating or opening databases", async () => {
  let opened = false;
  const result = await load().inspectIndexedDB({
    async databases() { throw new Error("permission denied"); },
    open() { opened = true; throw new Error("must not open"); }
  });
  assert.equal(result.supported, false);
  assert.equal(result.readOnly, true);
  assert.equal(result.databases.length, 0);
  assert.match(result.reason, /permission denied/);
  assert.equal(opened, false);
});

test("readiness report fails closed when database inventory cannot be read", async () => {
  let opened = false;
  const report = await load().inspectMigrationReadiness({
    async databases() { throw new Error("IndexedDB unavailable"); },
    open() { opened = true; throw new Error("must not open"); }
  });
  assert.equal(report.ready, false);
  assert.equal(report.supported, false);
  assert.equal(report.readOnly, true);
  assert.equal(report.databases.length, 0);
  assert.equal(opened, false);
});

test("record inventory counts records, missing and duplicate IDs, and nested Blob data", () => {
  const api = load();
  const report = api.inspectRecordSet([
    { id: "a", file: new Blob(["abc"], { type: "text/plain" }) },
    { id: "a", nested: { file: new Blob(["12345"], { type: "application/pdf" }) } },
    { value: "missing id" }
  ]);
  assert.equal(report.ok, false);
  assert.equal(report.recordCount, 3);
  assert.equal(report.uniqueIdCount, 1);
  assert.equal(report.missingIdCount, 1);
  assert.deepEqual(Array.from(report.duplicateIds), ["a"]);
  assert.equal(report.blobCount, 2);
  assert.equal(report.blobBytes, 8);
  assert.equal(report.readOnly, true);
});

test("record inventory handles empty record sets and rejects invalid input", () => {
  const api = load();
  const empty = api.inspectRecordSet([]);
  assert.equal(empty.ok, true);
  assert.equal(empty.recordCount, 0);
  assert.equal(empty.blobBytes, 0);
  assert.throws(() => api.inspectRecordSet(null), /rekordtömb/);
});

test("readiness report inspects existing legacy stores without writes", async () => {
  const { factory, calls } = createIndexedDBMock({
    records: [
      { id: "backup-1", payload: { version: 1 } },
      { id: "backup-2", file: new Blob(["backup"], { type: "application/json" }) }
    ]
  });
  const api = load();
  const report = await api.inspectMigrationReadiness(factory);
  assert.equal(report.readOnly, true);
  assert.equal(report.ready, false);
  assert.equal(report.databases.length, 2);
  assert.equal(report.databases[0].status, "inspected-ready");
  assert.equal(report.databases[0].recordCount, 2);
  assert.equal(report.databases[0].blobCount, 1);
  assert.equal(report.databases[0].blobBytes, 6);
  assert.equal(report.databases[1].status, "source-missing");
  assert.deepEqual(Array.from(calls.modes), ["readonly"]);
  assert.equal(calls.closed, 1);
});

test("readiness report fails closed when target already exists", async () => {
  const factory = {
    async databases() {
      return [
        { name: "myshift_auto_backups_v1", version: 1 },
        { name: "myshift_sajat_auto_backups_v1", version: 1 }
      ];
    },
    open() { throw new Error("existing target must prevent source open"); }
  };
  const report = await load().inspectMigrationReadiness(factory);
  assert.equal(report.ready, false);
  assert.equal(report.databases[0].status, "target-exists-review-required");
});

test("readiness report marks invalid source records for review", async () => {
  const { factory } = createIndexedDBMock({ records: [{ value: "no id" }] });
  const report = await load().inspectMigrationReadiness(factory);
  assert.equal(report.ready, false);
  assert.equal(report.databases[0].status, "record-integrity-review-required");
  assert.equal(report.databases[0].missingIdCount, 1);
});

test("record comparison detects missing, extra and changed records", async () => {
  const compare = load();
  const result = await compare.compareRecords(
    [{ id: "a", createdAt: 1, data: { hours: 8 } }, { id: "b", createdAt: 2, data: { hours: 4 } }],
    [{ id: "a", createdAt: 1, data: { hours: 8 } }, { id: "c", createdAt: 3, data: { hours: 2 } }]
  );
  assert.equal(result.ok, false);
  assert.deepEqual(Array.from(result.missingIds), ["b"]);
  assert.deepEqual(Array.from(result.extraIds), ["c"]);
});

test("record comparison verifies Blob MIME type and exact bytes", async () => {
  const compare = load({ async databases() { return []; } });
  const sourceBlob = new Blob(["JOB FILE content"], { type: "application/pdf" });
  const sameBlob = new Blob(["JOB FILE content"], { type: "application/pdf" });
  const differentBytes = new Blob(["JOB FILE altered"], { type: "application/pdf" });
  const differentType = new Blob(["JOB FILE content"], { type: "image/png" });
  assert.equal((await compare.compareRecords([{ id: "f1", blob: sourceBlob }], [{ id: "f1", blob: sameBlob }])).ok, true);
  assert.equal((await compare.compareRecords([{ id: "f1", blob: sourceBlob }], [{ id: "f1", blob: differentBytes }])).ok, false);
  assert.equal((await compare.compareRecords([{ id: "f1", blob: sourceBlob }], [{ id: "f1", blob: differentType }])).ok, false);
});

test("record comparison handles cyclic structured-clone values", async () => {
  const api = load();
  const left = { id: "cycle", details: { label: "JOB FILE" } };
  left.details.parent = left;
  const right = { id: "cycle", details: { label: "JOB FILE" } };
  right.details.parent = right;
  const changed = { id: "cycle", details: { label: "changed" } };
  changed.details.parent = changed;
  assert.equal((await api.compareRecords([left], [right])).ok, true);
  assert.equal((await api.compareRecords([left], [changed])).ok, false);
});

test("record comparison rejects null identifiers consistently with inventory", async () => {
  const api = load();
  await assert.rejects(() => api.compareRecords([{ id: null }], []), /hiányzó vagy duplikált id/);
  await assert.rejects(() => api.compareRecords([], [{ id: null }]), /hiányzó vagy duplikált id/);
});

test("record comparison rejects duplicate or missing record identifiers", async () => {
  const compare = load({ async databases() { return []; } });
  await assert.rejects(() => compare.compareRecords([{ id: "x" }, { id: "x" }], []), /duplikált id/);
  await assert.rejects(() => compare.compareRecords([{}], []), /hiányzó vagy duplikált id/);
});


function createIndexedDBMock({ exists = true, stores = ["snapshots"], records = [{ id: "one", value: 8 }], upgrade = false, openFailure = false, readFailure = false, abortRead = false } = {}) {
  const calls = { opened: 0, modes: [], closed: 0, aborted: 0 };
  const db = {
    version: 3,
    objectStoreNames: stores,
    close() { calls.closed += 1; },
    transaction(storeName, mode) {
      calls.modes.push(mode);
      const tx = {
        objectStore() {
          return { getAll() {
            const request = {};
            queueMicrotask(() => {
              if (readFailure) {
                request.error = new Error("mock read failure");
                request.onerror && request.onerror();
                queueMicrotask(() => tx.onerror && tx.onerror());
              } else {
                request.result = records;
                request.onsuccess && request.onsuccess();
                queueMicrotask(() => {
                  if (abortRead) {
                    tx.error = new Error("mock transaction abort");
                    tx.onabort && tx.onabort();
                  } else {
                    tx.oncomplete && tx.oncomplete();
                  }
                });
              }
            });
            return request;
          } };
        }
      };
      return tx;
    }
  };
  const factory = {
    async databases() { return exists ? [{ name: "myshift_auto_backups_v1", version: 3 }] : []; },
    open() {
      calls.opened += 1;
      const request = {};
      queueMicrotask(() => {
        if (upgrade) {
          const transaction = { abort() { calls.aborted += 1; } };
          request.onupgradeneeded && request.onupgradeneeded({ target: { transaction } });
        } else if (openFailure) {
          request.error = new Error("mock open failure");
          request.onerror && request.onerror();
        } else {
          request.result = db;
          request.onsuccess && request.onsuccess();
        }
      });
      return request;
    }
  };
  return { factory, calls };
}

test("read-only record inspection returns records and closes the database", async () => {
  const { factory, calls } = createIndexedDBMock();
  const result = await load().readDatabaseRecords(factory, "myshift_auto_backups_v1", "snapshots");
  assert.equal(result.readOnly, true);
  assert.equal(result.databaseVersion, 3);
  assert.equal(result.storeName, "snapshots");
  assert.equal(result.records[0].id, "one");
  assert.deepEqual(calls.modes, ["readonly"]);
  assert.equal(calls.closed, 1);
});

test("missing database is never opened or created", async () => {
  const { factory, calls } = createIndexedDBMock({ exists: false });
  await assert.rejects(() => load().readDatabaseRecords(factory, "myshift_auto_backups_v1", "snapshots"), /nem létezik/);
  assert.equal(calls.opened, 0);
});

test("missing object store fails and closes the database", async () => {
  const { factory, calls } = createIndexedDBMock({ stores: ["other"] });
  await assert.rejects(() => load().readDatabaseRecords(factory, "myshift_auto_backups_v1", "snapshots"), /object store/);
  assert.equal(calls.closed, 1);
});

test("database upgrade is aborted rather than creating or modifying a database", async () => {
  const { factory, calls } = createIndexedDBMock({ upgrade: true });
  await assert.rejects(() => load().readDatabaseRecords(factory, "myshift_auto_backups_v1", "snapshots"), /verziófrissítést/);
  assert.equal(calls.aborted, 1);
});


test("database open errors are propagated without leaving a connection", async () => {
  const { factory, calls } = createIndexedDBMock({ openFailure: true });
  await assert.rejects(() => load().readDatabaseRecords(factory, "myshift_auto_backups_v1", "snapshots"), /mock open failure/);
  assert.equal(calls.opened, 1);
  assert.equal(calls.closed, 0);
});

test("read request errors reject and close the database", async () => {
  const { factory, calls } = createIndexedDBMock({ readFailure: true });
  await assert.rejects(() => load().readDatabaseRecords(factory, "myshift_auto_backups_v1", "snapshots"), /mock read failure/);
  assert.equal(calls.modes[0], "readonly");
  assert.equal(calls.closed, 1);
});

test("aborted read transactions reject and close the database", async () => {
  const { factory, calls } = createIndexedDBMock({ abortRead: true });
  await assert.rejects(() => load().readDatabaseRecords(factory, "myshift_auto_backups_v1", "snapshots"), /mock transaction abort/);
  assert.equal(calls.closed, 1);
});


test("late successful open after aborted upgrade closes the unexpected connection", async () => {
  let closed = 0;
  const db = {
    version: 1,
    objectStoreNames: ["snapshots"],
    close() { closed += 1; }
  };
  const factory = {
    async databases() { return [{ name: "myshift_auto_backups_v1", version: 1 }]; },
    open() {
      const request = {};
      queueMicrotask(() => {
        request.onupgradeneeded({ target: { transaction: { abort() {} } } });
        queueMicrotask(() => {
          request.result = db;
          request.onsuccess();
        });
      });
      return request;
    }
  };
  await assert.rejects(
    () => load().readDatabaseRecords(factory, "myshift_auto_backups_v1", "snapshots"),
    /verziófrissítést/
  );
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(closed, 1);
});


test("Map and Set records compare by content regardless of insertion order", async () => {
  const api = load();
  const leftMap = new Map([
    [{ key: "first" }, { value: 1 }],
    [{ key: "second" }, { value: 2 }]
  ]);
  const rightMap = new Map([
    [{ key: "second" }, { value: 2 }],
    [{ key: "first" }, { value: 1 }]
  ]);
  const leftSet = new Set([{ tag: "a" }, { tag: "b" }]);
  const rightSet = new Set([{ tag: "b" }, { tag: "a" }]);
  assert.equal((await api.compareRecords([{ id: "map", data: leftMap }], [{ id: "map", data: rightMap }])).ok, true);
  assert.equal((await api.compareRecords([{ id: "set", data: leftSet }], [{ id: "set", data: rightSet }])).ok, true);
});

test("Map and Set comparison detects changed nested values", async () => {
  const api = load();
  assert.equal((await api.compareRecords(
    [{ id: "map", data: new Map([["key", { value: 1 }]]) }],
    [{ id: "map", data: new Map([["key", { value: 2 }]]) }]
  )).ok, false);
  assert.equal((await api.compareRecords(
    [{ id: "set", data: new Set([{ value: 1 }]) }],
    [{ id: "set", data: new Set([{ value: 2 }]) }]
  )).ok, false);
});

test("Map and Set comparison handles self-referential collections", async () => {
  const api = load();
  const leftMap = new Map();
  leftMap.set("self", leftMap);
  const rightMap = new Map();
  rightMap.set("self", rightMap);
  const leftSet = new Set();
  leftSet.add(leftSet);
  const rightSet = new Set();
  rightSet.add(rightSet);
  assert.equal((await api.compareRecords([{ id: "map", data: leftMap }], [{ id: "map", data: rightMap }])).ok, true);
  assert.equal((await api.compareRecords([{ id: "set", data: leftSet }], [{ id: "set", data: rightSet }])).ok, true);
});

test("failed Map and Set candidates do not contaminate later candidate comparisons", async () => {
  const api = load();
  const leftMap = new Map([
    [{ id: "same" }, { nested: { expected: true } }],
    [{ id: "same" }, { nested: { expected: false } }]
  ]);
  const rightMap = new Map([
    [{ id: "same" }, { nested: { expected: false } }],
    [{ id: "same" }, { nested: { expected: true } }]
  ]);
  const leftSet = new Set([{ nested: { value: 1 }, extra: "x" }, { nested: { value: 1 }, extra: "y" }]);
  const rightSet = new Set([{ nested: { value: 1 }, extra: "y" }, { nested: { value: 1 }, extra: "x" }]);
  assert.equal((await api.compareRecords([{ id: "map", data: leftMap }], [{ id: "map", data: rightMap }])).ok, true);
  assert.equal((await api.compareRecords([{ id: "set", data: leftSet }], [{ id: "set", data: rightSet }])).ok, true);
});

test("Map entry keys and values support nested typed data", async () => {
  const api = load();
  const left = new Map([[{ key: new Uint8Array([1, 2, 3]) }, { date: new Date("2026-01-02T03:04:05Z") }]]);
  const right = new Map([[{ key: new Uint8Array([1, 2, 3]) }, { date: new Date("2026-01-02T03:04:05Z") }]]);
  assert.equal((await api.compareRecords([{ id: "complex", data: left }], [{ id: "complex", data: right }])).ok, true);
});


test("record comparison preserves shared-reference topology", async () => {
  const api = load();
  const sharedSource = { value: "shared" };
  const sharedTarget = { value: "shared" };
  const sameGraph = await api.compareRecords(
    [{ id: "graph", data: { first: sharedSource, second: sharedSource } }],
    [{ id: "graph", data: { first: sharedTarget, second: sharedTarget } }]
  );
  assert.equal(sameGraph.ok, true);

  const splitTarget = { value: "shared" };
  const differentGraph = await api.compareRecords(
    [{ id: "graph", data: { first: sharedSource, second: sharedSource } }],
    [{ id: "graph", data: { first: sharedTarget, second: splitTarget } }]
  );
  assert.equal(differentGraph.ok, false);
});

test("record comparison tracks identical object references across source and target graphs", async () => {
  const api = load();
  const sharedAcrossBoth = { value: "same instance" };
  const separateTarget = { value: "same instance" };
  const result = await api.compareRecords(
    [{ id: "graph", data: { first: sharedAcrossBoth, second: sharedAcrossBoth } }],
    [{ id: "graph", data: { first: sharedAcrossBoth, second: separateTarget } }]
  );
  assert.equal(result.ok, false);
});

test("Map and Set comparisons preserve shared references across entries", async () => {
  const api = load();
  const leftShared = { marker: "shared" };
  const rightShared = { marker: "shared" };
  const splitRight = { marker: "shared" };
  const leftMap = new Map([["one", leftShared], ["two", leftShared]]);
  const validMap = new Map([["two", rightShared], ["one", rightShared]]);
  const invalidMap = new Map([["one", rightShared], ["two", splitRight]]);
  assert.equal((await api.compareRecords([{ id: "map", data: leftMap }], [{ id: "map", data: validMap }])).ok, true);
  assert.equal((await api.compareRecords([{ id: "map", data: leftMap }], [{ id: "map", data: invalidMap }])).ok, false);

  const leftSetObject = { marker: "set-shared" };
  const rightSetObject = { marker: "set-shared" };
  const rightSetSplit = { marker: "set-shared" };
  assert.equal((await api.compareRecords(
    [{ id: "set", data: new Set([leftSetObject, { ref: leftSetObject }]) }],
    [{ id: "set", data: new Set([{ ref: rightSetObject }, rightSetObject]) }]
  )).ok, true);
  assert.equal((await api.compareRecords(
    [{ id: "set", data: new Set([leftSetObject, { ref: leftSetObject }]) }],
    [{ id: "set", data: new Set([{ ref: rightSetObject }, rightSetSplit]) }]
  )).ok, false);
});


test("record inventory counts unique Blobs nested in Maps and Sets", () => {
  const api = load();
  const sharedBlob = new Blob(["shared"], { type: "text/plain" });
  const secondBlob = new Blob(["pdf-data"], { type: "application/pdf" });
  const nestedMap = new Map([
    [sharedBlob, new Set([sharedBlob, { attachment: secondBlob }])]
  ]);
  const report = api.inspectRecordSet([{ id: "nested-blobs", attachments: nestedMap }]);
  assert.equal(report.ok, true);
  assert.equal(report.blobCount, 2);
  assert.equal(report.blobBytes, "shared".length + "pdf-data".length);
});

test("record inventory safely traverses cyclic Maps and Sets", () => {
  const api = load();
  const blob = new Blob(["cycle"], { type: "text/plain" });
  const map = new Map();
  const set = new Set();
  map.set("self", map);
  map.set("set", set);
  set.add(map);
  set.add(blob);
  const report = api.inspectRecordSet([{ id: "cyclic", value: map }]);
  assert.equal(report.ok, true);
  assert.equal(report.blobCount, 1);
  assert.equal(report.blobBytes, 5);
});


test("record inventory traverses deeply nested values without recursive stack growth", () => {
  const api = load();
  const blob = new Blob(["deep"], { type: "text/plain" });
  const root = { id: "deep" };
  let cursor = root;
  for (let i = 0; i < 20000; i += 1) {
    cursor.child = {};
    cursor = cursor.child;
  }
  cursor.attachment = blob;
  const report = api.inspectRecordSet([root]);
  assert.equal(report.ok, true);
  assert.equal(report.recordCount, 1);
  assert.equal(report.blobCount, 1);
  assert.equal(report.blobBytes, 4);
});


test("record comparison handles deeply nested values without recursive stack growth", async () => {
  const api = load();
  const left = { id: "deep" };
  const right = { id: "deep" };
  let leftCursor = left;
  let rightCursor = right;
  for (let i = 0; i < 20000; i += 1) {
    leftCursor.child = {};
    rightCursor.child = {};
    leftCursor = leftCursor.child;
    rightCursor = rightCursor.child;
  }
  leftCursor.value = new Uint8Array([1, 2, 3]);
  rightCursor.value = new Uint8Array([1, 2, 3]);
  assert.equal((await api.compareRecords([left], [right])).ok, true);
  rightCursor.value = new Uint8Array([1, 2, 4]);
  const changed = await api.compareRecords([left], [right]);
  assert.equal(changed.ok, false);
  assert.deepEqual(Array.from(changed.mismatchedIds), ["deep"]);
});


test("Map and Set comparisons stop safely at the configured collection-size bound", async () => {
  const api = load();
  const mapResult = await api.compareRecords(
    [{ id: "large-map", value: new Map(Array.from({ length: 65 }, (_, i) => [i, i])) }],
    [{ id: "large-map", value: new Map(Array.from({ length: 65 }, (_, i) => [i, i])) }]
  );
  assert.equal(mapResult.ok, false);
  assert.equal(mapResult.incomplete, true);
  assert.equal(mapResult.status, "limit-exceeded");
  const setResult = await api.compareRecords(
    [{ id: "large-set", value: new Set(Array.from({ length: 65 }, (_, i) => i)) }],
    [{ id: "large-set", value: new Set(Array.from({ length: 65 }, (_, i) => i)) }]
  );
  assert.equal(setResult.ok, false);
  assert.equal(setResult.incomplete, true);
  assert.equal(setResult.status, "limit-exceeded");
});

test("comparison work budget returns an explicit incomplete result, never a match", async () => {
  const api = load();
  const result = await api.compareRecords(
    [{ id: "budget", value: new Set([{ a: 1 }, { a: 2 }, { a: 3 }]) }],
    [{ id: "budget", value: new Set([{ a: 1 }, { a: 2 }, { a: 3 }]) }],
    { maxComparisons: 2 }
  );
  assert.equal(result.ok, false);
  assert.equal(result.incomplete, true);
  assert.equal(result.status, "limit-exceeded");
});

test("pre-aborted comparison returns an explicit aborted result", async () => {
  const api = load();
  const controller = new AbortController();
  controller.abort();
  const result = await api.compareRecords([{ id: "aborted", value: { a: 1 } }], [{ id: "aborted", value: { a: 1 } }], { signal: controller.signal });
  assert.equal(result.ok, false);
  assert.equal(result.incomplete, true);
  assert.equal(result.status, "aborted");
});

test("comparison defaults remain backward compatible and report completion metadata", async () => {
  const result = await load().compareRecords([{ id: "legacy", value: new Map([[1, 2]]) }], [{ id: "legacy", value: new Map([[1, 2]]) }]);
  assert.equal(result.ok, true);
  assert.equal(result.incomplete, false);
  assert.equal(result.status, "complete");
  assert.ok(result.comparisons > 0);
});


test("Map and Set candidate signatures reduce comparisons without changing deep equality", async () => {
  const api = load();
  const setLeft = new Set(Array.from({ length: 12 }, (_, i) => ({ ["field-" + i]: { value: i } })));
  const setRight = new Set(Array.from({ length: 12 }, (_, i) => ({ ["field-" + i]: { value: i } })).reverse());
  const setResult = await api.compareRecords(
    [{ id: "indexed-set", value: setLeft }],
    [{ id: "indexed-set", value: setRight }],
    { maxComparisons: 1000 }
  );
  assert.equal(setResult.ok, true);
  assert.equal(setResult.status, "complete");

  const mapLeft = new Map(Array.from({ length: 12 }, (_, i) => ["key-" + i, { ["field-" + i]: i }]));
  const mapRight = new Map(Array.from({ length: 12 }, (_, i) => ["key-" + i, { ["field-" + i]: i }]).reverse());
  const mapResult = await api.compareRecords(
    [{ id: "indexed-map", value: mapLeft }],
    [{ id: "indexed-map", value: mapRight }],
    { maxComparisons: 1000 }
  );
  assert.equal(mapResult.ok, true);
  assert.equal(mapResult.status, "complete");
});

test("candidate signatures remain a filter and never replace full Map or Set equality", async () => {
  const api = load();
  const setResult = await api.compareRecords(
    [{ id: "signature-set", value: new Set([{ a: 1 }, { b: 2 }]) }],
    [{ id: "signature-set", value: new Set([{ a: 9 }, { b: 2 }]) }]
  );
  assert.equal(setResult.ok, false);

  const mapResult = await api.compareRecords(
    [{ id: "signature-map", value: new Map([["a", { value: 1 }], ["b", { value: 2 }]]) }],
    [{ id: "signature-map", value: new Map([["a", { value: 9 }], ["b", { value: 2 }]]) }]
  );
  assert.equal(mapResult.ok, false);
});


test("Map and Set backtracking preserves topology with repeated shallow signatures", async () => {
  const api = load();
  const leftShared = { payload: { value: 7 } };
  const rightShared = { payload: { value: 7 } };
  const rightSplit = { payload: { value: 7 } };
  const leftMap = new Map([
    [{ group: "same" }, leftShared],
    [{ group: "same" }, { link: leftShared }]
  ]);
  const matchingMap = new Map([
    [{ group: "same" }, { link: rightShared }],
    [{ group: "same" }, rightShared]
  ]);
  const mismatchingMap = new Map([
    [{ group: "same" }, { link: rightShared }],
    [{ group: "same" }, rightSplit]
  ]);
  assert.equal((await api.compareRecords([{ id: "ambiguous-map", value: leftMap }], [{ id: "ambiguous-map", value: matchingMap }])).ok, true);
  assert.equal((await api.compareRecords([{ id: "ambiguous-map", value: leftMap }], [{ id: "ambiguous-map", value: mismatchingMap }])).ok, false);

  const leftSetShared = { payload: { value: 9 } };
  const rightSetShared = { payload: { value: 9 } };
  const rightSetSplit = { payload: { value: 9 } };
  const leftSet = new Set([leftSetShared, { link: leftSetShared }]);
  const matchingSet = new Set([{ link: rightSetShared }, rightSetShared]);
  const mismatchingSet = new Set([{ link: rightSetShared }, rightSetSplit]);
  assert.equal((await api.compareRecords([{ id: "ambiguous-set", value: leftSet }], [{ id: "ambiguous-set", value: matchingSet }])).ok, true);
  assert.equal((await api.compareRecords([{ id: "ambiguous-set", value: leftSet }], [{ id: "ambiguous-set", value: mismatchingSet }])).ok, false);
});

test("cyclic Maps and Sets with repeated signatures compare without losing topology", async () => {
  const api = load();
  const leftMap = new Map();
  const leftSet = new Set();
  leftMap.set("self", leftMap);
  leftMap.set("set", leftSet);
  leftSet.add(leftMap);
  leftSet.add({ marker: "same" });

  const rightMap = new Map();
  const rightSet = new Set();
  rightMap.set("set", rightSet);
  rightMap.set("self", rightMap);
  rightSet.add({ marker: "same" });
  rightSet.add(rightMap);

  const result = await api.compareRecords(
    [{ id: "cyclic-collections", value: leftMap }],
    [{ id: "cyclic-collections", value: rightMap }]
  );
  assert.equal(result.ok, true);
  assert.equal(result.status, "complete");
});

test("Map and Set candidate indexing respects the work budget", async () => {
  const api = load();
  const left = new Set(Array.from({ length: 20 }, () => ({ repeated: true, nested: { value: 1 } })));
  const right = new Set(Array.from({ length: 20 }, () => ({ repeated: true, nested: { value: 1 } })));
  const result = await api.compareRecords(
    [{ id: "ambiguous-budget", value: left }],
    [{ id: "ambiguous-budget", value: right }],
    { maxComparisons: 100 }
  );
  assert.equal(result.ok, false);
  assert.equal(result.incomplete, true);
  assert.equal(result.status, "limit-exceeded");
});


test("migration safety gate accepts only complete exact matches", async () => {
  const api = load();
  const exact = await api.compareRecords(
    [{ id: "safe", value: { payload: new Uint8Array([1, 2, 3]) } }],
    [{ id: "safe", value: { payload: new Uint8Array([1, 2, 3]) } }]
  );
  assert.equal(api.isComparisonSafeForMigration(exact), true);

  const mismatch = await api.compareRecords(
    [{ id: "different", value: 1 }],
    [{ id: "different", value: 2 }]
  );
  assert.equal(api.isComparisonSafeForMigration(mismatch), false);

  const incomplete = await api.compareRecords(
    [{ id: "limited", value: { a: 1 } }],
    [{ id: "limited", value: { a: 1 } }],
    { maxComparisons: 1 }
  );
  assert.equal(incomplete.incomplete, true);
  assert.equal(api.isComparisonSafeForMigration(incomplete), false);
  assert.equal(api.isComparisonSafeForMigration({ ok: true, status: "complete" }), false);
  assert.equal(api.isComparisonSafeForMigration(null), false);
});

test("migration safety gate rejects missing, extra, and mismatched records", async () => {
  const api = load();
  const cases = [
    [[{ id: "source", value: 1 }], []],
    [[], [{ id: "target", value: 1 }]],
    [[{ id: "same", value: 1 }], [{ id: "same", value: 2 }]]
  ];
  for (const [source, target] of cases) {
    const result = await api.compareRecords(source, target);
    assert.equal(result.ok, false);
    assert.equal(api.isComparisonSafeForMigration(result), false);
  }
});


test("IndexedDB inventory migration gate accepts only both fully inspected legacy stores", () => {
  const api = load();
  const report = {
    supported: true,
    readOnly: true,
    ready: true,
    databases: [
      {
        sourceName: "myshift_auto_backups_v1",
        targetName: "myshift_sajat_auto_backups_v1",
        storeName: "snapshots",
        sourceExists: true,
        targetExists: false,
        status: "inspected-ready",
        sourceVersion: 1,
        recordCount: 4,
        uniqueIdCount: 4,
        missingIdCount: 0,
        duplicateIds: [],
        blobCount: 0,
        blobBytes: 0
      },
      {
        sourceName: "myshift_job_file_v1",
        targetName: "myshift_sajat_job_file_v1",
        storeName: "files",
        sourceExists: true,
        targetExists: false,
        status: "inspected-ready",
        sourceVersion: 2,
        recordCount: 3,
        uniqueIdCount: 3,
        missingIdCount: 0,
        duplicateIds: [],
        blobCount: 3,
        blobBytes: 4096
      }
    ]
  };
  assert.equal(api.isIndexedDBInventorySafeForMigration(report), true);
  assert.equal(api.isIndexedDBInventorySafeForMigration({ ...report, ready: false }), false);
  assert.equal(api.isIndexedDBInventorySafeForMigration({ ...report, supported: false }), false);
  assert.equal(api.isIndexedDBInventorySafeForMigration({ ...report, databases: report.databases.slice(0, 1) }), false);
});

test("IndexedDB inventory migration gate rejects conflicts and incomplete JOB FILE Blob inventory", () => {
  const api = load();
  const base = {
    supported: true, readOnly: true, ready: true,
    databases: [
      { sourceName: "myshift_auto_backups_v1", targetName: "myshift_sajat_auto_backups_v1", storeName: "snapshots", sourceExists: true, targetExists: false, status: "inspected-ready", sourceVersion: 1, recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0 },
      { sourceName: "myshift_job_file_v1", targetName: "myshift_sajat_job_file_v1", storeName: "files", sourceExists: true, targetExists: false, status: "inspected-ready", sourceVersion: 1, recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 1, blobBytes: 1024 }
    ]
  };
  const altered = structuredClone(base);
  altered.databases[1].blobCount = null;
  assert.equal(api.isIndexedDBInventorySafeForMigration(altered), false);
  const conflict = structuredClone(base);
  conflict.databases[1].targetExists = true;
  assert.equal(api.isIndexedDBInventorySafeForMigration(conflict), false);
  const duplicate = structuredClone(base);
  duplicate.databases[0].duplicateIds = ["duplicate"];
  assert.equal(api.isIndexedDBInventorySafeForMigration(duplicate), false);
  const incomplete = structuredClone(base);
  incomplete.databases[1].status = "inspection-error";
  assert.equal(api.isIndexedDBInventorySafeForMigration(incomplete), false);
});


test("combined migration preflight requires safe inventory and exact comparisons for both stores", () => {
  const api = load();
  const inventory = {
    supported: true, readOnly: true, ready: true,
    databases: [
      { sourceName: "myshift_auto_backups_v1", targetName: "myshift_sajat_auto_backups_v1", storeName: "snapshots", sourceExists: true, targetExists: false, status: "inspected-ready", sourceVersion: 1, recordCount: 2, uniqueIdCount: 2, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0 },
      { sourceName: "myshift_job_file_v1", targetName: "myshift_sajat_job_file_v1", storeName: "files", sourceExists: true, targetExists: false, status: "inspected-ready", sourceVersion: 1, recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 1, blobBytes: 2048 }
    ]
  };
  const exact = count => ({ ok: true, incomplete: false, status: "complete", sourceCount: count, targetCount: count, missingIds: [], mismatchedIds: [], extraIds: [] });
  const input = { inventory, comparisons: { backups: exact(2), jobFiles: exact(1) } };
  assert.equal(api.isCompleteMigrationPreflight(input), true);
  assert.equal(api.isCompleteMigrationPreflight({ ...input, comparisons: { backups: exact(2) } }), false);
  assert.equal(api.isCompleteMigrationPreflight({ ...input, comparisons: { backups: exact(2), jobFiles: { ...exact(1), incomplete: true } } }), false);
  assert.equal(api.isCompleteMigrationPreflight({ ...input, comparisons: { backups: exact(1), jobFiles: exact(1) } }), false);
  assert.equal(api.isCompleteMigrationPreflight({ ...input, inventory: { ...inventory, ready: false } }), false);
  assert.equal(api.isCompleteMigrationPreflight({ ...input, comparisons: { backups: exact(2), jobFiles: exact(1), extra: exact(0) } }), false);
});


test("migration preflight revalidation requires a fresh complete inventory and fresh comparisons", () => {
  const api = load();
  const makeInput = () => ({
    inventory: {
      supported: true, readOnly: true, ready: true,
      databases: [
        { sourceName: "myshift_auto_backups_v1", targetName: "myshift_sajat_auto_backups_v1", storeName: "snapshots", sourceExists: true, targetExists: false, status: "inspected-ready", sourceVersion: 1, recordCount: 2, uniqueIdCount: 2, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0 },
        { sourceName: "myshift_job_file_v1", targetName: "myshift_sajat_job_file_v1", storeName: "files", sourceExists: true, targetExists: false, status: "inspected-ready", sourceVersion: 2, recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 1, blobBytes: 2048 }
      ]
    },
    comparisons: {
      backups: { ok: true, incomplete: false, status: "complete", sourceCount: 2, targetCount: 2, missingIds: [], mismatchedIds: [], extraIds: [] },
      jobFiles: { ok: true, incomplete: false, status: "complete", sourceCount: 1, targetCount: 1, missingIds: [], mismatchedIds: [], extraIds: [] }
    }
  });
  const first = makeInput();
  const second = makeInput();
  assert.equal(api.isMigrationPreflightRevalidated(first, second), true);
  assert.equal(api.isMigrationPreflightRevalidated(first, first), false);
  assert.equal(api.isMigrationPreflightRevalidated(first, { ...makeInput(), inventory: first.inventory }), false);
  const changedVersion = makeInput();
  changedVersion.inventory.databases[0].sourceVersion = 3;
  assert.equal(api.isMigrationPreflightRevalidated(first, changedVersion), false);
  const incomplete = makeInput();
  incomplete.comparisons.jobFiles = { ...incomplete.comparisons.jobFiles, status: "aborted", incomplete: true, ok: false };
  assert.equal(api.isMigrationPreflightRevalidated(first, incomplete), false);
});


test("migration attempt classifier never treats partial or failed work as complete", () => {
  const api = load();
  const preflight = {
    inventory: {
      supported: true, readOnly: true, ready: true,
      databases: [
        { sourceName: "myshift_auto_backups_v1", targetName: "myshift_sajat_auto_backups_v1", storeName: "snapshots", sourceExists: true, targetExists: false, status: "inspected-ready", sourceVersion: 1, recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0 },
        { sourceName: "myshift_job_file_v1", targetName: "myshift_sajat_job_file_v1", storeName: "files", sourceExists: true, targetExists: false, status: "inspected-ready", sourceVersion: 1, recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 1, blobBytes: 10 }
      ]
    },
    comparisons: {
      backups: { ok: true, incomplete: false, status: "complete", sourceCount: 1, targetCount: 1, missingIds: [], mismatchedIds: [], extraIds: [] },
      jobFiles: { ok: true, incomplete: false, status: "complete", sourceCount: 1, targetCount: 1, missingIds: [], mismatchedIds: [], extraIds: [] }
    }
  };
  const classify = steps => api.classifyMigrationAttempt({ preflight, steps });
  assert.equal(classify({ backups: "not-started", jobFiles: "not-started" }), "not-started");
  assert.equal(classify({ backups: "verified", jobFiles: "verified" }), "verified-complete");
  assert.equal(classify({ backups: "verified", jobFiles: "copying" }), "partial-recovery-required");
  assert.equal(classify({ backups: "copied", jobFiles: "not-started" }), "partial-recovery-required");
  assert.equal(classify({ backups: "failed", jobFiles: "not-started" }), "recovery-required");
  assert.equal(classify({ backups: "verified" }), "invalid-attempt");
  assert.equal(classify({ backups: "unknown", jobFiles: "not-started" }), "invalid-attempt");
  assert.equal(api.classifyMigrationAttempt({ preflight: {}, steps: { backups: "verified", jobFiles: "verified" } }), "blocked-preflight");
});


test("migration target classifier distinguishes absent, exact, partial, and conflicting targets", () => {
  const api = load();
  const exact = count => ({ ok: true, incomplete: false, status: "complete", sourceCount: count, targetCount: count, missingIds: [], mismatchedIds: [], extraIds: [] });
  const sourcePreflight = {
    inventory: {
      supported: true, readOnly: true, ready: true,
      databases: [
        { sourceName: "myshift_auto_backups_v1", targetName: "myshift_sajat_auto_backups_v1", storeName: "snapshots", sourceExists: true, targetExists: false, status: "inspected-ready", sourceVersion: 1, recordCount: 2, uniqueIdCount: 2, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0 },
        { sourceName: "myshift_job_file_v1", targetName: "myshift_sajat_job_file_v1", storeName: "files", sourceExists: true, targetExists: false, status: "inspected-ready", sourceVersion: 1, recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 1, blobBytes: 64 }
      ]
    },
    comparisons: { backups: exact(2), jobFiles: exact(1) }
  };
  const baseTarget = { exists: true, inspected: true, recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 1, blobBytes: 64 };
  const classify = (targetInventory, comparison = exact(1)) =>
    api.classifyMigrationTarget({ sourcePreflight, sourceName: "myshift_job_file_v1", targetInventory, comparison });
  assert.equal(classify({ exists: false }, null), "target-missing");
  assert.equal(classify(baseTarget), "target-exact-match");
  assert.equal(classify({ ...baseTarget, inspected: false }), "target-inspection-required");
  assert.equal(classify({ ...baseTarget, recordCount: 2, uniqueIdCount: 2 }, exact(2)), "target-conflict-review-required");
  assert.equal(classify({ ...baseTarget, blobBytes: 65 }), "target-conflict-review-required");
  assert.equal(classify(baseTarget, { ...exact(1), incomplete: true, status: "aborted", ok: false }), "target-conflict-review-required");
  assert.equal(api.classifyMigrationTarget({ sourcePreflight: {}, sourceName: "myshift_job_file_v1", targetInventory: baseTarget, comparison: exact(1) }), "blocked-source-preflight");
});


test("migration recovery requires fresh target inspection and never resumes over conflicts", () => {
  const api = load();
  const exact = count => ({ ok: true, incomplete: false, status: "complete", sourceCount: count, targetCount: count, missingIds: [], mismatchedIds: [], extraIds: [] });
  const sourcePreflight = {
    inventory: {
      supported: true, readOnly: true, ready: true,
      databases: [
        { sourceName: "myshift_auto_backups_v1", targetName: "myshift_sajat_auto_backups_v1", storeName: "snapshots", sourceExists: true, targetExists: false, status: "inspected-ready", sourceVersion: 1, recordCount: 2, uniqueIdCount: 2, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0 },
        { sourceName: "myshift_job_file_v1", targetName: "myshift_sajat_job_file_v1", storeName: "files", sourceExists: true, targetExists: false, status: "inspected-ready", sourceVersion: 1, recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 1, blobBytes: 64 }
      ]
    },
    comparisons: { backups: exact(2), jobFiles: exact(1) }
  };
  const makeAttempt = (targetInventory, comparison = null) => ({
    sourcePreflight, sourceName: "myshift_job_file_v1", targetInventory, comparison
  });
  const previous = makeAttempt({ exists: true, inspected: true, recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 1, blobBytes: 64 }, exact(1));
  const missingNow = makeAttempt({ exists: false });
  assert.equal(api.classifyMigrationRecovery({ previous, current: missingNow }), "safe-to-restart-from-empty");

  const exactNow = makeAttempt({ exists: true, inspected: true, recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 1, blobBytes: 64 }, exact(1));
  assert.equal(api.classifyMigrationRecovery({ previous, current: exactNow }), "already-migrated-verified");

  const conflictNow = makeAttempt({ exists: true, inspected: true, recordCount: 2, uniqueIdCount: 2, missingIdCount: 0, duplicateIds: [], blobCount: 1, blobBytes: 64 }, exact(2));
  assert.equal(api.classifyMigrationRecovery({ previous, current: conflictNow }), "manual-recovery-review-required");

  const incompleteNow = makeAttempt({ exists: true, inspected: false, recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 1, blobBytes: 64 }, exact(1));
  assert.equal(api.classifyMigrationRecovery({ previous, current: incompleteNow }), "fresh-recovery-inspection-required");
  assert.equal(api.classifyMigrationRecovery({ previous, current: previous }), "fresh-recovery-inspection-required");
});


test("migration completion requires both independently verified database steps", () => {
  const api = load();
  const exact = count => ({ ok: true, incomplete: false, status: "complete", sourceCount: count, targetCount: count, missingIds: [], mismatchedIds: [], extraIds: [] });
  const preflight = {
    inventory: {
      supported: true, readOnly: true, ready: true,
      databases: [
        { sourceName: "myshift_auto_backups_v1", targetName: "myshift_sajat_auto_backups_v1", storeName: "snapshots", sourceExists: true, targetExists: false, status: "inspected-ready", sourceVersion: 1, recordCount: 2, uniqueIdCount: 2, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0 },
        { sourceName: "myshift_job_file_v1", targetName: "myshift_sajat_job_file_v1", storeName: "files", sourceExists: true, targetExists: false, status: "inspected-ready", sourceVersion: 1, recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 1, blobBytes: 64 }
      ]
    },
    comparisons: { backups: exact(2), jobFiles: exact(1) }
  };
  const target = (recordCount, blobCount, blobBytes) => ({
    exists: true, inspected: true, recordCount, uniqueIdCount: recordCount,
    missingIdCount: 0, duplicateIds: [], blobCount, blobBytes
  });
  const complete = {
    preflight,
    steps: {
      backups: { status: "verified", comparison: exact(2), targetInventory: target(2, 0, 0) },
      jobFiles: { status: "verified", comparison: exact(1), targetInventory: target(1, 1, 64) }
    }
  };
  assert.equal(api.isMigrationCompletionVerified(complete), true);
  assert.equal(api.isMigrationCompletionVerified({ ...complete, steps: { ...complete.steps, jobFiles: { ...complete.steps.jobFiles, status: "pending" } } }), false);
  assert.equal(api.isMigrationCompletionVerified({ ...complete, steps: { backups: complete.steps.backups } }), false);
  assert.equal(api.isMigrationCompletionVerified({ ...complete, steps: { ...complete.steps, jobFiles: { ...complete.steps.jobFiles, comparison: { ...exact(1), incomplete: true, status: "aborted", ok: false } } } }), false);
  assert.equal(api.isMigrationCompletionVerified({ ...complete, steps: { ...complete.steps, jobFiles: { ...complete.steps.jobFiles, targetInventory: target(1, 1, 65) } } }), false);
  assert.equal(api.isMigrationCompletionVerified({ ...complete, preflight: {} }), false);
});


test("migration journal validates ordered events and rejects gaps, duplicate IDs, and false verification", () => {
  const api = load();
  const event = (sequence, step, type, extra = {}) => ({
    sequence, eventId: "event-" + sequence, step, type,
    timestamp: "2026-12-09T08:00:0" + sequence + "Z", ...extra
  });
  const journal = {
    schemaVersion: 1, attemptId: "attempt-001",
    events: [
      event(1, "backups", "inspection-started"),
      event(2, "backups", "verification-finished", { verified: true }),
      event(3, "jobFiles", "inspection-started"),
      event(4, "jobFiles", "verification-finished", { verified: true })
    ]
  };
  const validResult = api.validateMigrationJournal(journal);
  assert.equal(validResult.ok, true);
  assert.equal(validResult.status, "journal-recorded-both-verified");
  assert.equal(validResult.eventCount, 4);
  assert.equal(validResult.lastSequence, 4);
  assert.equal(validResult.verifiedSteps.join(","), "backups,jobFiles");
  assert.equal(api.validateMigrationJournal({ ...journal, events: [journal.events[0], journal.events[2]] }).status, "invalid-journal");
  assert.equal(api.validateMigrationJournal({ ...journal, events: [journal.events[0], { ...journal.events[1], eventId: journal.events[0].eventId }] }).status, "invalid-journal");
  assert.equal(api.validateMigrationJournal({ ...journal, events: [{ ...journal.events[0], type: "verification-finished", verified: false }] }).status, "invalid-journal");
  assert.equal(api.validateMigrationJournal({ ...journal, events: [{ ...journal.events[0], step: "unknown-db" }] }).status, "invalid-journal");
  assert.equal(api.validateMigrationJournal({ schemaVersion: 2, attemptId: "x", events: [] }).status, "invalid-journal");
});


test("migration journal alone never proves completion without fresh exact verification", () => {
  const api = load();
  const event = (sequence, step) => ({
    sequence, eventId: "verify-" + sequence, step,
    type: "verification-finished", verified: true,
    timestamp: "2026-12-09T09:00:0" + sequence + "Z"
  });
  const journal = { schemaVersion: 1, attemptId: "attempt-92", events: [event(1, "backups"), event(2, "jobFiles")] };
  const exact = count => ({ ok: true, incomplete: false, status: "complete", sourceCount: count, targetCount: count, missingIds: [], mismatchedIds: [], extraIds: [] });
  const target = count => ({ exists: true, inspected: true, recordCount: count, uniqueIdCount: count, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0 });
  const verification = {
    comparisons: { backups: exact(2), jobFiles: exact(3) },
    targetInventories: { backups: target(2), jobFiles: target(3) }
  };
  assert.equal(api.isMigrationJournalConsistentWithVerification(journal, verification), true);
  assert.equal(api.isMigrationJournalConsistentWithVerification(journal, {}), false);
  assert.equal(api.isMigrationJournalConsistentWithVerification(journal, {
    ...verification, comparisons: { ...verification.comparisons, jobFiles: { ...exact(3), incomplete: true, ok: false } }
  }), false);
  assert.equal(api.isMigrationJournalConsistentWithVerification(journal, {
    ...verification, targetInventories: { ...verification.targetInventories, jobFiles: target(2) }
  }), false);
  const partial = { ...journal, events: [event(1, "backups")] };
  assert.equal(api.isMigrationJournalConsistentWithVerification(partial, verification), false);
});


test("migration verification must be newer than journal events and match recorded revisions", () => {
  const api = load();
  const journal = {
    schemaVersion: 1, attemptId: "attempt-fresh",
    events: [
      { sequence: 1, eventId: "v1", attemptId: "attempt-fresh", verificationId: "fresh-001", step: "backups", type: "verification-finished", verified: true, timestamp: "2026-12-09T09:00:00Z", sourceRevision: "source-a", targetRevision: "target-a" },
      { sequence: 2, eventId: "v2", attemptId: "attempt-fresh", verificationId: "fresh-001", step: "jobFiles", type: "verification-finished", verified: true, timestamp: "2026-12-09T09:00:01Z", sourceRevision: "source-a", targetRevision: "target-a" }
    ]
  };
  const exact = count => ({ ok: true, incomplete: false, status: "complete", sourceCount: count, targetCount: count, missingIds: [], mismatchedIds: [], extraIds: [] });
  const target = count => ({ exists: true, inspected: true, recordCount: count, uniqueIdCount: count, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0 });
  const verification = {
    verificationId: "fresh-001", inspectedAt: "2026-12-09T09:00:02Z",
    sourceRevision: "source-a", targetRevision: "target-a",
    comparisons: { backups: exact(2), jobFiles: exact(3) },
    targetInventories: { backups: target(2), jobFiles: target(3) }
  };
  assert.equal(api.isMigrationVerificationFresh(journal, verification), true);
  assert.equal(api.isMigrationVerificationFresh(journal, { ...verification, inspectedAt: "2026-12-09T08:59:59Z" }), false);
  assert.equal(api.isMigrationVerificationFresh(journal, { ...verification, targetRevision: "target-old" }), false);
  assert.equal(api.isMigrationVerificationFresh(journal, { ...verification, sourceRevision: "source-old" }), false);
  assert.equal(api.isMigrationVerificationFresh(journal, { ...verification, verificationId: "" }), false);
});


test("verification snapshots are immutable and detect changed evidence", () => {
  const api = load();
  const journal = {
    schemaVersion: 1, attemptId: "attempt-snapshot",
    events: [
      { sequence: 1, eventId: "snap-v1", attemptId: "attempt-snapshot", verificationId: "snapshot-1", step: "backups", type: "verification-finished", verified: true, timestamp: "2026-12-09T10:00:00Z", sourceRevision: "src-1", targetRevision: "dst-1" },
      { sequence: 2, eventId: "snap-v2", attemptId: "attempt-snapshot", verificationId: "snapshot-1", step: "jobFiles", type: "verification-finished", verified: true, timestamp: "2026-12-09T10:00:01Z", sourceRevision: "src-1", targetRevision: "dst-1" }
    ]
  };
  const exact = count => ({ ok: true, incomplete: false, status: "complete", sourceCount: count, targetCount: count, missingIds: [], mismatchedIds: [], extraIds: [] });
  const target = count => ({ exists: true, inspected: true, recordCount: count, uniqueIdCount: count, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0 });
  const verification = {
    verificationId: "snapshot-1", inspectedAt: "2026-12-09T10:00:02Z",
    sourceRevision: "src-1", targetRevision: "dst-1",
    comparisons: { backups: exact(4), jobFiles: exact(5) },
    targetInventories: { backups: target(4), jobFiles: target(5) }
  };
  const snapshot = api.createMigrationVerificationSnapshot(journal, verification);
  assert.ok(snapshot);
  assert.equal(Object.isFrozen(snapshot), true);
  assert.equal(Object.isFrozen(snapshot.comparisons.backups), true);
  assert.equal(api.isMigrationVerificationSnapshotUnchanged(snapshot, journal, verification), true);
  const changed = {
    ...verification,
    targetInventories: { ...verification.targetInventories, jobFiles: target(6) },
    comparisons: { ...verification.comparisons, jobFiles: exact(6) }
  };
  assert.equal(api.isMigrationVerificationSnapshotUnchanged(snapshot, journal, changed), false);
  assert.equal(api.isMigrationVerificationSnapshotUnchanged(snapshot, { ...journal, attemptId: "other" }, verification), false);
  assert.equal(api.createMigrationVerificationSnapshot(journal, { ...verification, targetRevision: "stale" }), null);
});


test("verification evidence must belong to the same migration attempt and verification ID", () => {
  const api = load();
  const verificationId = "bound-verification";
  const journal = {
    schemaVersion: 1, attemptId: "attempt-bound",
    events: [
      { sequence: 1, eventId: "bound-1", attemptId: "attempt-bound", verificationId, step: "backups", type: "verification-finished", verified: true, timestamp: "2026-12-09T11:00:00Z", sourceRevision: "src-bound", targetRevision: "dst-bound" },
      { sequence: 2, eventId: "bound-2", attemptId: "attempt-bound", verificationId, step: "jobFiles", type: "verification-finished", verified: true, timestamp: "2026-12-09T11:00:01Z", sourceRevision: "src-bound", targetRevision: "dst-bound" }
    ]
  };
  const exact = count => ({ ok: true, incomplete: false, status: "complete", sourceCount: count, targetCount: count, missingIds: [], mismatchedIds: [], extraIds: [] });
  const target = count => ({ exists: true, inspected: true, recordCount: count, uniqueIdCount: count, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0 });
  const verification = {
    verificationId, inspectedAt: "2026-12-09T11:00:02Z",
    sourceRevision: "src-bound", targetRevision: "dst-bound",
    comparisons: { backups: exact(1), jobFiles: exact(1) },
    targetInventories: { backups: target(1), jobFiles: target(1) }
  };
  assert.ok(api.createMigrationVerificationSnapshot(journal, verification));
  const wrongAttempt = { ...journal, attemptId: "another-attempt" };
  assert.equal(api.createMigrationVerificationSnapshot(wrongAttempt, verification), null);
  const mixedVerification = { ...journal, events: journal.events.map((event, index) => index ? { ...event, verificationId: "old-verification" } : event) };
  assert.equal(api.createMigrationVerificationSnapshot(mixedVerification, verification), null);
  const missingAttempt = { ...journal, events: journal.events.map(event => ({ ...event, attemptId: undefined })) };
  assert.equal(api.createMigrationVerificationSnapshot(missingAttempt, verification), null);
});


test("migration journal transition validator requires inspection, copy, and verification order", () => {
  const api = load();
  const events = [];
  let sequence = 0;
  const add = (step, type, extra = {}) => events.push({
    sequence: ++sequence, eventId: "transition-" + sequence,
    attemptId: "transition-attempt", verificationId: "transition-verification",
    step, type, timestamp: "2026-12-09T12:00:" + String(sequence).padStart(2, "0") + "Z",
    ...(type === "verification-finished" ? { verified: true, sourceRevision: "src", targetRevision: "dst" } : {}),
    ...extra
  });
  for (const step of ["backups", "jobFiles"]) {
    add(step, "inspection-started");
    add(step, "inspection-finished");
    add(step, "copy-started");
    add(step, "copy-finished");
    add(step, "verification-finished");
  }
  const journal = { schemaVersion: 1, attemptId: "transition-attempt", events };
  const valid = api.validateMigrationJournalTransitions(journal);
  assert.equal(valid.ok, true);
  assert.equal(valid.status, "transitions-complete");
  assert.equal(valid.verifiedSteps.length, 2);
  const skippedEvents = journal.events.filter(event => !(event.step === "backups" && ["copy-started", "copy-finished"].includes(event.type))).map(event => ({ ...event }));
  skippedEvents.forEach((event, index) => {
    event.sequence = index + 1;
    event.timestamp = "2026-12-09T12:00:" + String(index + 1).padStart(2, "0") + "Z";
  });
  const skippedCopy = { ...journal, events: skippedEvents };
  assert.equal(api.validateMigrationJournalTransitions(skippedCopy).status, "invalid-transition");
  const reordered = { ...journal, events: journal.events.map(event => ({ ...event })) };
  [reordered.events[0], reordered.events[1]] = [reordered.events[1], reordered.events[0]];
  reordered.events.forEach((event, index) => { event.sequence = index + 1; event.timestamp = "2026-12-09T12:00:" + String(index + 1).padStart(2, "0") + "Z"; });
  assert.equal(api.validateMigrationJournalTransitions(reordered).status, "invalid-transition");
  const failedEvents = journal.events
    .filter(event => !(event.step === "jobFiles" && event.type === "verification-finished"))
    .map(event => ({ ...event }));
  failedEvents.push({
    sequence: failedEvents.length + 1,
    eventId: "transition-failed",
    attemptId: "transition-attempt",
    verificationId: "transition-verification",
    step: "jobFiles",
    type: "failed",
    timestamp: "2026-12-09T12:01:00Z"
  });
  const failed = { ...journal, events: failedEvents };
  assert.equal(api.validateMigrationJournalTransitions(failed).status, "recovery-required");
  const continuedAfterFailure = {
    ...failed,
    events: [...failed.events, {
      sequence: 11, eventId: "transition-after-failure",
      attemptId: "transition-attempt", verificationId: "transition-verification",
      step: "jobFiles", type: "inspection-started", timestamp: "2026-12-09T12:01:00Z"
    }]
  };
  assert.equal(api.validateMigrationJournalTransitions(continuedAfterFailure).status, "invalid-transition");
});


test("migration journal transitions reject mixed attempts and verification sessions", () => {
  const api = load();
  const events = [];
  let sequence = 0;
  for (const step of ["backups", "jobFiles"]) {
    for (const type of ["inspection-started", "inspection-finished", "copy-started", "copy-finished", "verification-finished"]) {
      sequence++;
      events.push({
        sequence, eventId: "scope-" + sequence,
        attemptId: "scope-attempt", verificationId: "scope-verification",
        step, type, timestamp: "2026-12-09T13:00:" + String(sequence).padStart(2, "0") + "Z",
        ...(type === "verification-finished" ? { verified: true, sourceRevision: "src", targetRevision: "dst" } : {})
      });
    }
  }
  const journal = { schemaVersion: 1, attemptId: "scope-attempt", events };
  assert.equal(api.validateMigrationJournalTransitions(journal).status, "transitions-complete");
  const mixedAttempt = { ...journal, events: journal.events.map((event, index) => index === 4 ? { ...event, attemptId: "foreign-attempt" } : event) };
  assert.equal(api.validateMigrationJournalTransitions(mixedAttempt).status, "invalid-transition");
  const mixedVerification = { ...journal, events: journal.events.map((event, index) => index === 5 ? { ...event, verificationId: "old-session" } : event) };
  assert.equal(api.validateMigrationJournalTransitions(mixedVerification).status, "invalid-transition");
});


test("recovery attempt policy requires a new attempt, revalidated preflight, and both target inspections", () => {
  const api = load();
  const exact = count => ({
    ok: true, incomplete: false, status: "complete",
    sourceCount: count, targetCount: count,
    missingIds: [], mismatchedIds: [], extraIds: []
  });
  const makePreflight = () => ({
    inventory: {
      supported: true, readOnly: true, ready: true,
      databases: [
        { sourceName: "myshift_auto_backups_v1", targetName: "myshift_sajat_auto_backups_v1", storeName: "snapshots", sourceExists: true, targetExists: false, status: "inspected-ready", sourceVersion: 1, recordCount: 2, uniqueIdCount: 2, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0 },
        { sourceName: "myshift_job_file_v1", targetName: "myshift_sajat_job_file_v1", storeName: "files", sourceExists: true, targetExists: false, status: "inspected-ready", sourceVersion: 1, recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 1, blobBytes: 64 }
      ]
    },
    comparisons: { backups: exact(2), jobFiles: exact(1) }
  });
  const previousPreflight = makePreflight();
  const currentPreflight = makePreflight();
  const previousJournal = {
    schemaVersion: 1, attemptId: "old-attempt",
    events: [
      { sequence: 1, eventId: "old-start", attemptId: "old-attempt", verificationId: "old-verification", step: "backups", type: "inspection-started", timestamp: "2026-12-09T14:00:00Z" },
      { sequence: 2, eventId: "old-fail", attemptId: "old-attempt", verificationId: "old-verification", step: "backups", type: "failed", timestamp: "2026-12-09T14:00:01Z" }
    ]
  };
  const currentJournal = { schemaVersion: 1, attemptId: "new-attempt", events: [] };
  const missingTargets = {
    backups: { exists: false },
    jobFiles: { exists: false }
  };
  const exactTargets = {
    backups: { exists: true, inspected: true, recordCount: 2, uniqueIdCount: 2, missingIdCount: 0, duplicateIds: [], blobCount: 0, blobBytes: 0 },
    jobFiles: { exists: true, inspected: true, recordCount: 1, uniqueIdCount: 1, missingIdCount: 0, duplicateIds: [], blobCount: 1, blobBytes: 64 }
  };
  const input = { previousJournal, currentJournal, previousPreflight, currentPreflight, currentTargets: missingTargets };
  assert.equal(api.classifyMigrationRecoveryAttempt(input), "safe-to-restart-from-empty");
  assert.equal(api.classifyMigrationRecoveryAttempt({ ...input, currentTargets: exactTargets }), "already-migrated-verified");
  assert.equal(api.classifyMigrationRecoveryAttempt({ ...input, currentJournal: { ...currentJournal, attemptId: "old-attempt" } }), "attempt-reuse-blocked");
  assert.equal(api.classifyMigrationRecoveryAttempt({ ...input, currentJournal: { ...currentJournal, events: [{ sequence: 1, eventId: "new-start", attemptId: "new-attempt", verificationId: "new-verification", step: "backups", type: "inspection-started", timestamp: "2026-12-09T14:01:00Z" }] } }), "current-attempt-already-started");
  assert.equal(api.classifyMigrationRecoveryAttempt({ ...input, currentPreflight: previousPreflight }), "fresh-preflight-required");
  assert.equal(api.classifyMigrationRecoveryAttempt({ ...input, currentTargets: { ...missingTargets, jobFiles: { exists: true, inspected: true, recordCount: 2, uniqueIdCount: 2, missingIdCount: 0, duplicateIds: [], blobCount: 1, blobBytes: 64 } } }), "manual-recovery-review-required");
  const completedPrevious = {
    schemaVersion: 1, attemptId: "completed-attempt",
    events: [
      { sequence: 1, eventId: "c1", attemptId: "completed-attempt", verificationId: "v", step: "backups", type: "inspection-started", timestamp: "2026-12-09T15:00:00Z" },
      { sequence: 2, eventId: "c2", attemptId: "completed-attempt", verificationId: "v", step: "backups", type: "inspection-finished", timestamp: "2026-12-09T15:00:01Z" },
      { sequence: 3, eventId: "c3", attemptId: "completed-attempt", verificationId: "v", step: "backups", type: "copy-started", timestamp: "2026-12-09T15:00:02Z" },
      { sequence: 4, eventId: "c4", attemptId: "completed-attempt", verificationId: "v", step: "backups", type: "copy-finished", timestamp: "2026-12-09T15:00:03Z" },
      { sequence: 5, eventId: "c5", attemptId: "completed-attempt", verificationId: "v", step: "backups", type: "verification-finished", verified: true, sourceRevision: "s", targetRevision: "t", timestamp: "2026-12-09T15:00:04Z" },
      { sequence: 6, eventId: "c6", attemptId: "completed-attempt", verificationId: "v", step: "jobFiles", type: "inspection-started", timestamp: "2026-12-09T15:00:05Z" },
      { sequence: 7, eventId: "c7", attemptId: "completed-attempt", verificationId: "v", step: "jobFiles", type: "inspection-finished", timestamp: "2026-12-09T15:00:06Z" },
      { sequence: 8, eventId: "c8", attemptId: "completed-attempt", verificationId: "v", step: "jobFiles", type: "copy-started", timestamp: "2026-12-09T15:00:07Z" },
      { sequence: 9, eventId: "c9", attemptId: "completed-attempt", verificationId: "v", step: "jobFiles", type: "copy-finished", timestamp: "2026-12-09T15:00:08Z" },
      { sequence: 10, eventId: "c10", attemptId: "completed-attempt", verificationId: "v", step: "jobFiles", type: "verification-finished", verified: true, sourceRevision: "s", targetRevision: "t", timestamp: "2026-12-09T15:00:09Z" }
    ]
  };
  assert.equal(api.classifyMigrationRecoveryAttempt({ ...input, previousJournal: completedPrevious }), "previous-attempt-already-complete");
});

test("JOB FILE comparison and inventory preserve Blob-to-ArrayBuffer compatibility", async () => {
  const api = load();
  const blob = new Blob(["webkit-safe-bytes"], { type: "application/pdf" });
  const bytes = await blob.arrayBuffer();
  const source = [{ id: "file-1", name: "job.pdf", type: "application/pdf", blob }];
  const target = [{ id: "file-1", name: "job.pdf", type: "application/pdf", blob: bytes, blobStorageFormat: "arraybuffer-v1" }];
  const comparison = await api.compareRecords(source, target);
  assert.deepEqual(comparison.missingIds, []);
  assert.deepEqual(comparison.mismatchedIds, []);
  const inventory = api.inspectRecordSet(target);
  assert.equal(inventory.blobCount, 1);
  assert.equal(inventory.blobBytes, blob.size);
});

test("owner archive envelope preserves backup records and JOB FILE Blob payloads",()=>{const api=load();const backups=[{id:"b1",createdAt:"2026-12-09",payload:{value:1}}];const fileBlob=new Blob(["job-file-content"],{type:"application/pdf"});const jobFiles=[{id:"f1",name:"invoice.pdf",folder:"Invoices",blob:fileBlob}];const result=api.createOwnerArchiveEnvelope({ownerUserId:"user-1",archiveId:"archive-1",createdAt:"2026-12-09T10:00:00.000Z",backups:{databaseName:"myshift_auto_backups_v1",storeName:"snapshots",records:backups},jobFiles:{databaseName:"myshift_job_file_v1",storeName:"files",records:jobFiles}});assert.equal(result.ok,true);assert.equal(result.readOnly,true);assert.equal(result.envelope.records.jobFiles[0].blob,fileBlob);assert.equal(result.envelope.sources.jobFiles.blobCount,1);assert.equal(result.envelope.sources.jobFiles.blobBytes,fileBlob.size);assert.notEqual(result.envelope.records.jobFiles,jobFiles);});
test("owner archive envelope rejects missing identity, wrong stores and duplicate record IDs",()=>{const api=load();const base={ownerUserId:"user-1",archiveId:"archive-1",createdAt:"2026-12-09T10:00:00.000Z",backups:{databaseName:"myshift_auto_backups_v1",storeName:"snapshots",records:[]},jobFiles:{databaseName:"myshift_job_file_v1",storeName:"files",records:[]}};assert.equal(api.createOwnerArchiveEnvelope({...base,ownerUserId:" "}).code,"invalid-archive-identity");assert.equal(api.createOwnerArchiveEnvelope({...base,jobFiles:{...base.jobFiles,storeName:"wrong"}}).code,"invalid-archive-sources");assert.equal(api.createOwnerArchiveEnvelope({...base,jobFiles:{...base.jobFiles,records:[{id:"x"},{id:"x"}]}}).code,"archive-record-identifiers-invalid");});
test("owner archive verification checks exact records, metadata, Blob bytes and account binding",async()=>{const api=load();const backups=[{id:"b1",payload:{value:"backup"}}];const jobFiles=[{id:"f1",blob:new Blob(["abc"],{type:"application/pdf"}),name:"a.pdf"}];const built=api.createOwnerArchiveEnvelope({ownerUserId:"user-1",archiveId:"archive-1",createdAt:"2026-12-09T10:00:00.000Z",backups:{databaseName:"myshift_auto_backups_v1",storeName:"snapshots",records:backups},jobFiles:{databaseName:"myshift_job_file_v1",storeName:"files",records:jobFiles}});const expected={ownerUserId:"user-1",archiveId:"archive-1",sources:{backups,jobFiles}};assert.equal((await api.verifyOwnerArchiveEnvelope(built.envelope,expected)).ok,true);assert.equal((await api.verifyOwnerArchiveEnvelope(built.envelope,{...expected,ownerUserId:"user-2"})).code,"archive-identity-or-shape-mismatch");const tampered={...built.envelope,sources:{...built.envelope.sources,jobFiles:{...built.envelope.sources.jobFiles,blobBytes:999}}};assert.equal((await api.verifyOwnerArchiveEnvelope(tampered,expected)).ok,false);});

test("archive journal enforces safe transitions and persists owner-bound recovery state",async()=>{const api=load();const indexedDB=createFakeArchiveIndexedDB();assert.equal(api.isArchiveJournalTransitionAllowed(null,"prepared"),true);assert.equal(api.isArchiveJournalTransitionAllowed(null,"verified"),false);assert.equal(api.isArchiveJournalTransitionAllowed("verified","writing"),false);assert.equal((await api.transitionOwnerArchiveJournal(indexedDB,"owner-a","archive-a","prepared",{sourceVerified:true})).ok,true);assert.equal((await api.transitionOwnerArchiveJournal(indexedDB,"owner-a","archive-a","verified",{})).code,"invalid-journal-transition");assert.equal((await api.transitionOwnerArchiveJournal(indexedDB,"owner-a","archive-a","writing",{})).ok,true);assert.equal((await api.transitionOwnerArchiveJournal(indexedDB,"owner-a","archive-a","stored",{})).ok,true);assert.equal((await api.transitionOwnerArchiveJournal(indexedDB,"owner-a","archive-a","verified",{readbackVerified:true})).ok,true);const read=await api.readOwnerArchiveJournal(indexedDB,"owner-a","archive-a");assert.equal(read.ok,true);assert.equal(read.record.status,"verified");assert.equal((await api.readOwnerArchiveJournal(indexedDB,"owner-b","archive-a")).code,"journal-not-found");});
test("owner archive storage writes atomically and reads back only for the matching owner",async()=>{const api=load();const indexedDB=createFakeArchiveIndexedDB();const backups=[{id:"b1",payload:{value:1}}];const jobFiles=[{id:"f1",name:"job.pdf",folder:"Invoices",blob:new Blob(["binary"],{type:"application/pdf"})}];const built=api.createOwnerArchiveEnvelope({ownerUserId:"owner-a",archiveId:"archive-a",createdAt:"2026-12-09T10:00:00.000Z",backups:{databaseName:"myshift_auto_backups_v1",storeName:"snapshots",records:backups},jobFiles:{databaseName:"myshift_job_file_v1",storeName:"files",records:jobFiles}});const expected={ownerUserId:"owner-a",archiveId:"archive-a",sources:{backups,jobFiles}};const stored=await api.storeOwnerArchiveEnvelope(indexedDB,built.envelope,expected);assert.equal(stored.ok,true);assert.equal(stored.code,"archive-stored-and-verified");assert.equal(stored.persisted,true);const read=await api.readOwnerArchiveEnvelope(indexedDB,"owner-a","archive-a");assert.equal(read.ok,true);assert.equal(read.envelope.records.jobFiles[0].blob instanceof ArrayBuffer,true);assert.equal(read.envelope.records.jobFiles[0].blob.byteLength,6);assert.equal(read.envelope.records.jobFiles[0].blobStorageFormat,"arraybuffer-v1");assert.equal((await api.readOwnerArchiveEnvelope(indexedDB,"owner-b","archive-a")).code,"archive-not-found");});
test("owner archive storage refuses an unverified envelope without opening IndexedDB",async()=>{const api=load();let opened=false;const indexedDB={open(){opened=true;throw new Error("must not open");}};const result=await api.storeOwnerArchiveEnvelope(indexedDB,{schemaVersion:1,ownerUserId:"owner-a",archiveId:"archive-a",records:{backups:[],jobFiles:[]}},{});assert.equal(result.ok,false);assert.equal(result.code,"source-envelope-not-verified");assert.equal(opened,false);});

test("owner archive recovery reuses and verifies an already persisted archive without duplicate writes",async()=>{const api=load();const indexedDB=createFakeArchiveIndexedDB();const backups=[{id:"b1",payload:{value:1}}];const jobFiles=[{id:"f1",name:"job.pdf",folder:"Invoices",blob:new Blob(["binary"],{type:"application/pdf"})}];const built=api.createOwnerArchiveEnvelope({ownerUserId:"owner-a",archiveId:"archive-a",createdAt:"2026-12-09T10:00:00.000Z",backups:{databaseName:"myshift_auto_backups_v1",storeName:"snapshots",records:backups},jobFiles:{databaseName:"myshift_job_file_v1",storeName:"files",records:jobFiles}});const key="7:owner-aarchive-a";await api.readOwnerArchiveJournal(indexedDB,"owner-a","archive-a");indexedDB.seed("myshift_sajat_owner_archives_v1","archives",{...built.envelope,archiveKey:key,storedAt:"2026-12-09T10:01:00.000Z"});indexedDB.seed("myshift_sajat_owner_archives_v1","journal",{archiveKey:key,ownerUserId:"owner-a",archiveId:"archive-a",status:"recovery-required",updatedAt:"2026-12-09T10:02:00.000Z",details:{interruptedAfterPersist:true}});const expected={ownerUserId:"owner-a",archiveId:"archive-a",sources:{backups,jobFiles}};const recovered=await api.storeOwnerArchiveEnvelope(indexedDB,built.envelope,expected);assert.equal(recovered.ok,true);assert.equal(recovered.code,"archive-stored-and-verified");assert.equal((await api.readOwnerArchiveJournal(indexedDB,"owner-a","archive-a")).record.status,"verified");});
test("owner archive recovery refuses to overwrite an existing archive with mismatched content",async()=>{const api=load();const indexedDB=createFakeArchiveIndexedDB();const backups=[{id:"b1",payload:{value:1}}];const jobFiles=[{id:"f1",name:"job.pdf",folder:"Invoices",blob:new Blob(["binary"],{type:"application/pdf"})}];const built=api.createOwnerArchiveEnvelope({ownerUserId:"owner-a",archiveId:"archive-a",createdAt:"2026-12-09T10:00:00.000Z",backups:{databaseName:"myshift_auto_backups_v1",storeName:"snapshots",records:backups},jobFiles:{databaseName:"myshift_job_file_v1",storeName:"files",records:jobFiles}});const key="7:owner-aarchive-a";await api.readOwnerArchiveJournal(indexedDB,"owner-a","archive-a");indexedDB.seed("myshift_sajat_owner_archives_v1","archives",{...built.envelope,archiveKey:key,storedAt:"2026-12-09T10:01:00.000Z",records:{...built.envelope.records,jobFiles:[{...jobFiles[0],name:"tampered.pdf"}]}});indexedDB.seed("myshift_sajat_owner_archives_v1","journal",{archiveKey:key,ownerUserId:"owner-a",archiveId:"archive-a",status:"recovery-required",updatedAt:"2026-12-09T10:02:00.000Z",details:{interruptedAfterPersist:true}});const expected={ownerUserId:"owner-a",archiveId:"archive-a",sources:{backups,jobFiles}};const result=await api.storeOwnerArchiveEnvelope(indexedDB,built.envelope,expected);assert.equal(result.ok,false);assert.equal(result.code,"existing-archive-content-mismatch");assert.equal((await api.readOwnerArchiveJournal(indexedDB,"owner-a","archive-a")).record.status,"recovery-required");const stored=await api.readOwnerArchiveEnvelope(indexedDB,"owner-a","archive-a");assert.equal(stored.envelope.records.jobFiles[0].name,"tampered.pdf");});


function createTwoSourceArchiveFactory() {
  const datasets = {
    myshift_auto_backups_v1: { store: "snapshots", records: [{ id: "backup-1", payload: { version: 1 } }] },
    myshift_job_file_v1: { store: "files", records: [{ id: "job-file-1", blob: new Blob(["work-file"], { type: "application/pdf" }) }] }
  };
  const calls = { modes: [], opened: [], closed: 0 };
  return {
    calls,
    datasets,
    async databases() {
      return Object.keys(datasets).map(name => ({ name, version: 1 }));
    },
    open(name) {
      calls.opened.push(name);
      const dataset = datasets[name];
      const request = {};
      queueMicrotask(() => {
        request.result = {
          version: 1,
          objectStoreNames: [dataset.store],
          close() { calls.closed += 1; },
          transaction(storeName, mode) {
            calls.modes.push(mode);
            const tx = {};
            tx.objectStore = () => ({
              keyPath: dataset.schemaKeyPath || "id",
              autoIncrement: false,
              indexNames: [],
              getAll() {
                const read = {};
                queueMicrotask(() => {
                  read.result = dataset.records;
                  read.onsuccess && read.onsuccess();
                  queueMicrotask(() => tx.oncomplete && tx.oncomplete());
                });
                return read;
              }
            });
            return tx;
          }
        };
        request.onsuccess && request.onsuccess();
      });
      return request;
    }
  };
}

test("copy plan independently reads back the persisted owner archive before capturing source schemas", async () => {
  const factory = createTwoSourceArchiveFactory();
  const archiveDB = createFakeArchiveIndexedDB();
  const protection = {
    state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
    sessionUserId: "owner-plan", ownerUserId: "owner-plan", generation: "generation-plan"
  };
  const api = load();
  const archived = await api.archiveOwnerSources(factory, archiveDB, {
    ownerUserId: "owner-plan",
    archiveId: "archive-plan",
    getProtectionSnapshot: async () => protection
  });
  assert.equal(archived.ok, true);
  const plan = await api.buildIndexedDBCopyPlan(factory, {
    ownerUserId: "owner-plan",
    archiveId: "archive-plan",
    archiveIndexedDBApi: archiveDB,
    getProtectionSnapshot: async () => protection
  });
  assert.equal(plan.ok, true);
  assert.equal(plan.code, "indexeddb-copy-plan-ready");
  assert.equal(plan.readOnly, true);
  assert.equal(plan.executesMigration, false);
  assert.equal(plan.createsTargets, false);
  assert.equal(plan.databases[0].storeSchema.keyPath, "id");
  assert.equal(plan.databases[1].storeSchema.keyPath, "id");
  assert.ok(factory.calls.modes.length >= 6);
  assert.ok(factory.calls.modes.every(mode => mode === "readonly"));
  assert.ok(factory.calls.opened.every(name => !name.startsWith("myshift_sajat_")));
});

test("copy plan rejects absent or tampered persisted archive, existing targets and changed cloud sessions", async () => {
  const factory = createTwoSourceArchiveFactory();
  const archiveDB = createFakeArchiveIndexedDB();
  const protection = {
    state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
    sessionUserId: "owner-plan", ownerUserId: "owner-plan", generation: "generation-plan"
  };
  const api = load();
  const archived = await api.archiveOwnerSources(factory, archiveDB, {
    ownerUserId: "owner-plan",
    archiveId: "archive-plan",
    getProtectionSnapshot: async () => protection
  });
  assert.equal(archived.ok, true);
  const base = {
    ownerUserId: "owner-plan",
    archiveId: "archive-plan",
    archiveIndexedDBApi: archiveDB,
    getProtectionSnapshot: async () => protection
  };
  const noArchive = await api.buildIndexedDBCopyPlan(factory, {
    ...base, archiveId: "missing-archive"
  });
  assert.equal(noArchive.code, "persisted-owner-archive-verification-failed");

  archiveDB.seed("myshift_sajat_owner_archives_v1", "archives", {
    ...((await api.readOwnerArchiveEnvelope(archiveDB, "owner-plan", "archive-plan")).envelope),
    archiveKey: "10:owner-planarchive-plan",
    records: { backups: [{ id: "tampered" }], jobFiles: [] }
  });
  const tampered = await api.buildIndexedDBCopyPlan(factory, base);
  assert.equal(tampered.code, "persisted-owner-archive-verification-failed");

  const cleanFactory = createTwoSourceArchiveFactory();
  const cleanArchiveDB = createFakeArchiveIndexedDB();
  const cleanArchived = await api.archiveOwnerSources(cleanFactory, cleanArchiveDB, {
    ownerUserId: "owner-plan",
    archiveId: "archive-clean",
    getProtectionSnapshot: async () => protection
  });
  assert.equal(cleanArchived.ok, true);
  const cleanBase = { ...base, archiveId: "archive-clean", archiveIndexedDBApi: cleanArchiveDB };
  cleanFactory.datasets[ownerTargetName("backups", "owner-plan")] = { store: "snapshots", records: [] };
  const targetExists = await api.buildIndexedDBCopyPlan(cleanFactory, cleanBase);
  assert.equal(targetExists.code, "persisted-owner-archive-verification-failed");

  const changedFactory = createTwoSourceArchiveFactory();
  let calls = 0;
  const switched = await api.buildIndexedDBCopyPlan(changedFactory, {
    ...cleanBase,
    getProtectionSnapshot: async () => {
      calls += 1;
      return calls <= 3 ? protection : { ...protection, generation: "changed-generation" };
    }
  });
  assert.equal(switched.code, "cloud-session-changed-during-copy-plan");
});

test("existing target inspection never opens or creates missing target databases", async () => {
  const factory = createTwoSourceArchiveFactory();
  const result = await load().inspectExistingMigrationTargets(factory);
  assert.equal(result.ready, true);
  assert.equal(result.readOnly, true);
  assert.equal(result.createsDatabases, false);
  assert.equal(result.overwritesTargets, false);
  assert.deepEqual(Array.from(result.databases, row => row.status), ["target-missing", "target-missing"]);
  assert.equal(result.recoveryStatus, "safe-to-restart-from-empty");
  assert.ok(factory.calls.opened.every(name => !name.startsWith("myshift_sajat_")));
});

test("existing migration targets are accepted only when every record and Blob matches the source", async () => {
  const factory = createTwoSourceArchiveFactory();
  factory.datasets.myshift_sajat_auto_backups_v1 = {
    store: "snapshots",
    records: [{ id: "backup-1", payload: { version: 1 } }]
  };
  factory.datasets.myshift_sajat_job_file_v1 = {
    store: "files",
    records: [{ id: "job-file-1", blob: new Blob(["work-file"], { type: "application/pdf" }) }]
  };
  const exact = await load().inspectExistingMigrationTargets(factory);
  assert.equal(exact.ready, true);
  assert.deepEqual(Array.from(exact.databases, row => row.status), ["target-exact-match", "target-exact-match"]);
  assert.equal(exact.recoveryStatus, "already-migrated-verified");
  assert.equal(exact.databases[1].blobCount, 1);
  assert.equal(exact.databases[1].blobBytes, 9);

  factory.datasets.myshift_sajat_job_file_v1.records[0].blob = new Blob(["changed-file"], { type: "application/pdf" });
  const changed = await load().inspectExistingMigrationTargets(factory);
  assert.equal(changed.ready, false);
  assert.equal(changed.databases[0].status, "target-exact-match");
  assert.equal(changed.databases[1].status, "target-conflict-review-required");
  assert.equal(changed.recoveryStatus, "manual-review-required");
  assert.equal(changed.overwritesTargets, false);
});

test("existing target inspection fails closed for missing stores and invalid target records", async () => {
  const factory = createTwoSourceArchiveFactory();
  factory.datasets.myshift_sajat_auto_backups_v1 = { store: "wrong-store", records: [] };
  const result = await load().inspectExistingMigrationTargets(factory);
  assert.equal(result.ready, false);
  assert.equal(result.databases[0].status, "target-inspection-error");
  assert.equal(result.databases[1].status, "target-missing");
  assert.equal(result.recoveryStatus, "manual-review-required");
});

test("source archive preparation reads both legacy databases under a stable quiesced cloud session", async () => {
  const factory = createTwoSourceArchiveFactory();
  const snapshots = [
    { state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true, sessionUserId: "owner-1", ownerUserId: "owner-1", generation: "session-generation-1" }
  ];
  const result = await load().createOwnerArchiveEnvelopeFromSources(factory, {
    ownerUserId: "owner-1",
    archiveId: "archive-1",
    getProtectionSnapshot: async () => snapshots[0]
  });
  assert.equal(result.ok, true);
  assert.equal(result.code, "source-archive-created-and-verified");
  assert.equal(result.envelope.records.backups.length, 1);
  assert.equal(result.envelope.records.jobFiles.length, 1);
  assert.equal(result.envelope.sources.jobFiles.blobCount, 1);
  assert.equal(result.envelope.sources.jobFiles.blobBytes, 9);
  assert.deepEqual(Array.from(factory.calls.modes), ["readonly", "readonly", "readonly", "readonly", "readonly", "readonly"]);
  assert.equal(factory.calls.opened.length, 6);
  assert.equal(result.persistsArchive, false);
  assert.equal(result.executesMigration, false);
});

test("source archive preparation aborts when cloud session changes between source reads", async () => {
  const factory = createTwoSourceArchiveFactory();
  let calls = 0;
  const result = await load().createOwnerArchiveEnvelopeFromSources(factory, {
    ownerUserId: "owner-1",
    archiveId: "archive-2",
    getProtectionSnapshot: async () => {
      calls += 1;
      return {
        state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
        sessionUserId: calls >= 3 ? "owner-2" : "owner-1",
        ownerUserId: calls >= 3 ? "owner-2" : "owner-1",
        generation: calls >= 3 ? "generation-2" : "generation-1"
      };
    }
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "cloud-session-changed-during-source-read");
  assert.equal(result.readOnly, true);
});

test("source archive preparation fails closed when cloud sync is not quiesced", async () => {
  const factory = createTwoSourceArchiveFactory();
  const result = await load().createOwnerArchiveEnvelopeFromSources(factory, {
    ownerUserId: "owner-1",
    archiveId: "archive-3",
    getProtectionSnapshot: async () => ({
      status: "syncing", pendingWrites: 1, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
      sessionUserId: "owner-1", ownerUserId: "owner-1", generation: "generation-1"
    })
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "cloud-session-not-quiesced");
  assert.deepEqual(factory.calls.opened, []);
});


test("owner archive orchestration persists and verifies the live source snapshot for its cloud owner", async () => {
  const factory = createTwoSourceArchiveFactory();
  const archiveDB = createFakeArchiveIndexedDB();
  const protection = {
    state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
    sessionUserId: "owner-live", ownerUserId: "owner-live", generation: "stable-generation"
  };
  const result = await load().archiveOwnerSources(factory, archiveDB, {
    ownerUserId: "owner-live",
    archiveId: "live-archive-1",
    getProtectionSnapshot: async () => protection
  });
  assert.equal(result.ok, true);
  assert.equal(result.code, "owner-archive-persisted-and-verified");
  assert.equal(result.persisted, true);
  assert.equal(result.ownerUserId, "owner-live");
  assert.equal(result.journalStatus, "verified");
  const api = load();
  const stored = await api.readOwnerArchiveEnvelope(archiveDB, "owner-live", "live-archive-1");
  assert.equal(stored.ok, true);
  assert.equal(stored.envelope.records.backups[0].id, "backup-1");
  assert.equal(stored.envelope.records.jobFiles[0].id, "job-file-1");
  assert.equal((await api.readOwnerArchiveJournal(archiveDB, "owner-live", "live-archive-1")).record.status, "verified");
});

test("owner archive orchestration refuses persistence if the cloud owner changes after source verification", async () => {
  const factory = createTwoSourceArchiveFactory();
  const archiveDB = createFakeArchiveIndexedDB();
  let snapshots = 0;
  const result = await load().archiveOwnerSources(factory, archiveDB, {
    ownerUserId: "owner-live",
    archiveId: "live-archive-2",
    getProtectionSnapshot: async () => {
      snapshots += 1;
      const owner = snapshots >= 6 ? "owner-switched" : "owner-live";
      return {
        state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
        sessionUserId: owner, ownerUserId: owner,
        generation: owner === "owner-live" ? "stable-generation" : "new-generation"
      };
    }
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "cloud-session-changed-before-archive-persist");
  assert.equal(result.persisted, false);
  assert.equal(snapshots, 6);
});


test("persisted owner archive verification checks live sources and verified journal state", async () => {
  const factory = createTwoSourceArchiveFactory();
  const archiveDB = createFakeArchiveIndexedDB();
  const protection = {
    state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
    sessionUserId: "owner-live", ownerUserId: "owner-live", generation: "stable-generation"
  };
  const api = load();
  const created = await api.archiveOwnerSources(factory, archiveDB, {
    ownerUserId: "owner-live", archiveId: "verify-archive-1",
    getProtectionSnapshot: async () => protection
  });
  assert.equal(created.ok, true);
  const verified = await api.verifyPersistedOwnerArchive(
    archiveDB, factory, "owner-live", "verify-archive-1",
    async () => protection
  );
  assert.equal(verified.ok, true);
  assert.equal(verified.code, "persisted-owner-archive-verified");
  assert.equal(verified.ownerArchive.journalStatus, "verified");
  assert.equal(verified.ownerArchive.backupsRecordCount, 1);
  assert.equal(verified.ownerArchive.jobFilesBlobCount, 1);
  assert.equal(verified.ownerArchive.jobFilesBlobBytes, 9);
});

test("persisted owner archive verification rejects source changes after archive creation", async () => {
  const factory = createTwoSourceArchiveFactory();
  const archiveDB = createFakeArchiveIndexedDB();
  const protection = {
    state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
    sessionUserId: "owner-live", ownerUserId: "owner-live", generation: "stable-generation"
  };
  const api = load();
  const created = await api.archiveOwnerSources(factory, archiveDB, {
    ownerUserId: "owner-live", archiveId: "verify-archive-2",
    getProtectionSnapshot: async () => protection
  });
  assert.equal(created.ok, true);
  factory.datasets.myshift_job_file_v1.records[0].blob = new Blob(["changed-file"], { type: "application/pdf" });
  const result = await api.verifyPersistedOwnerArchive(
    archiveDB, factory, "owner-live", "verify-archive-2",
    async () => protection
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "persisted-owner-archive-content-mismatch");
});

test("persisted owner archive verification refuses a journal that is not verified", async () => {
  const factory = createTwoSourceArchiveFactory();
  const archiveDB = createFakeArchiveIndexedDB();
  const protection = {
    state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
    sessionUserId: "owner-live", ownerUserId: "owner-live", generation: "stable-generation"
  };
  const api = load();
  const created = await api.archiveOwnerSources(factory, archiveDB, {
    ownerUserId: "owner-live", archiveId: "verify-archive-3",
    getProtectionSnapshot: async () => protection
  });
  assert.equal(created.ok, true);
  const key = "10:owner-liveverify-archive-3";
  archiveDB.seed("myshift_sajat_owner_archives_v1", "journal", {
    archiveKey: key, ownerUserId: "owner-live", archiveId: "verify-archive-3",
    status: "stored", updatedAt: "2026-12-09T10:20:00.000Z", details: {}
  });
  const result = await api.verifyPersistedOwnerArchive(
    archiveDB, factory, "owner-live", "verify-archive-3",
    async () => protection
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "owner-archive-journal-not-verified");
});


test("legacy source schema validator accepts only the observed id-keyed, non-indexed stores", () => {
  const api = load();
  const valid = { keyPath: "id", autoIncrement: false, indexes: [] };
  assert.equal(api.isSupportedLegacyStoreSchema("myshift_auto_backups_v1", "snapshots", valid), true);
  assert.equal(api.isSupportedLegacyStoreSchema("myshift_job_file_v1", "files", valid), true);
  assert.equal(api.isSupportedLegacyStoreSchema("myshift_job_file_v1", "snapshots", valid), false);
  assert.equal(api.isSupportedLegacyStoreSchema("unexpected_database", "files", valid), false);
  assert.equal(api.isSupportedLegacyStoreSchema("myshift_job_file_v1", "files", { ...valid, keyPath: "fileId" }), false);
  assert.equal(api.isSupportedLegacyStoreSchema("myshift_job_file_v1", "files", { ...valid, autoIncrement: true }), false);
  assert.equal(api.isSupportedLegacyStoreSchema("myshift_job_file_v1", "files", { ...valid, indexes: [{ name: "by-project", keyPath: "projectName", unique: false, multiEntry: false }] }), false);
  assert.equal(api.isSupportedLegacyStoreSchema("myshift_job_file_v1", "files", null), false);
});

test("copy plan blocks an unrecognized source store schema without writing or creating targets", async () => {
  const factory = createTwoSourceArchiveFactory();
  const archiveDB = createFakeArchiveIndexedDB();
  const protection = {
    state: "quiesced", status: "quiesced", pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: true, migrationAllowed: true, syncAllowed: false, failClosed: true,
    sessionUserId: "owner-schema", ownerUserId: "owner-schema", generation: "schema-generation"
  };
  const api = load();
  const archived = await api.archiveOwnerSources(factory, archiveDB, {
    ownerUserId: "owner-schema", archiveId: "schema-archive",
    getProtectionSnapshot: async () => protection
  });
  assert.equal(archived.ok, true);
  // Change the reported schema only after the archive captured the valid source snapshot.
  factory.datasets.myshift_job_file_v1.schemaKeyPath = "fileId";
  const result = await api.buildIndexedDBCopyPlan(factory, {
    ownerUserId: "owner-schema", archiveId: "schema-archive",
    archiveIndexedDBApi: archiveDB, getProtectionSnapshot: async () => protection
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "source-schema-or-record-integrity-review-required");
  assert.equal(result.createsTargets, false);
  assert.equal(result.deletesLegacyData, false);
  assert.ok(factory.calls.opened.every(name => !name.startsWith("myshift_sajat_")));
});


test("owner archive journal rejects corrupted owner binding and unknown status on read and transition", async () => {
  const api = load();
  const indexedDB = createFakeArchiveIndexedDB();
  const key = "7:owner-aarchive-a";
  await api.readOwnerArchiveJournal(indexedDB, "owner-a", "archive-a");
  indexedDB.seed("myshift_sajat_owner_archives_v1", "journal", {
    archiveKey: key, ownerUserId: "owner-b", archiveId: "archive-a",
    status: "prepared", updatedAt: "2026-12-09T10:00:00.000Z", details: {}
  });
  const readOwnerMismatch = await api.readOwnerArchiveJournal(indexedDB, "owner-a", "archive-a");
  assert.equal(readOwnerMismatch.ok, false);
  assert.equal(readOwnerMismatch.code, "journal-record-identity-or-status-mismatch");
  const transitionOwnerMismatch = await api.transitionOwnerArchiveJournal(indexedDB, "owner-a", "archive-a", "writing", {});
  assert.equal(transitionOwnerMismatch.ok, false);
  assert.equal(transitionOwnerMismatch.code, "journal-record-identity-or-status-mismatch");

  indexedDB.seed("myshift_sajat_owner_archives_v1", "journal", {
    archiveKey: key, ownerUserId: "owner-a", archiveId: "archive-a",
    status: "unexpected-state", updatedAt: "2026-12-09T10:00:00.000Z", details: {}
  });
  const readUnknownStatus = await api.readOwnerArchiveJournal(indexedDB, "owner-a", "archive-a");
  assert.equal(readUnknownStatus.ok, false);
  assert.equal(readUnknownStatus.code, "journal-record-identity-or-status-mismatch");
  const transitionUnknownStatus = await api.transitionOwnerArchiveJournal(indexedDB, "owner-a", "archive-a", "prepared", {});
  assert.equal(transitionUnknownStatus.ok, false);
  assert.equal(transitionUnknownStatus.code, "journal-record-identity-or-status-mismatch");
});

test("owner archive read rejects a record whose stored key does not match its owner identity", async () => {
  const api = load();
  const indexedDB = createFakeArchiveIndexedDB();
  const key = "7:owner-aarchive-a";
  await api.readOwnerArchiveEnvelope(indexedDB, "owner-a", "archive-a");
  indexedDB.seed("myshift_sajat_owner_archives_v1", "archives", {
    archiveKey: "7:owner-barchive-a", ownerUserId: "owner-a", archiveId: "archive-a",
    schemaVersion: 1, records: { backups: [], jobFiles: [] }
  });
  const result = await api.readOwnerArchiveEnvelope(indexedDB, "owner-a", "archive-a");
  assert.equal(result.ok, false);
  assert.equal(result.code, "archive-not-found");
});


test("owner archive journal enforces the complete forward-only lifecycle and terminal verified state", async () => {
  const api = load();
  const indexedDB = createFakeArchiveIndexedDB();
  const owner = "owner-flow";
  const archive = "archive-flow";

  const invalidInitial = await api.transitionOwnerArchiveJournal(indexedDB, owner, archive, "writing", {});
  assert.equal(invalidInitial.ok, false);
  assert.equal(invalidInitial.code, "invalid-journal-transition");

  const prepared = await api.transitionOwnerArchiveJournal(indexedDB, owner, archive, "prepared", { phase: 0 });
  assert.equal(prepared.ok, true);
  assert.equal(prepared.record.status, "prepared");

  const skipped = await api.transitionOwnerArchiveJournal(indexedDB, owner, archive, "stored", {});
  assert.equal(skipped.ok, false);
  assert.equal(skipped.code, "invalid-journal-transition");

  const writing = await api.transitionOwnerArchiveJournal(indexedDB, owner, archive, "writing", { phase: 1 });
  assert.equal(writing.ok, true);
  const recovery = await api.transitionOwnerArchiveJournal(indexedDB, owner, archive, "recovery-required", { reason: "interrupted" });
  assert.equal(recovery.ok, true);
  const backward = await api.transitionOwnerArchiveJournal(indexedDB, owner, archive, "prepared", {});
  assert.equal(backward.ok, false);
  assert.equal(backward.code, "invalid-journal-transition");

  const resumed = await api.transitionOwnerArchiveJournal(indexedDB, owner, archive, "writing", { resumed: true });
  assert.equal(resumed.ok, true);
  const stored = await api.transitionOwnerArchiveJournal(indexedDB, owner, archive, "stored", {});
  assert.equal(stored.ok, true);
  const verified = await api.transitionOwnerArchiveJournal(indexedDB, owner, archive, "verified", {});
  assert.equal(verified.ok, true);

  for (const terminalAttempt of ["prepared", "writing", "stored", "recovery-required"]) {
    const rejected = await api.transitionOwnerArchiveJournal(indexedDB, owner, archive, terminalAttempt, {});
    assert.equal(rejected.ok, false);
    assert.equal(rejected.code, "invalid-journal-transition");
  }
  const readback = await api.readOwnerArchiveJournal(indexedDB, owner, archive);
  assert.equal(readback.ok, true);
  assert.equal(readback.record.status, "verified");
});


test("legacy IndexedDB source ownership rejects another or unknown owner's records", () => {
  const api = load();
  const valid = api.validateLegacySourceOwnership("owner-1", [
    { id: "backup-1", ownerId: "owner-1" },
    { id: "backup-2", ownerId: "owner-1" }
  ], "owner-1");
  assert.equal(valid.ok, true);
  assert.equal(valid.backupRecordCount, 2);

  const foreign = api.validateLegacySourceOwnership("owner-1", [
    { id: "backup-1", ownerId: "owner-1" },
    { id: "backup-2", ownerId: "owner-2" }
  ], "owner-1");
  assert.equal(foreign.ok, false);
  assert.equal(foreign.code, "legacy-backup-owner-mismatch");
  assert.equal(foreign.foreignBackupRecords, 1);

  const unbound = api.validateLegacySourceOwnership("owner-1", [
    { id: "backup-legacy-without-owner" }
  ], "owner-1");
  assert.equal(unbound.ok, false);
  assert.equal(unbound.code, "legacy-backup-owner-unverified");
  assert.equal(unbound.unboundBackupRecords, 1);

  const wrongJobFileOwner = api.validateLegacySourceOwnership("owner-1", [], "owner-2");
  assert.equal(wrongJobFileOwner.ok, false);
  assert.equal(wrongJobFileOwner.code, "legacy-job-file-owner-mismatch");

  const unclaimedJobFile = api.validateLegacySourceOwnership("owner-1", [], "__unowned__");
  assert.equal(unclaimedJobFile.ok, false);
  assert.equal(unclaimedJobFile.code, "legacy-job-file-owner-mismatch");
});
