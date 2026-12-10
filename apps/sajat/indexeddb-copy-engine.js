/* MYSHIFT SAJÁT – explicit IndexedDB target copy engine.
 * Not loaded by the app. Requires a reviewed readonly copy plan and owner-bound
 * protection provider. Never deletes legacy data or overwrites target records.
 */
(function (global) {
  "use strict";

  const EXPECTED = Object.freeze([
    Object.freeze({ sourceName: "myshift_auto_backups_v1", targetPrefix: "myshift_sajat_auto_backups_v1:", storeName: "snapshots" }),
    Object.freeze({ sourceName: "myshift_job_file_v1", targetPrefix: "myshift_sajat_job_file_v1:", storeName: "files" })
  ]);
  function expectedForOwner(ownerUserId) {
    if (typeof ownerUserId !== "string" || !ownerUserId.trim()) throw new Error("copy-plan-owner-required");
    return EXPECTED.map(row => ({
      sourceName: row.sourceName,
      targetName: row.targetPrefix + encodeURIComponent(ownerUserId),
      storeName: row.storeName
    }));
  }
  const META_STORE = "__myshift_migration_meta";
  const META_ID = "owner-bound-copy-v1";

  function validProtection(snapshot, ownerUserId, generation) {
    return Boolean(snapshot && ["quiesced","copying","verification-required"].includes(snapshot.state) && snapshot.status === snapshot.state &&
      snapshot.pendingWrites === 0 && snapshot.pendingRetries === 0 &&
      snapshot.pendingPulls === 0 && snapshot.pendingApplies === 0 &&
      snapshot.pendingPolls === 0 && snapshot.pendingTimers === 0 &&
      snapshot.quiesceComplete === true && snapshot.migrationAllowed === true &&
      snapshot.syncAllowed === false && snapshot.failClosed === true &&
      snapshot.sessionUserId === ownerUserId && snapshot.ownerUserId === ownerUserId &&
      typeof snapshot.generation === "string" && snapshot.generation.trim() &&
      (!generation || snapshot.generation === generation));
  }

  async function getStableProtection(provider, ownerUserId, generation) {
    const snapshot = await provider();
    if (!validProtection(snapshot, ownerUserId, generation)) {
      throw new Error("owner-session-or-cloud-sync-not-stable");
    }
    return snapshot;
  }

  function validatePlan(plan) {
    if (!plan || plan.ok !== true || plan.code !== "indexeddb-copy-plan-ready" ||
        plan.readOnly !== true || plan.executesMigration !== false ||
        plan.createsTargets !== false || plan.deletesLegacyData !== false ||
        typeof plan.ownerUserId !== "string" || !plan.ownerUserId.trim() ||
        typeof plan.archiveId !== "string" || !plan.archiveId.trim() ||
        typeof plan.protectionGeneration !== "string" || !plan.protectionGeneration.trim() ||
        !Array.isArray(plan.databases) || plan.databases.length !== EXPECTED.length) {
      throw new Error("reviewed-copy-plan-required");
    }
    const ownerExpected = expectedForOwner(plan.ownerUserId);
    for (let i = 0; i < ownerExpected.length; i += 1) {
      const expected = ownerExpected[i];
      const row = plan.databases[i];
      if (!row || row.sourceName !== expected.sourceName ||
          row.targetName !== expected.targetName || row.storeName !== expected.storeName ||
          !Number.isSafeInteger(row.sourceVersion) || row.sourceVersion < 1 ||
          !row.storeSchema || row.storeSchema.keyPath !== "id" ||
          row.storeSchema.autoIncrement !== false ||
          !Array.isArray(row.storeSchema.indexes) || row.storeSchema.indexes.length !== 0 ||
          !Number.isSafeInteger(row.recordCount) || row.recordCount < 0 ||
          !Number.isSafeInteger(row.blobCount) || row.blobCount < 0 ||
          !Number.isSafeInteger(row.blobBytes) || row.blobBytes < 0) {
        throw new Error("copy-plan-schema-or-inventory-mismatch");
      }
    }
  }

  function openNewTarget(factory, targetName, storeName, ownerUserId, archiveId, sourceName) {
    return new Promise((resolve, reject) => {
      let request;
      let created = false;
      try { request = factory.open(targetName, 1); }
      catch (error) { reject(error); return; }
      request.onupgradeneeded = () => {
        created = true;
        const db = request.result;
        if (db.objectStoreNames.contains(storeName) || db.objectStoreNames.contains(META_STORE)) {
          try { request.transaction.abort(); } catch (_) {}
          reject(new Error("unexpected-target-schema"));
          return;
        }
        db.createObjectStore(storeName, { keyPath: "id" });
        db.createObjectStore(META_STORE, { keyPath: "id" });
      };
      request.onerror = () => reject(request.error || new Error("target-open-failed"));
      request.onblocked = () => reject(new Error("target-open-blocked"));
      request.onsuccess = () => {
        const db = request.result;
        if (!created) {
          db.close();
          reject(new Error("target-already-exists-manual-review-required"));
          return;
        }
        db.onversionchange = () => db.close();
        resolve({ db, ownerUserId, archiveId, sourceName, targetName, storeName });
      };
    });
  }

  // Copy targets store JOB FILE payloads as ArrayBuffer while preserving source hashes across realms.
  function isBlobValue(value) {
    return Boolean(value && (
      (typeof Blob !== "undefined" && value instanceof Blob) ||
      (Object.prototype.toString.call(value) === "[object Blob]" &&
       typeof value.arrayBuffer === "function" && Number.isFinite(value.size))
    ));
  }

  function isArrayBufferValue(value) {
    return Boolean(value && (
      value instanceof ArrayBuffer ||
      (Object.prototype.toString.call(value) === "[object ArrayBuffer]" &&
       Number.isSafeInteger(value.byteLength) && value.byteLength >= 0)
    ));
  }

  async function prepareIndexedDBRecords(records, storeName) {
    if (storeName !== "files") return records;
    return Promise.all(records.map(async record => {
      if (!record || !isBlobValue(record.blob)) return record;
      return Object.assign({}, record, { blob: await record.blob.arrayBuffer() });
    }));
  }

  async function writeNewTarget(target, records, metadata) {
    const db = target.db;
    const storedRecords = await prepareIndexedDBRecords(records, target.storeName);
    return new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction([target.storeName, META_STORE], "readwrite");
        const store = tx.objectStore(target.storeName);
        for (const record of storedRecords) store.add(record);
        tx.objectStore(META_STORE).add({
          id: META_ID,
          schemaVersion: 1,
          ownerUserId: metadata.ownerUserId,
          archiveId: metadata.archiveId,
          sourceName: metadata.sourceName,
          targetName: metadata.targetName,
          migrationId: metadata.migrationId,
          sourceSha256: metadata.sourceSha256,
          recordCount: records.length,
          createdAt: new Date().toISOString()
        });
      } catch (error) {
        try { if (tx) tx.abort(); } catch (_) {}
        reject(error);
        return;
      }
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error("target-copy-transaction-aborted"));
      tx.onerror = () => reject(tx.error || new Error("target-copy-transaction-failed"));
    });
  }

  async function readTargetMeta(factory, targetName) {
    const dbs = await factory.databases();
    if (!(dbs || []).some(row => row && row.name === targetName)) return null;
    const db = await new Promise((resolve, reject) => {
      const request = factory.open(targetName);
      request.onupgradeneeded = () => {
        try { request.transaction.abort(); } catch (_) {}
        reject(new Error("target-meta-read-would-upgrade"));
      };
      request.onerror = () => reject(request.error || new Error("target-meta-open-failed"));
      request.onsuccess = () => resolve(request.result);
    });
    try {
      if (!db.objectStoreNames.contains(META_STORE)) return null;
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(META_STORE, "readonly");
        const request = tx.objectStore(META_STORE).get(META_ID);
        let value = null;
        request.onsuccess = () => { value = request.result || null; };
        request.onerror = () => reject(request.error || new Error("target-meta-read-failed"));
        tx.oncomplete = () => resolve(value);
        tx.onabort = () => reject(tx.error || new Error("target-meta-read-aborted"));
        tx.onerror = () => reject(tx.error || new Error("target-meta-read-failed"));
      });
    } finally { db.close(); }
  }


  async function canonicalRecordValue(value, seen) {
    if (value === null || typeof value === "string" || typeof value === "boolean") return value;
    if (typeof value === "number") return Number.isFinite(value) ? value : { $number: String(value) };
    if (typeof value === "undefined") return { $undefined: true };
    if (typeof value === "bigint") return { $bigint: value.toString() };
    if (value instanceof Date) return { $date: value.toISOString() };
    const isBlob = isBlobValue(value);
    const isBuffer = isArrayBufferValue(value);
    if (isBlob || isBuffer) {
      const bytes = isBlob ? await value.arrayBuffer() : value;
      const digest = await global.crypto.subtle.digest("SHA-256", bytes);
      const binaryHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
      return { $binary: true, size: bytes.byteLength, sha256: binaryHash };
    }
    if (ArrayBuffer.isView(value)) return { $view: value.constructor.name, bytes: Array.from(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) };
    if (seen.has(value)) throw new Error("source-record-cycle-not-supported");
    seen.add(value);
    let result;
    if (Array.isArray(value)) {
      result = [];
      for (const item of value) result.push(await canonicalRecordValue(item, seen));
    } else {
      result = Object.create(null);
      for (const key of Object.keys(value).sort()) {
        result[key] = await canonicalRecordValue(value[key], seen);
      }
    }
    seen.delete(value);
    return result;
  }

  async function hashRecordSet(records) {
    const Encoder = global.TextEncoder;
    if (!global.crypto || !global.crypto.subtle || typeof Encoder !== "function") {
      throw new Error("sha256-record-hash-unavailable");
    }
    const canonical = await canonicalRecordValue(records, new Set());
    const bytes = new Encoder().encode(JSON.stringify(canonical));
    const digest = await global.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  }

  function isValidJournalContext(context, ownerUserId, archiveId) {
    if (!context || context.schemaVersion !== 1 ||
        context.ownerUserId !== ownerUserId || context.archiveId !== archiveId ||
        typeof context.migrationId !== "string" || !context.migrationId.trim() ||
        typeof context.protectionGeneration !== "string" || !context.protectionGeneration.trim() ||
        typeof context.createdAt !== "string" || !Number.isFinite(Date.parse(context.createdAt)) ||
        !Array.isArray(context.targetDbNames) || context.targetDbNames.length !== 2 ||
        !Array.isArray(context.sourceSnapshots) || context.sourceSnapshots.length !== 2) return false;
    const expected = expectedForOwner(ownerUserId);
    if (context.targetDbNames.some((name, index) => name !== expected[index].targetName)) return false;
    return expected.every((item, index) => {
      const row = context.sourceSnapshots[index];
      return Boolean(row && row.sourceName === item.sourceName &&
        row.storeName === item.storeName && row.targetName === item.targetName &&
        Number.isSafeInteger(row.sourceVersion) && row.sourceVersion >= 1 &&
        Number.isSafeInteger(row.recordCount) && row.recordCount >= 0 &&
        Number.isSafeInteger(row.blobCount) && row.blobCount >= 0 &&
        Number.isSafeInteger(row.blobBytes) && row.blobBytes >= 0 &&
        typeof row.sha256 === "string" && /^[a-f0-9]{64}$/.test(row.sha256));
    });
  }

  function isJournalBoundToContext(record) {
    if (!record || !record.journal || record.journal.attemptId !== record.attemptId ||
        record.migrationId !== record.context.migrationId ||
        !Array.isArray(record.journal.events)) return false;
    return record.journal.events.every(event => {
      if (!event || event.attemptId !== record.attemptId ||
          event.verificationId !== record.verificationId) return false;
      const snapshot = record.context.sourceSnapshots.find(item =>
        item.sourceName === (event.step === "backups" ? "myshift_auto_backups_v1" : "myshift_job_file_v1")
      );
      if (!snapshot) return false;
      if (event.type === "inspection-finished" || event.type === "verification-finished") {
        if (event.sourceSha256 !== snapshot.sha256 ||
            typeof event.sourceRevision !== "string" || !event.sourceRevision.trim()) return false;
      }
      if (event.type === "verification-finished" &&
          (typeof event.targetSha256 !== "string" || !/^[a-f0-9]{64}$/.test(event.targetSha256) ||
           typeof event.targetRevision !== "string" || !event.targetRevision.trim())) return false;
      return true;
    });
  }

  function stableContextString(value) {
    if (Array.isArray(value)) return "[" + value.map(stableContextString).join(",") + "]";
    if (value && typeof value === "object") {
      return "{" + Object.keys(value).sort().map(key =>
        JSON.stringify(key) + ":" + stableContextString(value[key])
      ).join(",") + "}";
    }
    return JSON.stringify(value);
  }
  const JOURNAL_DB = "myshift_sajat_indexeddb_migration_journal_v1";
  const JOURNAL_STORE = "attempts";

  function journalKey(ownerUserId, archiveId, attemptId) {
    return ownerUserId.length + ":" + ownerUserId + archiveId.length + ":" + archiveId + attemptId;
  }

  function openJournalDatabase(factory) {
    return new Promise((resolve, reject) => {
      let request;
      try { request = factory.open(JOURNAL_DB, 1); }
      catch (error) { reject(error); return; }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (db.objectStoreNames.length === 0) {
          db.createObjectStore(JOURNAL_STORE, { keyPath: "key" });
        }
      };
      request.onerror = () => reject(request.error || new Error("migration-journal-open-failed"));
      request.onblocked = () => reject(new Error("migration-journal-open-blocked"));
      request.onsuccess = () => {
        const db = request.result;
        if (db.objectStoreNames.length !== 1 || !db.objectStoreNames.contains(JOURNAL_STORE)) {
          db.close();
          reject(new Error("migration-journal-schema-invalid"));
          return;
        }
        try {
          const tx = db.transaction(JOURNAL_STORE, "readonly");
          const store = tx.objectStore(JOURNAL_STORE);
          if (store.keyPath !== "key" || store.autoIncrement !== false ||
              (store.indexNames && store.indexNames.length !== 0)) {
            db.close();
            reject(new Error("migration-journal-store-schema-invalid"));
            return;
          }
        } catch (error) {
          db.close();
          reject(error);
          return;
        }
        db.onversionchange = () => db.close();
        resolve(db);
      };
    });
  }

  async function readPersistentJournal(factory, ownerUserId, archiveId, attemptId, migrationApi) {
    if (!migrationApi || typeof migrationApi.validateMigrationJournalTransitions !== "function") {
      throw new Error("migration-journal-validator-required");
    }
    const db = await openJournalDatabase(factory);
    try {
      const record = await new Promise((resolve, reject) => {
        const tx = db.transaction(JOURNAL_STORE, "readonly");
        const request = tx.objectStore(JOURNAL_STORE).get(journalKey(ownerUserId, archiveId, attemptId));
        let value = null;
        request.onsuccess = () => { value = request.result || null; };
        request.onerror = () => reject(request.error || new Error("migration-journal-read-failed"));
        tx.oncomplete = () => resolve(value);
        tx.onabort = () => reject(tx.error || new Error("migration-journal-read-aborted"));
      });
      if (!record) return { ok: false, code: "migration-journal-not-found", readOnly: true };
      let bindingValid = false;
      let validation;
      try {
        bindingValid = record.ownerUserId === ownerUserId && record.archiveId === archiveId &&
          record.attemptId === attemptId && record.key === journalKey(ownerUserId, archiveId, attemptId) &&
          typeof record.verificationId === "string" && Boolean(record.verificationId.trim()) &&
          isValidJournalContext(record.context, ownerUserId, archiveId) &&
          record.migrationId === record.context.migrationId && isJournalBoundToContext(record);
      } catch (_) {
        bindingValid = false;
      }
      if (!bindingValid) {
        return { ok: false, code: "migration-journal-owner-binding-mismatch", readOnly: true };
      }
      if (!record.journal || record.journal.schemaVersion !== 1 ||
          record.journal.attemptId !== attemptId || !Array.isArray(record.journal.events)) {
        return { ok: false, code: "migration-journal-record-malformed", readOnly: true };
      }
      try {
        validation = migrationApi.validateMigrationJournalTransitions(record.journal);
      } catch (validationError) {
        return {
          ok: false, code: "migration-journal-validation-failed",
          reason: String(validationError && validationError.message || validationError), readOnly: true
        };
      }
      if (!validation || validation.ok !== true) {
        return { ok: false, code: "migration-journal-invalid", validation, readOnly: true };
      }
      return { ok: true, record, validation, readOnly: true };
    } finally { db.close(); }
  }

  async function appendPersistentJournalEvent(factory, identity, event, migrationApi) {
    if (!identity || !event || !migrationApi ||
        typeof migrationApi.validateMigrationJournalTransitions !== "function" ||
        typeof identity.ownerUserId !== "string" || !identity.ownerUserId.trim() ||
        typeof identity.archiveId !== "string" || !identity.archiveId.trim() ||
        typeof identity.attemptId !== "string" || !identity.attemptId.trim() ||
        typeof identity.verificationId !== "string" || !identity.verificationId.trim() ||
        !identity.context || typeof identity.context.migrationId !== "string" ||
        !identity.context.migrationId.trim()) {
      throw new Error("migration-journal-append-dependencies-missing");
    }
    const db = await openJournalDatabase(factory);
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(JOURNAL_STORE, "readwrite");
        const store = tx.objectStore(JOURNAL_STORE);
        const key = journalKey(identity.ownerUserId, identity.archiveId, identity.attemptId);
        let outcome = null;
        // Install transaction completion handlers before any fail-closed early abort.
        tx.oncomplete = () => resolve(outcome || { ok: false, code: "migration-journal-empty-commit" });
        tx.onabort = () => {
          if (outcome) resolve(outcome);
          else reject(tx.error || new Error("migration-journal-transaction-aborted"));
        };
        tx.onerror = () => reject(tx.error || new Error("migration-journal-transaction-failed"));
        if (!store || typeof store.getAll !== "function") {
          outcome = { ok: false, code: "migration-journal-identity-scan-unavailable" };
          try { tx.abort(); } catch (_) {}
          return;
        }
        // A migration ID is single-use within one owner/archive pair. Scan in
        // the same readwrite transaction so concurrent attempts cannot race
        // past a read-only pre-check.
        const identityScan = store.getAll();
        identityScan.onsuccess = () => {
          if (!Array.isArray(identityScan.result)) {
            outcome = { ok: false, code: "migration-journal-identity-scan-invalid" };
            try { tx.abort(); } catch (_) {}
            return;
          }
          const conflictingAttempt = identityScan.result.find(record =>
            record && record.attemptId === identity.attemptId &&
            (record.ownerUserId !== identity.ownerUserId ||
             record.archiveId !== identity.archiveId ||
             record.migrationId !== identity.context.migrationId)
          );
          if (conflictingAttempt) {
            outcome = { ok: false, code: "migration-journal-identity-conflict" };
            try { tx.abort(); } catch (_) {}
            return;
          }
          const reusedMigration = identityScan.result.find(record =>
            record && typeof record.attemptId === "string" &&
            record.ownerUserId === identity.ownerUserId &&
            record.archiveId === identity.archiveId &&
            record.migrationId === identity.context.migrationId &&
            record.attemptId !== identity.attemptId
          );
          if (reusedMigration) {
            outcome = { ok: false, code: "migration-journal-migration-id-already-bound" };
            try { tx.abort(); } catch (_) {}
          }
        };
        identityScan.onerror = () => {
          outcome = { ok: false, code: "migration-journal-identity-scan-failed" };
          try { tx.abort(); } catch (_) {}
        };
        const get = store.get(key);
        get.onsuccess = () => {
          if (outcome) return;
          const existing = get.result || null;
          let journal;
          if (!existing) {
            if (event.type !== "inspection-started" || event.sequence !== 1) {
              outcome = { ok: false, code: "migration-journal-must-start-with-inspection" };
              try { tx.abort(); } catch (_) {}
              return;
            }
            if (!isValidJournalContext(identity.context, identity.ownerUserId, identity.archiveId)) {
              outcome = { ok: false, code: "migration-journal-context-invalid" };
              try { tx.abort(); } catch (_) {}
              return;
            }
            journal = {
              schemaVersion: 1,
              attemptId: identity.attemptId,
              events: []
            };
          } else {
            let existingBindingValid = false;
            try {
              existingBindingValid = existing.ownerUserId === identity.ownerUserId &&
                existing.archiveId === identity.archiveId &&
                existing.attemptId === identity.attemptId &&
                existing.verificationId === identity.verificationId &&
                existing.migrationId === identity.context.migrationId &&
                stableContextString(existing.context) === stableContextString(identity.context);
            } catch (_) {
              existingBindingValid = false;
            }
            if (!existingBindingValid) {
              outcome = { ok: false, code: "migration-journal-identity-conflict" };
              try { tx.abort(); } catch (_) {}
              return;
            }
            if (!existing.journal || existing.journal.schemaVersion !== 1 ||
                existing.journal.attemptId !== identity.attemptId ||
                !Array.isArray(existing.journal.events)) {
              outcome = { ok: false, code: "migration-journal-existing-record-malformed" };
              try { tx.abort(); } catch (_) {}
              return;
            }
            let previousValidation;
            try {
              previousValidation = migrationApi.validateMigrationJournalTransitions(existing.journal);
            } catch (validationError) {
              outcome = {
                ok: false, code: "migration-journal-existing-validation-failed",
                reason: String(validationError && validationError.message || validationError)
              };
              try { tx.abort(); } catch (_) {}
              return;
            }
            if (!previousValidation || previousValidation.ok !== true) {
              outcome = { ok: false, code: "migration-journal-existing-record-invalid", validation: previousValidation };
              try { tx.abort(); } catch (_) {}
              return;
            }
            journal = existing.journal;
          }
          if (!journal || !Array.isArray(journal.events) || event.attemptId !== identity.attemptId ||
              event.verificationId !== identity.verificationId ||
              event.sequence !== journal.events.length + 1) {
            outcome = { ok: false, code: "migration-journal-event-sequence-conflict" };
            try { tx.abort(); } catch (_) {}
            return;
          }
          const expectedSourceName = event.step === "backups" ? "myshift_auto_backups_v1" :
            event.step === "jobFiles" ? "myshift_job_file_v1" : null;
          const snapshot = expectedSourceName && identity.context.sourceSnapshots.find(item =>
            item.sourceName === expectedSourceName
          );
          if ((event.type === "inspection-finished" &&
               (!snapshot || event.sourceSha256 !== snapshot.sha256 || typeof event.sourceRevision !== "string")) ||
              (event.type === "verification-finished" &&
               (!snapshot || event.sourceSha256 !== snapshot.sha256 ||
                typeof event.targetSha256 !== "string" || !/^[a-f0-9]{64}$/.test(event.targetSha256) ||
                typeof event.sourceRevision !== "string" || typeof event.targetRevision !== "string"))) {
            outcome = { ok: false, code: "migration-journal-hash-binding-invalid" };
            try { tx.abort(); } catch (_) {}
            return;
          }
          const next = { schemaVersion: 1, attemptId: identity.attemptId, events: journal.events.concat([event]) };
          let validation;
          try {
            validation = migrationApi.validateMigrationJournalTransitions(next);
          } catch (validationError) {
            outcome = {
              ok: false, code: "migration-journal-transition-validation-failed",
              reason: String(validationError && validationError.message || validationError)
            };
            try { tx.abort(); } catch (_) {}
            return;
          }
          if (!validation || validation.ok !== true) {
            outcome = { ok: false, code: "migration-journal-transition-rejected", validation };
            try { tx.abort(); } catch (_) {}
            return;
          }
          const record = {
            key,
            ownerUserId: identity.ownerUserId,
            archiveId: identity.archiveId,
            attemptId: identity.attemptId,
            verificationId: identity.verificationId,
            migrationId: identity.context.migrationId,
            context: identity.context,
            updatedAt: new Date().toISOString(),
            journal: next
          };
          const put = store.put(record);
          put.onsuccess = () => { outcome = { ok: true, record, validation }; };
          put.onerror = () => {
            outcome = { ok: false, code: "migration-journal-write-failed" };
          };
        };
        get.onerror = () => reject(get.error || new Error("migration-journal-read-failed"));
      });
    } finally { db.close(); }
  }

  async function appendMigrationEvent(factory, identity, migrationApi, step, type, extra) {
    const current = await readPersistentJournal(factory, identity.ownerUserId, identity.archiveId, identity.attemptId, migrationApi);
    const sequence = current.ok ? current.record.journal.events.length + 1 : 1;
    if (!current.ok && current.code !== "migration-journal-not-found") {
      throw new Error(current.code);
    }
    const event = Object.assign({
      sequence,
      eventId: identity.attemptId + ":" + sequence,
      attemptId: identity.attemptId,
      verificationId: identity.verificationId,
      step,
      type,
      timestamp: new Date().toISOString()
    }, extra || {});
    const result = await appendPersistentJournalEvent(factory, identity, event, migrationApi);
    if (!result.ok) throw new Error(result.code);
    return result;
  }

  async function copyIndexedDBTargets(factory, input, migrationApi) {
    const settings = input || {};
    const plan = settings.copyPlan;
    const provider = settings.getProtectionSnapshot;
    if (!factory || typeof factory.open !== "function" ||
        typeof factory.databases !== "function" ||
        !migrationApi || typeof migrationApi.readDatabaseRecords !== "function" ||
        typeof migrationApi.compareRecords !== "function" ||
        typeof migrationApi.inspectRecordSet !== "function" ||
        typeof migrationApi.isSupportedLegacyStoreSchema !== "function" ||
        typeof migrationApi.isComparisonSafeForMigration !== "function" ||
        typeof provider !== "function" ||
        typeof settings.verifyPersistedArchive !== "function" ||
        typeof settings.attemptId !== "string" || !settings.attemptId.trim() ||
        typeof settings.migrationId !== "string" || !settings.migrationId.trim() ||
        typeof settings.verificationId !== "string" || !settings.verificationId.trim() ||
        typeof migrationApi.validateMigrationJournalTransitions !== "function" ||
        typeof migrationApi.validateMigrationLifecycleJournal !== "function") {
      return { ok: false, code: "copy-engine-dependencies-missing", createsTargets: false, deletesLegacyData: false };
    }

    let targets = [];
    let activeJournalStep = null;
    let journalIdentity = null;
    let lifecycleIdentity = null;
    let lifecycleStarted = false;
    try {
      validatePlan(plan);
      journalIdentity = {
        ownerUserId: plan.ownerUserId,
        archiveId: plan.archiveId,
        attemptId: settings.attemptId,
        verificationId: settings.verificationId,
        context: {
          schemaVersion: 1,
          migrationId: settings.migrationId,
          ownerUserId: plan.ownerUserId,
          archiveId: plan.archiveId,
          targetDbNames: plan.databases.map(row => row.targetName),
          sourceSnapshots: plan.databases.map(row => ({
            sourceName: row.sourceName,
            targetName: row.targetName,
            sourceVersion: row.sourceVersion,
            storeName: row.storeName,
            recordCount: row.recordCount,
            blobCount: row.blobCount,
            blobBytes: row.blobBytes,
            storeSchema: row.storeSchema
          })),
          protectionGeneration: plan.protectionGeneration,
          createdAt: new Date().toISOString()
        }
      };

      // Revalidate the live owner/quiescence before even opening the persistent journal DB.
      // A stale or replacement session must not cause any migration-side IndexedDB access.
      await getStableProtection(provider, plan.ownerUserId, plan.protectionGeneration);
      const priorJournal = await readPersistentJournal(factory, plan.ownerUserId, plan.archiveId, settings.attemptId, migrationApi);
      if (priorJournal.ok) throw new Error("existing-migration-attempt-requires-fresh-recovery-inspection");
      if (priorJournal.code !== "migration-journal-not-found") throw new Error(priorJournal.code);
      const archive = await settings.verifyPersistedArchive(plan.ownerUserId, plan.archiveId);
      if (!archive || archive.ok !== true ||
          !archive.ownerArchive || archive.ownerArchive.ownerUserId !== plan.ownerUserId ||
          archive.ownerArchive.archiveId !== plan.archiveId) {
        throw new Error("persisted-owner-archive-not-verified");
      }

      const inventory = await factory.databases();
      const names = new Set((inventory || []).map(row => row && row.name).filter(Boolean));
      for (const row of plan.databases) {
        if (names.has(row.targetName)) {
          throw new Error("target-already-exists-manual-review-required:" + row.targetName);
        }
      }

      const sourceSnapshots = new Map();
      for (const row of plan.databases) {
        await getStableProtection(provider, plan.ownerUserId, plan.protectionGeneration);
        const preflightSource = await migrationApi.readDatabaseRecords(factory, row.sourceName, row.storeName);
        if (preflightSource.databaseVersion !== row.sourceVersion ||
            preflightSource.records.length !== row.recordCount ||
            !migrationApi.isSupportedLegacyStoreSchema(row.sourceName, row.storeName, preflightSource.storeSchema)) {
          throw new Error("source-changed-after-copy-plan:" + row.sourceName);
        }
        const preflightSummary = migrationApi.inspectRecordSet(preflightSource.records);
        if (!preflightSummary.ok || preflightSummary.blobCount !== row.blobCount ||
            preflightSummary.blobBytes !== row.blobBytes) {
          throw new Error("source-integrity-changed-after-copy-plan:" + row.sourceName);
        }
        sourceSnapshots.set(row.sourceName, {
          records: preflightSource.records,
          sha256: await hashRecordSet(preflightSource.records)
        });
        const contextSnapshot = journalIdentity.context.sourceSnapshots.find(item => item.sourceName === row.sourceName);
        contextSnapshot.sha256 = sourceSnapshots.get(row.sourceName).sha256;
      }

      lifecycleIdentity = {
        ownerUserId: plan.ownerUserId, archiveId: plan.archiveId,
        migrationId: settings.migrationId
      };
      const existingLifecycle = await readPersistentMigrationLifecycle(factory, lifecycleIdentity, migrationApi);
      if (existingLifecycle.ok || existingLifecycle.code !== "migration-lifecycle-not-found") {
        throw new Error("existing-migration-lifecycle-requires-recovery-inspection");
      }
      const preparedEvent = await appendPersistentMigrationLifecycleEvent(
        factory, lifecycleIdentity, "prepared", migrationApi
      );
      if (!preparedEvent.ok) throw new Error(preparedEvent.code);
      lifecycleStarted = true;
      const results = [];
      for (const row of plan.databases) {
        const step = row.sourceName === "myshift_auto_backups_v1" ? "backups" : "jobFiles";
        activeJournalStep = step;
        await appendMigrationEvent(factory, journalIdentity, migrationApi, step, "inspection-started");
        await getStableProtection(provider, plan.ownerUserId, plan.protectionGeneration);
        const source = await migrationApi.readDatabaseRecords(factory, row.sourceName, row.storeName);
        if (source.databaseVersion !== row.sourceVersion ||
            source.records.length !== row.recordCount ||
            !migrationApi.isSupportedLegacyStoreSchema(row.sourceName, row.storeName, source.storeSchema)) {
          throw new Error("source-changed-after-copy-plan:" + row.sourceName);
        }
        const sourceSummary = migrationApi.inspectRecordSet(source.records);
        if (!sourceSummary.ok || sourceSummary.blobCount !== row.blobCount ||
            sourceSummary.blobBytes !== row.blobBytes) {
          throw new Error("source-integrity-changed-after-copy-plan:" + row.sourceName);
        }
        const sourceHash = await hashRecordSet(source.records);
        const expectedSource = sourceSnapshots.get(row.sourceName);
        if (!expectedSource || sourceHash !== expectedSource.sha256) {
          throw new Error("source-changed-during-copy-attempt:" + row.sourceName);
        }
        await appendMigrationEvent(factory, journalIdentity, migrationApi, step, "inspection-finished", {
          sourceRevision: String(row.sourceVersion) + ":" + String(row.recordCount) + ":" + String(row.blobCount) + ":" + String(row.blobBytes),
          sourceSha256: sourceHash
        });

        const target = await openNewTarget(factory, row.targetName, row.storeName,
          plan.ownerUserId, plan.archiveId, row.sourceName);
        targets.push(target);
        if (targets.length === 1) {
          const createdEvent = await appendPersistentMigrationLifecycleEvent(
            factory, lifecycleIdentity, "target-created", migrationApi
          );
          if (!createdEvent.ok) throw new Error(createdEvent.code);
        }
        await appendMigrationEvent(factory, journalIdentity, migrationApi, step, "copy-started");
        await getStableProtection(provider, plan.ownerUserId, plan.protectionGeneration);
        await writeNewTarget(target, source.records, {
          ownerUserId: plan.ownerUserId,
          archiveId: plan.archiveId,
          sourceName: row.sourceName,
          targetName: row.targetName,
          migrationId: settings.migrationId,
          sourceSha256: sourceHash
        });
        target.db.close();
        target.db = null;
        await appendMigrationEvent(factory, journalIdentity, migrationApi, step, "copy-finished");

        const meta = await readTargetMeta(factory, row.targetName);
        if (!meta || meta.ownerUserId !== plan.ownerUserId ||
            meta.archiveId !== plan.archiveId || meta.sourceName !== row.sourceName ||
            meta.targetName !== row.targetName || meta.migrationId !== settings.migrationId ||
            meta.sourceSha256 !== sourceHash || meta.recordCount !== row.recordCount) {
          throw new Error("target-owner-metadata-readback-failed:" + row.targetName);
        }
        const copied = await migrationApi.readDatabaseRecords(factory, row.targetName, row.storeName);
        const comparison = await migrationApi.compareRecords(source.records, copied.records);
        const targetSummary = migrationApi.inspectRecordSet(copied.records);
        const targetHash = await hashRecordSet(copied.records);
        const targetNames = new Set(copied.storeNames || []);
        if (copied.databaseVersion !== 1 ||
            !targetNames.has(row.storeName) || !targetNames.has(META_STORE) ||
            targetNames.size !== 2 ||
            !migrationApi.isSupportedLegacyStoreSchema(row.sourceName, row.storeName, copied.storeSchema) ||
            !migrationApi.isComparisonSafeForMigration(comparison) || !targetSummary.ok ||
            targetHash !== sourceHash ||
            targetSummary.recordCount !== row.recordCount ||
            targetSummary.blobCount !== row.blobCount ||
            targetSummary.blobBytes !== row.blobBytes) {
          throw new Error("target-content-verification-failed:" + row.targetName + ":" + JSON.stringify({
            comparison: comparison && { ok: comparison.ok, incomplete: comparison.incomplete, missingIds: comparison.missingIds, mismatchedIds: comparison.mismatchedIds, mismatchDetails: comparison.mismatchDetails },
            targetSummary, sourceHash, targetHash,
            sourceBlobCount: row.blobCount, sourceBlobBytes: row.blobBytes
          }));
        }
        await getStableProtection(provider, plan.ownerUserId, plan.protectionGeneration);
        await appendMigrationEvent(factory, journalIdentity, migrationApi, step, "verification-finished", {
          verified: true,
          sourceRevision: String(row.sourceVersion) + ":" + String(row.recordCount) + ":" + String(row.blobBytes),
          targetRevision: String(copied.databaseVersion) + ":" + String(targetSummary.recordCount) + ":" + String(targetSummary.blobCount) + ":" + String(targetSummary.blobBytes),
          sourceSha256: sourceHash,
          targetSha256: targetHash
        });
        activeJournalStep = null;
        results.push({
          sourceName: row.sourceName, targetName: row.targetName,
          storeName: row.storeName, status: "verified",
          recordCount: targetSummary.recordCount,
          blobCount: targetSummary.blobCount, blobBytes: targetSummary.blobBytes
        });
      }

      const recordsCopiedEvent = await appendPersistentMigrationLifecycleEvent(
        factory, lifecycleIdentity, "records-copied", migrationApi
      );
      if (!recordsCopiedEvent.ok) throw new Error(recordsCopiedEvent.code);
      const finalArchive = await settings.verifyPersistedArchive(plan.ownerUserId, plan.archiveId);
      await getStableProtection(provider, plan.ownerUserId, plan.protectionGeneration);
      if (!finalArchive || finalArchive.ok !== true ||
          !finalArchive.ownerArchive ||
          finalArchive.ownerArchive.ownerUserId !== plan.ownerUserId ||
          finalArchive.ownerArchive.archiveId !== plan.archiveId) {
        throw new Error("owner-archive-final-verification-failed");
      }
      const targetVerifiedEvent = await appendPersistentMigrationLifecycleEvent(
        factory, lifecycleIdentity, "target-verified", migrationApi
      );
      if (!targetVerifiedEvent.ok) throw new Error(targetVerifiedEvent.code);
      return {
        ok: true, code: "indexeddb-targets-copied-and-verified",
        ownerUserId: plan.ownerUserId, archiveId: plan.archiveId,
        databases: results, createsTargets: true,
        deletesLegacyData: false, rollbackDeletesTargets: false
      };
    } catch (error) {
      let lifecycleRecoveryError = null;
      if (lifecycleIdentity && lifecycleStarted) {
        try {
          const lifecycle = await readPersistentMigrationLifecycle(factory, lifecycleIdentity, migrationApi);
          if (lifecycle.ok && lifecycle.validation.state !== "committed" &&
              lifecycle.validation.state !== "recovery-required") {
            const recovery = await appendPersistentMigrationLifecycleEvent(
              factory, lifecycleIdentity, "recovery-required", migrationApi
            );
            if (!recovery.ok) lifecycleRecoveryError = recovery.code;
          }
        } catch (journalError) {
          lifecycleRecoveryError = String(journalError && journalError.message || journalError);
        }
      }
      if (activeJournalStep && journalIdentity) {
        try {
          const prior = await readPersistentJournal(factory, journalIdentity.ownerUserId, journalIdentity.archiveId, journalIdentity.attemptId, migrationApi);
          const state = prior.ok && prior.validation && prior.validation.stepStates
            ? prior.validation.stepStates[activeJournalStep] : null;
          if (state && state !== "new" && state !== "verified" && state !== "failed") {
            await appendMigrationEvent(factory, journalIdentity, migrationApi, activeJournalStep, "failed", {
              reasonCode: String(error && error.message || error).slice(0, 160)
            });
          }
        } catch (_) {}
      }
      for (const target of targets) {
        if (target.db) {
          try { target.db.close(); } catch (_) {}
          target.db = null;
        }
      }
      return {
        ok: false, code: "indexeddb-copy-recovery-required",
        reason: String(error && error.message || error),
        lifecycleRecoveryError,
        createdTargets: targets.map(target => target.targetName),
        manualReviewRequired: true,
        deletesLegacyData: false,
        rollbackDeletesTargets: false
      };
    }
  }


  const RESTORE_TARGETS = Object.freeze([
    Object.freeze({ sourceName: "myshift_auto_backups_v1", targetName: "myshift_sajat_restore_auto_backups_v1", storeName: "snapshots", recordKey: "backups" }),
    Object.freeze({ sourceName: "myshift_job_file_v1", targetName: "myshift_sajat_restore_job_file_v1", storeName: "files", recordKey: "jobFiles" })
  ]);

  async function restoreOwnerArchiveToIsolatedTargets(factory, input, migrationApi) {
    const settings = input || {};
    const ownerUserId = settings.ownerUserId;
    const archiveId = settings.archiveId;
    const migrationId = settings.migrationId;
    const provider = settings.getProtectionSnapshot;
    if (!factory || typeof factory.open !== "function" || typeof factory.databases !== "function" ||
        typeof provider !== "function" || typeof settings.readPersistedArchive !== "function" ||
        typeof settings.verifyPersistedArchive !== "function" ||
        typeof migrationId !== "string" || !migrationId.trim() ||
        !migrationApi || typeof migrationApi.validateMigrationLifecycleJournal !== "function" ||
        typeof migrationApi.compareRecords !== "function" ||
        typeof migrationApi.inspectRecordSet !== "function" ||
        typeof migrationApi.isComparisonSafeForMigration !== "function" ||
        typeof migrationApi.isSupportedLegacyStoreSchema !== "function" ||
        typeof migrationApi.readDatabaseRecords !== "function") {
      return { ok: false, code: "restore-engine-dependencies-missing", writesTargets: false };
    }
    const created = [];
    const lifecycleIdentity = { ownerUserId, archiveId, migrationId };
    let lifecycleStarted = false;
    try {
      if (typeof ownerUserId !== "string" || !ownerUserId.trim() ||
          typeof archiveId !== "string" || !archiveId.trim()) throw new Error("invalid-restore-owner-or-archive");
      const protection = await getStableProtection(provider, ownerUserId, settings.protectionGeneration);
      const stored = await settings.readPersistedArchive(ownerUserId, archiveId);
      if (!stored || stored.ok !== true || !stored.envelope) throw new Error("persisted-owner-archive-not-found");
      const envelope = stored.envelope;
      if (envelope.schemaVersion !== 1 || envelope.ownerUserId !== ownerUserId ||
          envelope.archiveId !== archiveId ||
          !Array.isArray(envelope.records && envelope.records.backups) ||
          !Array.isArray(envelope.records && envelope.records.jobFiles)) {
        throw new Error("restore-archive-owner-or-shape-mismatch");
      }
      const archiveVerification = await settings.verifyPersistedArchive(ownerUserId, archiveId, envelope);
      if (!archiveVerification || archiveVerification.ok !== true ||
          !archiveVerification.ownerArchive ||
          archiveVerification.ownerArchive.ownerUserId !== ownerUserId ||
          archiveVerification.ownerArchive.archiveId !== archiveId) {
        throw new Error("persisted-owner-archive-not-verified");
      }
      const recordsByTarget = RESTORE_TARGETS.map(target => ({
        target,
        records: envelope.records[target.recordKey],
        declared: envelope.sources && envelope.sources[target.recordKey]
      }));
      for (const item of recordsByTarget) {
        const summary = migrationApi.inspectRecordSet(item.records);
        const declared = item.declared;
        if (!summary.ok || !declared ||
            declared.databaseName !== item.target.sourceName ||
            declared.storeName !== item.target.storeName ||
            declared.recordCount !== summary.recordCount ||
            declared.uniqueIdCount !== summary.uniqueIdCount ||
            declared.blobCount !== summary.blobCount ||
            declared.blobBytes !== summary.blobBytes) {
          throw new Error("restore-archive-record-integrity-failed:" + item.target.recordKey);
        }
        item.sourceSha256 = await hashRecordSet(item.records);
      }
      const inventory = await factory.databases();
      const names = new Set((inventory || []).map(row => row && row.name).filter(Boolean));
      for (const item of recordsByTarget) {
        if (names.has(item.target.targetName)) {
          throw new Error("restore-target-must-be-empty:" + item.target.targetName);
        }
      }
      const lifecycle = await readPersistentMigrationLifecycle(factory, lifecycleIdentity, migrationApi);
      if (!lifecycle.ok || lifecycle.validation.state !== "target-verified") {
        throw new Error("restore-requires-matching-target-verified-lifecycle");
      }
      await getStableProtection(provider, ownerUserId, protection.generation);
      const results = [];
      for (const item of recordsByTarget) {
        await getStableProtection(provider, ownerUserId, protection.generation);
        lifecycleStarted = true;
        const target = await openNewTarget(factory, item.target.targetName,
          item.target.storeName, ownerUserId, archiveId, item.target.sourceName);
        created.push(target);
        await writeNewTarget(target, item.records, {
          ownerUserId, archiveId,
          sourceName: item.target.sourceName,
          targetName: item.target.targetName,
          migrationId,
          sourceSha256: item.sourceSha256
        });
        target.db.close();
        target.db = null;
        const meta = await readTargetMeta(factory, item.target.targetName);
        if (!meta || meta.ownerUserId !== ownerUserId || meta.archiveId !== archiveId ||
            meta.sourceName !== item.target.sourceName || meta.targetName !== item.target.targetName ||
            meta.migrationId !== migrationId ||
            meta.sourceSha256 !== item.sourceSha256 || meta.recordCount !== item.records.length) {
          throw new Error("restore-target-metadata-readback-failed:" + item.target.targetName);
        }
        const copied = await migrationApi.readDatabaseRecords(factory, item.target.targetName, item.target.storeName);
        const comparison = await migrationApi.compareRecords(item.records, copied.records);
        const summary = migrationApi.inspectRecordSet(copied.records);
        const targetSha256 = await hashRecordSet(copied.records);
        const targetNames = new Set(copied.storeNames || []);
        if (copied.databaseVersion !== 1 ||
            !targetNames.has(item.target.storeName) || !targetNames.has(META_STORE) ||
            targetNames.size !== 2 ||
            !migrationApi.isSupportedLegacyStoreSchema(item.target.sourceName, item.target.storeName, copied.storeSchema) ||
            !migrationApi.isComparisonSafeForMigration(comparison) || !summary.ok ||
            summary.recordCount !== item.records.length ||
            summary.blobCount !== item.declared.blobCount ||
            summary.blobBytes !== item.declared.blobBytes ||
            targetSha256 !== item.sourceSha256) {
          throw new Error("restore-target-content-verification-failed:" + item.target.targetName);
        }
        await getStableProtection(provider, ownerUserId, protection.generation);
        results.push({
          targetName: item.target.targetName, storeName: item.target.storeName,
          status: "restore-verified", recordCount: summary.recordCount,
          blobCount: summary.blobCount, blobBytes: summary.blobBytes
        });
      }
      const finalArchive = await settings.verifyPersistedArchive(ownerUserId, archiveId, envelope);
      if (!finalArchive || finalArchive.ok !== true ||
          !finalArchive.ownerArchive ||
          finalArchive.ownerArchive.ownerUserId !== ownerUserId ||
          finalArchive.ownerArchive.archiveId !== archiveId) {
        throw new Error("restore-source-archive-final-verification-failed");
      }
      await getStableProtection(provider, ownerUserId, protection.generation);
      const restoreVerified = await appendPersistentMigrationLifecycleEvent(
        factory, lifecycleIdentity, "restore-verified", migrationApi
      );
      if (!restoreVerified.ok) throw new Error(restoreVerified.code);
      const committed = await appendPersistentMigrationLifecycleEvent(
        factory, lifecycleIdentity, "committed", migrationApi
      );
      if (!committed.ok) throw new Error(committed.code);
      return {
        ok: true, code: "owner-archive-restored-and-verified",
        ownerUserId, archiveId, targets: results,
        sourceArchivePreserved: true, legacySourcesModified: false
      };
    } catch (error) {
      let lifecycleRecoveryError = null;
      if (lifecycleStarted) {
        try {
          const currentLifecycle = await readPersistentMigrationLifecycle(factory, lifecycleIdentity, migrationApi);
          if (currentLifecycle.ok && currentLifecycle.validation.state !== "committed" &&
              currentLifecycle.validation.state !== "recovery-required") {
            const recovery = await appendPersistentMigrationLifecycleEvent(
              factory, lifecycleIdentity, "recovery-required", migrationApi
            );
            if (!recovery.ok) lifecycleRecoveryError = recovery.code;
          }
        } catch (journalError) {
          lifecycleRecoveryError = String(journalError && journalError.message || journalError);
        }
      }
      for (const target of created) {
        if (target.db) {
          try { target.db.close(); } catch (_) {}
          target.db = null;
        }
      }
      return {
        ok: false, code: "owner-archive-restore-recovery-required",
        reason: String(error && error.message || error),
        lifecycleRecoveryError,
        createdTargets: created.map(target => target.targetName),
        manualReviewRequired: true,
        sourceArchivePreserved: true,
        automaticTargetDeletion: false
      };
    }
  }

  async function inspectPersistentMigrationJournal(factory, ownerUserId, archiveId, attemptId, migrationApi) {
    return readPersistentJournal(factory, ownerUserId, archiveId, attemptId, migrationApi);
  }

  function lifecycleJournalKey(ownerUserId, archiveId, migrationId) {
    return "lifecycle:" + journalKey(ownerUserId, archiveId, migrationId);
  }

  async function readPersistentMigrationLifecycle(factory, identity, migrationApi) {
    if (!identity || typeof identity.ownerUserId !== "string" ||
        typeof identity.archiveId !== "string" || typeof identity.migrationId !== "string" ||
        !migrationApi || typeof migrationApi.validateMigrationLifecycleJournal !== "function") {
      return { ok: false, code: "migration-lifecycle-read-dependencies-missing", readOnly: true };
    }
    const db = await openJournalDatabase(factory);
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(JOURNAL_STORE, "readonly");
        const request = tx.objectStore(JOURNAL_STORE).get(
          lifecycleJournalKey(identity.ownerUserId, identity.archiveId, identity.migrationId)
        );
        let record = null;
        request.onsuccess = () => { record = request.result || null; };
        request.onerror = () => reject(request.error || new Error("migration-lifecycle-read-failed"));
        tx.oncomplete = () => {
          if (!record) return resolve({ ok: false, code: "migration-lifecycle-not-found", readOnly: true });
          if (record.ownerUserId !== identity.ownerUserId ||
              record.archiveId !== identity.archiveId ||
              record.migrationId !== identity.migrationId) {
            return resolve({ ok: false, code: "migration-lifecycle-identity-mismatch", readOnly: true });
          }
          const validation = migrationApi.validateMigrationLifecycleJournal(record.journal);
          if (!validation || validation.ok !== true) {
            return resolve({ ok: false, code: "migration-lifecycle-journal-invalid", validation, readOnly: true });
          }
          resolve({ ok: true, record, validation, readOnly: true });
        };
        tx.onabort = () => reject(tx.error || new Error("migration-lifecycle-read-aborted"));
      });
    } finally { db.close(); }
  }

  async function appendPersistentMigrationLifecycleEvent(factory, identity, state, migrationApi) {
    if (!identity || typeof identity.ownerUserId !== "string" || !identity.ownerUserId.trim() ||
        typeof identity.archiveId !== "string" || !identity.archiveId.trim() ||
        typeof identity.migrationId !== "string" || !identity.migrationId.trim() ||
        typeof state !== "string" ||
        !migrationApi || typeof migrationApi.validateMigrationLifecycleJournal !== "function") {
      return { ok: false, code: "migration-lifecycle-append-dependencies-missing" };
    }
    const db = await openJournalDatabase(factory);
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(JOURNAL_STORE, "readwrite");
        const store = tx.objectStore(JOURNAL_STORE);
        const key = lifecycleJournalKey(identity.ownerUserId, identity.archiveId, identity.migrationId);
        let outcome = null;
        tx.oncomplete = () => resolve(outcome || { ok: false, code: "migration-lifecycle-empty-commit" });
        tx.onabort = () => resolve(outcome || { ok: false, code: "migration-lifecycle-transaction-aborted" });
        tx.onerror = () => reject(tx.error || new Error("migration-lifecycle-transaction-failed"));
        if (!store || typeof store.getAll !== "function") {
          outcome = { ok: false, code: "migration-lifecycle-identity-scan-unavailable" };
          try { tx.abort(); } catch (_) {}
          return;
        }
        const scan = store.getAll();
        scan.onerror = () => {
          outcome = { ok: false, code: "migration-lifecycle-identity-scan-failed" };
          try { tx.abort(); } catch (_) {}
        };
        scan.onsuccess = () => {
          if (!Array.isArray(scan.result)) {
            outcome = { ok: false, code: "migration-lifecycle-identity-scan-invalid" };
            try { tx.abort(); } catch (_) {}
            return;
          }
          const rebound = scan.result.find(record =>
            record && record.key && String(record.key).startsWith("lifecycle:") &&
            record.migrationId === identity.migrationId &&
            (record.ownerUserId !== identity.ownerUserId || record.archiveId !== identity.archiveId)
          );
          if (rebound) {
            outcome = { ok: false, code: "migration-lifecycle-identity-conflict" };
            try { tx.abort(); } catch (_) {}
            return;
          }
          const request = store.get(key);
          request.onerror = () => {
            outcome = { ok: false, code: "migration-lifecycle-read-failed" };
            try { tx.abort(); } catch (_) {}
          };
          request.onsuccess = () => {
            const existing = request.result || null;
            if (existing && (existing.ownerUserId !== identity.ownerUserId ||
                existing.archiveId !== identity.archiveId ||
                existing.migrationId !== identity.migrationId)) {
              outcome = { ok: false, code: "migration-lifecycle-identity-conflict" };
              try { tx.abort(); } catch (_) {}
              return;
            }
            const journal = existing ? existing.journal : {
              schemaVersion: 1, migrationId: identity.migrationId,
              ownerUserId: identity.ownerUserId, archiveId: identity.archiveId, events: []
            };
            const sequence = journal.events.length + 1;
            const event = {
              sequence,
              eventId: identity.migrationId + ":lifecycle:" + sequence,
              migrationId: identity.migrationId,
              ownerUserId: identity.ownerUserId,
              archiveId: identity.archiveId,
              state,
              timestamp: new Date().toISOString()
            };
            const next = Object.assign({}, journal, { events: journal.events.concat([event]) });
            const validation = migrationApi.validateMigrationLifecycleJournal(next);
            if (!validation || validation.ok !== true) {
              outcome = { ok: false, code: "migration-lifecycle-transition-rejected", validation };
              try { tx.abort(); } catch (_) {}
              return;
            }
            const record = { key, ownerUserId: identity.ownerUserId,
              archiveId: identity.archiveId, migrationId: identity.migrationId,
              updatedAt: new Date().toISOString(), journal: next };
            const put = store.put(record);
            put.onsuccess = () => { outcome = { ok: true, record, validation }; };
            put.onerror = () => {
              outcome = { ok: false, code: "migration-lifecycle-write-failed" };
              try { tx.abort(); } catch (_) {}
            };
          };
        };
      });
    } finally { db.close(); }
  }

  async function inspectPersistentMigrationRecovery(factory, input, migrationApi) {
    if (!factory || typeof factory.open !== "function" || typeof factory.databases !== "function" ||
        !input || typeof input.ownerUserId !== "string" || !input.ownerUserId.trim() ||
        typeof input.archiveId !== "string" || !input.archiveId.trim() ||
        typeof input.previousAttemptId !== "string" || !input.previousAttemptId.trim() ||
        typeof input.nextAttemptId !== "string" || !input.nextAttemptId.trim() ||
        input.previousAttemptId === input.nextAttemptId ||
        typeof input.migrationId !== "string" || !input.migrationId.trim() ||
        !input.previousPreflight || !input.currentPreflight ||
        !input.currentTargets || typeof input.currentTargets !== "object" ||
        !Object.prototype.hasOwnProperty.call(input.currentTargets, "backups") ||
        !Object.prototype.hasOwnProperty.call(input.currentTargets, "jobFiles") ||
        !input.currentTargets.backups || typeof input.currentTargets.backups.exists !== "boolean" ||
        !input.currentTargets.jobFiles || typeof input.currentTargets.jobFiles.exists !== "boolean" ||
        !migrationApi ||
        typeof migrationApi.validateMigrationJournalTransitions !== "function" ||
        typeof migrationApi.classifyMigrationRecoveryAttempt !== "function" ||
        typeof migrationApi.isMigrationPreflightRevalidated !== "function") {
      return { ok: false, code: "migration-recovery-inspection-input-invalid", readOnly: true };
    }
    try {
      // Do not trust a caller-provided "missing" flag without checking the actual
      // origin-wide IndexedDB inventory at the moment recovery is inspected.
      let databaseInventory;
      try {
        databaseInventory = await factory.databases();
      } catch (inventoryError) {
        return {
          ok: false, code: "recovery-target-inventory-unavailable",
          reason: String(inventoryError && inventoryError.message || inventoryError),
          readOnly: true, createsTargets: false, writesJournal: false, deletesLegacyData: false
        };
      }
      if (!Array.isArray(databaseInventory)) {
        return { ok: false, code: "recovery-target-inventory-unavailable", readOnly: true, createsTargets: false, writesJournal: false, deletesLegacyData: false };
      }
      const existingNames = new Set(databaseInventory.map(row => row && row.name).filter(Boolean));
      const expectedOwnerTargets = expectedForOwner(input.ownerUserId);
      const actualTargets = {
        backups: existingNames.has(expectedOwnerTargets[0].targetName),
        jobFiles: existingNames.has(expectedOwnerTargets[1].targetName)
      };
      if (actualTargets.backups !== input.currentTargets.backups.exists ||
          actualTargets.jobFiles !== input.currentTargets.jobFiles.exists) {
        return {
          ok: false, code: "recovery-target-inventory-stale-or-mismatched",
          classification: "fresh-recovery-inspection-required",
          actualTargets, reportedTargets: {
            backups: input.currentTargets.backups.exists,
            jobFiles: input.currentTargets.jobFiles.exists
          },
          restartFromEmptyAllowed: false, manualReviewRequired: true,
          readOnly: true, createsTargets: false, writesJournal: false, deletesLegacyData: false
        };
      }
      const previous = await readPersistentJournal(
        factory, input.ownerUserId, input.archiveId, input.previousAttemptId, migrationApi
      );
      if (!previous.ok) {
        return { ok: false, code: "previous-migration-journal-not-verified", previous, readOnly: true };
      }
      if (previous.record.migrationId !== input.migrationId ||
          previous.record.context.ownerUserId !== input.ownerUserId ||
          previous.record.context.archiveId !== input.archiveId) {
        return { ok: false, code: "previous-migration-identity-mismatch", readOnly: true };
      }
      if (!migrationApi.isMigrationPreflightRevalidated(input.previousPreflight, input.currentPreflight)) {
        return {
          ok: false, code: "fresh-migration-preflight-required",
          classification: "fresh-preflight-required",
          readOnly: true, createsTargets: false, writesJournal: false, deletesLegacyData: false
        };
      }
      const next = await readPersistentJournal(
        factory, input.ownerUserId, input.archiveId, input.nextAttemptId, migrationApi
      );
      if (next.ok) {
        return { ok: false, code: "new-migration-attempt-already-exists", next, readOnly: true };
      }
      if (next.code !== "migration-journal-not-found") {
        return { ok: false, code: "new-migration-journal-cannot-be-inspected", next, readOnly: true };
      }
      const currentJournal = {
        schemaVersion: 1,
        attemptId: input.nextAttemptId,
        events: []
      };
      let verifiedRecoveryTargets = input.currentTargets;
      let recoveryPreflight = input.currentPreflight;
      if (actualTargets.backups || actualTargets.jobFiles) {
        // Existing target databases must be inspected from IndexedDB itself.
        // Caller-supplied counts/comparison reports are not proof of target contents.
        if (typeof migrationApi.inspectExistingMigrationTargets !== "function") {
          return {
            ok: false, code: "recovery-target-content-inspection-unavailable",
            classification: "fresh-recovery-inspection-required",
            restartFromEmptyAllowed: false, manualReviewRequired: true,
            readOnly: true, createsTargets: false, writesJournal: false, deletesLegacyData: false
          };
        }
        const targetReport = await migrationApi.inspectExistingMigrationTargets(factory, {
          ownerUserId: input.ownerUserId,
          archiveId: input.archiveId,
          migrationId: input.migrationId
        }, hashRecordSet);
        if (!targetReport || targetReport.readOnly !== true ||
            targetReport.ready !== true || !Array.isArray(targetReport.databases) ||
            targetReport.databases.length !== 2) {
          return {
            ok: false, code: "recovery-target-content-inspection-invalid",
            restartFromEmptyAllowed: false, manualReviewRequired: true,
            readOnly: true, createsTargets: false, writesJournal: false, deletesLegacyData: false
          };
        }
        const expectedTargets = expectedForOwner(input.ownerUserId).map((row, index) => ({
          step: index === 0 ? "backups" : "jobFiles",
          sourceName: row.sourceName,
          targetName: row.targetName,
          storeName: row.storeName
        }));
        const inspected = {};
        const inspectedComparisons = {};
        for (const expected of expectedTargets) {
          const entry = targetReport.databases.find(item =>
            item && item.sourceName === expected.sourceName &&
            item.targetName === expected.targetName && item.storeName === expected.storeName
          );
          if (!entry || entry.status !== "target-exact-match" ||
              !Number.isSafeInteger(entry.recordCount) || entry.recordCount < 0 ||
              entry.uniqueIdCount !== entry.recordCount || entry.missingIdCount !== 0 ||
              !Array.isArray(entry.duplicateIds) || entry.duplicateIds.length !== 0 ||
              !Number.isSafeInteger(entry.blobCount) || entry.blobCount < 0 ||
              !Number.isSafeInteger(entry.blobBytes) || entry.blobBytes < 0 ||
              !entry.comparison || entry.comparison.ok !== true ||
              !Number.isSafeInteger(entry.comparison.sourceCount) ||
              !Number.isSafeInteger(entry.comparison.targetCount) ||
              entry.comparison.sourceCount !== entry.comparison.targetCount ||
              entry.comparison.sourceCount !== entry.recordCount ||
              !Array.isArray(entry.comparison.missingIds) || entry.comparison.missingIds.length !== 0 ||
              !Array.isArray(entry.comparison.mismatchedIds) || entry.comparison.mismatchedIds.length !== 0 ||
              !Array.isArray(entry.comparison.extraIds) || entry.comparison.extraIds.length !== 0) {
            return {
              ok: false, code: "recovery-target-content-review-required",
              classification: "manual-recovery-review-required",
              targetStatus: entry && entry.status || "target-inspection-missing",
              restartFromEmptyAllowed: false, manualReviewRequired: true,
              readOnly: true, createsTargets: false, writesJournal: false, deletesLegacyData: false
            };
          }
          // Bind the live target to the exact source and target hashes recorded
          // by the previous attempt. A fresh source/target match alone cannot
          // prove that this is the same completed migration.
          const journalSnapshot = (previous.record.context.sourceSnapshots || []).find(item =>
            item && item.sourceName === expected.sourceName &&
            item.targetName === expected.targetName && item.storeName === expected.storeName
          );
          const verificationEvents = (previous.record.journal.events || []).filter(event =>
            event && event.step === expected.step && event.type === "verification-finished"
          );
          const journalVerification = verificationEvents.length === 1 ? verificationEvents[0] : null;
          const validJournalHashBinding = Boolean(journalSnapshot &&
            typeof journalSnapshot.sha256 === "string" &&
            /^[a-f0-9]{64}$/.test(journalSnapshot.sha256) &&
            journalVerification && journalVerification.verified === true &&
            journalVerification.sourceSha256 === journalSnapshot.sha256 &&
            journalVerification.targetSha256 === journalSnapshot.sha256 &&
            entry.targetMetadata &&
            entry.targetMetadata.sourceSha256 === journalSnapshot.sha256 &&
            entry.targetMetadata.sourceSha256MatchesCurrentSource === true);
          if (!validJournalHashBinding) {
            return {
              ok: false, code: "recovery-target-journal-hash-binding-review-required",
              classification: "manual-recovery-review-required",
              targetStatus: "target-journal-hash-binding-mismatch",
              restartFromEmptyAllowed: false, manualReviewRequired: true,
              readOnly: true, createsTargets: false, writesJournal: false, deletesLegacyData: false
            };
          }
          inspectedComparisons[expected.step] = {
            ok: true, incomplete: false, status: "complete",
            sourceCount: entry.comparison.sourceCount,
            targetCount: entry.comparison.targetCount,
            missingIds: entry.comparison.missingIds,
            mismatchedIds: entry.comparison.mismatchedIds,
            extraIds: entry.comparison.extraIds
          };
          inspected[expected.step] = {
            exists: true, inspected: true,
            recordCount: entry.recordCount, uniqueIdCount: entry.uniqueIdCount,
            missingIdCount: entry.missingIdCount, duplicateIds: entry.duplicateIds,
            blobCount: entry.blobCount, blobBytes: entry.blobBytes
          };
        }
        verifiedRecoveryTargets = inspected;
        recoveryPreflight = {
          ...input.currentPreflight,
          comparisons: {
            backups: inspectedComparisons.backups,
            jobFiles: inspectedComparisons.jobFiles
          }
        };
      }
      const classification = migrationApi.classifyMigrationRecoveryAttempt({
        previousJournal: previous.record.journal,
        currentJournal,
        previousPreflight: input.previousPreflight,
        currentPreflight: recoveryPreflight,
        currentTargets: verifiedRecoveryTargets
      });
      const canRestartFromEmpty = classification === "safe-to-restart-from-empty" &&
        actualTargets.backups === false &&
        actualTargets.jobFiles === false;
      return {
        ok: true,
        code: canRestartFromEmpty ? "recovery-safe-to-restart-from-empty" : "recovery-manual-review-required",
        ownerUserId: input.ownerUserId,
        archiveId: input.archiveId,
        migrationId: input.migrationId,
        previousAttemptId: input.previousAttemptId,
        nextAttemptId: input.nextAttemptId,
        previousMigrationId: previous.record.migrationId,
        classification,
        // This inspector never resumes an existing target. It can only authorize a
        // brand-new attempt when both target databases are proven absent.
        resumeAllowed: false,
        restartFromEmptyAllowed: canRestartFromEmpty,
        manualReviewRequired: !canRestartFromEmpty,
        previousJournalValidation: previous.validation,
        currentAttemptJournalEmpty: true,
        readOnly: true,
        createsTargets: false,
        writesJournal: false,
        deletesLegacyData: false
      };
    } catch (error) {
      return {
        ok: false,
        code: "persistent-migration-recovery-inspection-failed",
        reason: String(error && error.message || error),
        readOnly: true,
        createsTargets: false,
        writesJournal: false,
        deletesLegacyData: false
      };
    }
  }

  global.MYSHIFT_INDEXEDDB_COPY_ENGINE = Object.freeze({
    copyIndexedDBTargets,
    restoreOwnerArchiveToIsolatedTargets,
    inspectPersistentMigrationJournal,
    inspectPersistentMigrationRecovery,
    readPersistentMigrationLifecycle,
    appendPersistentMigrationLifecycleEvent,
    appendPersistentMigrationJournalEvent: appendPersistentJournalEvent,
    hashRecordSet
  });
})(typeof window !== "undefined" ? window : globalThis);
