/* MYSHIFT SAJÁT – explicit IndexedDB target copy engine.
 * Not loaded by the app. Requires a reviewed readonly copy plan and owner-bound
 * protection provider. Never deletes legacy data or overwrites target records.
 */
(function (global) {
  "use strict";

  const EXPECTED = Object.freeze([
    Object.freeze({ sourceName: "myshift_auto_backups_v1", targetName: "myshift_sajat_auto_backups_v1", storeName: "snapshots" }),
    Object.freeze({ sourceName: "myshift_job_file_v1", targetName: "myshift_sajat_job_file_v1", storeName: "files" })
  ]);
  const META_STORE = "__myshift_migration_meta";
  const META_ID = "owner-bound-copy-v1";

  function validProtection(snapshot, ownerUserId, generation) {
    return Boolean(snapshot && snapshot.status === "quiesced" &&
      snapshot.pendingWrites === 0 && snapshot.pendingRetries === 0 &&
      snapshot.pendingPulls === 0 && snapshot.sessionUserId === ownerUserId &&
      snapshot.ownerUserId === ownerUserId &&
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
    for (let i = 0; i < EXPECTED.length; i += 1) {
      const expected = EXPECTED[i];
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
        resolve({ db, ownerUserId, archiveId, sourceName, storeName });
      };
    });
  }

  async function writeNewTarget(target, records, metadata) {
    const db = target.db;
    return new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction([target.storeName, META_STORE], "readwrite");
        const store = tx.objectStore(target.storeName);
        for (const record of records) store.add(record);
        tx.objectStore(META_STORE).add({
          id: META_ID,
          schemaVersion: 1,
          ownerUserId: metadata.ownerUserId,
          archiveId: metadata.archiveId,
          sourceName: metadata.sourceName,
          targetName: metadata.targetName,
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
        typeof settings.verifyPersistedArchive !== "function") {
      return { ok: false, code: "copy-engine-dependencies-missing", createsTargets: false, deletesLegacyData: false };
    }

    let targets = [];
    try {
      validatePlan(plan);
      await getStableProtection(provider, plan.ownerUserId, plan.protectionGeneration);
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

      const results = [];
      for (const row of plan.databases) {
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

        const target = await openNewTarget(factory, row.targetName, row.storeName,
          plan.ownerUserId, plan.archiveId, row.sourceName);
        targets.push(target);
        await getStableProtection(provider, plan.ownerUserId, plan.protectionGeneration);
        await writeNewTarget(target, source.records, {
          ownerUserId: plan.ownerUserId,
          archiveId: plan.archiveId,
          sourceName: row.sourceName,
          targetName: row.targetName
        });
        target.db.close();
        target.db = null;

        const meta = await readTargetMeta(factory, row.targetName);
        if (!meta || meta.ownerUserId !== plan.ownerUserId ||
            meta.archiveId !== plan.archiveId || meta.sourceName !== row.sourceName ||
            meta.targetName !== row.targetName || meta.recordCount !== row.recordCount) {
          throw new Error("target-owner-metadata-readback-failed:" + row.targetName);
        }
        const copied = await migrationApi.readDatabaseRecords(factory, row.targetName, row.storeName);
        const comparison = await migrationApi.compareRecords(source.records, copied.records);
        const targetSummary = migrationApi.inspectRecordSet(copied.records);
        const targetNames = new Set(copied.storeNames || []);
        if (copied.databaseVersion !== 1 ||
            !targetNames.has(row.storeName) || !targetNames.has(META_STORE) ||
            targetNames.size !== 2 ||
            !migrationApi.isSupportedLegacyStoreSchema(row.sourceName, row.storeName, copied.storeSchema) ||
            !migrationApi.isComparisonSafeForMigration(comparison) || !targetSummary.ok ||
            targetSummary.recordCount !== row.recordCount ||
            targetSummary.blobCount !== row.blobCount ||
            targetSummary.blobBytes !== row.blobBytes) {
          throw new Error("target-content-verification-failed:" + row.targetName);
        }
        await getStableProtection(provider, plan.ownerUserId, plan.protectionGeneration);
        results.push({
          sourceName: row.sourceName, targetName: row.targetName,
          storeName: row.storeName, status: "verified",
          recordCount: targetSummary.recordCount,
          blobCount: targetSummary.blobCount, blobBytes: targetSummary.blobBytes
        });
      }

      const finalArchive = await settings.verifyPersistedArchive(plan.ownerUserId, plan.archiveId);
      await getStableProtection(provider, plan.ownerUserId, plan.protectionGeneration);
      if (!finalArchive || finalArchive.ok !== true) throw new Error("owner-archive-final-verification-failed");
      return {
        ok: true, code: "indexeddb-targets-copied-and-verified",
        ownerUserId: plan.ownerUserId, archiveId: plan.archiveId,
        databases: results, createsTargets: true,
        deletesLegacyData: false, rollbackDeletesTargets: false
      };
    } catch (error) {
      for (const target of targets) {
        if (target.db) {
          try { target.db.close(); } catch (_) {}
          target.db = null;
        }
      }
      return {
        ok: false, code: "indexeddb-copy-recovery-required",
        reason: String(error && error.message || error),
        createdTargets: targets.map(target => target.db ? target.db.name : target.sourceName),
        manualReviewRequired: true,
        deletesLegacyData: false,
        rollbackDeletesTargets: false
      };
    }
  }

  global.MYSHIFT_INDEXEDDB_COPY_ENGINE = Object.freeze({ copyIndexedDBTargets });
})(typeof window !== "undefined" ? window : globalThis);
