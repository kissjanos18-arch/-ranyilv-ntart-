/* Read-only IndexedDB inventory and record comparison helpers. No DB is opened here. */
(function (global) {
  "use strict";
  const expected = [
    { name: "myshift_auto_backups_v1", target: "myshift_sajat_auto_backups_v1", store: "snapshots" },
    { name: "myshift_job_file_v1", target: "myshift_sajat_job_file_v1", store: "files" }
  ];
  function ownerScopedTargetName(prefix, ownerUserId) {
    if (typeof ownerUserId !== "string" || !ownerUserId.trim()) return null;
    return prefix + encodeURIComponent(ownerUserId);
  }
  function expectedForOwner(ownerUserId) {
    if (typeof ownerUserId !== "string" || !ownerUserId.trim()) return expected;
    return [
      { name: "myshift_auto_backups_v1", target: ownerScopedTargetName("myshift_sajat_auto_backups_v1:", ownerUserId), store: "snapshots" },
      { name: "myshift_job_file_v1", target: ownerScopedTargetName("myshift_sajat_job_file_v1:", ownerUserId), store: "files" }
    ];
  }

  function validateLegacySourceOwnership(ownerUserId, backupRecords, jobFileOwnerMarker) {
    if (typeof ownerUserId !== "string" || !ownerUserId.trim() ||
        !Array.isArray(backupRecords) || typeof jobFileOwnerMarker !== "string") {
      return { ok: false, code: "legacy-source-ownership-input-invalid", readOnly: true };
    }
    if (jobFileOwnerMarker !== ownerUserId) {
      return { ok: false, code: "legacy-job-file-owner-mismatch", readOnly: true };
    }
    let unboundBackupRecords = 0;
    let foreignBackupRecords = 0;
    for (const record of backupRecords) {
      if (!record || typeof record.ownerId !== "string" || !record.ownerId.trim()) {
        unboundBackupRecords += 1;
      } else if (record.ownerId !== ownerUserId) {
        foreignBackupRecords += 1;
      }
    }
    if (unboundBackupRecords || foreignBackupRecords) {
      return {
        ok: false,
        code: unboundBackupRecords ? "legacy-backup-owner-unverified" : "legacy-backup-owner-mismatch",
        unboundBackupRecords,
        foreignBackupRecords,
        readOnly: true
      };
    }
    return {
      ok: true,
      code: "legacy-indexeddb-source-ownership-verified",
      ownerUserId,
      backupRecordCount: backupRecords.length,
      readOnly: true
    };
  }

  async function inspectIndexedDB(factory, ownerUserId) {
    const expectedDatabases = expectedForOwner(ownerUserId);
    if (!factory || typeof factory.databases !== "function") {
      return { supported: false, readOnly: true, databases: [], reason: "A böngésző nem támogatja az adatbázislista biztonságos lekérdezését." };
    }
    let list;
    try {
      list = await factory.databases();
    } catch (error) {
      return {
        supported: false,
        readOnly: true,
        databases: [],
        reason: error && error.message
          ? "Az IndexedDB-adatbázislista nem kérdezhető le: " + error.message
          : "Az IndexedDB-adatbázislista nem kérdezhető le."
      };
    }
    const byName = new Map((list || []).filter(item => item && typeof item.name === "string").map(item => [item.name, item]));
    return {
      supported: true,
      readOnly: true,
      ownerUserId: typeof ownerUserId === "string" ? ownerUserId : null,
      databases: expectedDatabases.map(item => {
        const source = byName.get(item.name);
        const target = byName.get(item.target);
        return {
          sourceName: item.name, targetName: item.target, storeName: item.store,
          sourceExists: Boolean(source), sourceVersion: source ? source.version : null,
          targetExists: Boolean(target), targetVersion: target ? target.version : null,
          status: !source ? "source-missing" : target ? "target-exists-review-required" : "ready-for-inspection"
        };
      })
    };
  }


  async function readDatabaseRecords(factory, databaseName, storeName) {
    if (!factory || typeof factory.databases !== "function" || typeof factory.open !== "function") {
      throw new Error("A böngésző nem támogatja a biztonságos IndexedDB-olvasást.");
    }
    if (typeof databaseName !== "string" || !databaseName || typeof storeName !== "string" || !storeName) {
      throw new TypeError("Érvényes adatbázis- és tárnév szükséges.");
    }

    const knownDatabases = await factory.databases();
    const known = (knownDatabases || []).find(item => item && item.name === databaseName);
    if (!known) throw new Error("A forrás IndexedDB-adatbázis nem létezik; megnyitása létrehozhatná, ezért a művelet leállt.");

    const db = await new Promise((resolve, reject) => {
      let request;
      let settled = false;
      const fail = error => {
        if (settled) return;
        settled = true;
        reject(error);
      };
      try { request = factory.open(databaseName); }
      catch (error) { fail(error); return; }
      request.onupgradeneeded = event => {
        try {
          event.target.transaction.abort();
        } catch (_) {}
        fail(new Error("Az adatbázis megnyitása verziófrissítést igényelne; a művelet biztonsági okból megszakadt."));
      };
      request.onerror = () => fail(request.error || new Error("Az IndexedDB-adatbázis nem nyitható meg."));
      request.onsuccess = () => {
        const openedDatabase = request.result;
        if (settled) {
          // A késői success esemény nem hagyhat nyitva kapcsolatot egy már elutasított kérés után.
          openedDatabase.close();
          return;
        }
        settled = true;
        resolve(openedDatabase);
      };
    });

    db.onversionchange = () => db.close();
    const storeNames = Array.from(db.objectStoreNames || []);
    if (!storeNames.includes(storeName)) {
      db.close();
      throw new Error("A kért object store nem található: " + storeName);
    }

    try {
      return await new Promise((resolve, reject) => {
        let transaction;
        let records;
        let settled = false;
        const fail = error => {
          if (settled) return;
          settled = true;
          reject(error || new Error("Az IndexedDB olvasása sikertelen."));
        };
        try {
          transaction = db.transaction(storeName, "readonly");
          const store = transaction.objectStore(storeName);
          const indexNames = Array.from(store.indexNames || []);
          const storeSchema = {
            keyPath: store.keyPath === undefined ? null : store.keyPath,
            autoIncrement: store.autoIncrement === true,
            indexes: indexNames.map(name => {
              const index = store.index(name);
              return {
                name,
                keyPath: index.keyPath,
                unique: index.unique === true,
                multiEntry: index.multiEntry === true
              };
            })
          };
          const request = store.getAll();
          request.onsuccess = () => { records = request.result || []; };
          request.onerror = () => fail(request.error);
          transaction.oncomplete = () => {
            if (settled) return;
            settled = true;
            resolve({
              databaseName,
              databaseVersion: db.version,
              storeName,
              storeNames,
              storeSchema,
              readOnly: true,
              records
            });
          };
          transaction.onerror = () => fail(transaction.error);
          transaction.onabort = () => fail(transaction.error || new Error("Az IndexedDB olvasási tranzakció megszakadt."));
        } catch (error) {
          fail(error);
        }
      });
    } finally {
      db.close();
    }
  }

  async function inspectMigrationReadiness(factory, ownerUserId) {
    const inventory = await inspectIndexedDB(factory, ownerUserId);
    const report = {
      supported: inventory.supported,
      ownerUserId: inventory.ownerUserId,
      readOnly: true,
      ready: inventory.supported,
      databases: []
    };
    if (!inventory.supported) {
      report.ready = false;
      report.databases = inventory.databases;
      return report;
    }

    for (const item of inventory.databases) {
      const entry = {
        sourceName: item.sourceName,
        targetName: item.targetName,
        storeName: item.storeName,
        sourceExists: item.sourceExists,
        targetExists: item.targetExists,
        sourceVersion: item.sourceVersion,
        targetVersion: item.targetVersion,
        status: item.status,
        recordCount: null,
        uniqueIdCount: null,
        missingIdCount: null,
        duplicateIds: [],
        blobCount: null,
        blobBytes: null
      };
      if (!item.sourceExists || item.targetExists) {
        report.ready = false;
        report.databases.push(entry);
        continue;
      }
      try {
        const result = await readDatabaseRecords(factory, item.sourceName, item.storeName);
        const summary = inspectRecordSet(result.records);
        Object.assign(entry, {
          sourceVersion: result.databaseVersion,
          recordCount: summary.recordCount,
          uniqueIdCount: summary.uniqueIdCount,
          missingIdCount: summary.missingIdCount,
          duplicateIds: summary.duplicateIds,
          blobCount: summary.blobCount,
          blobBytes: summary.blobBytes,
          status: summary.ok ? "inspected-ready" : "record-integrity-review-required"
        });
        if (!summary.ok) report.ready = false;
      } catch (error) {
        entry.status = "inspection-error";
        entry.error = error && error.message ? error.message : String(error);
        report.ready = false;
      }
      report.databases.push(entry);
    }
    return report;
  }

  async function inspectExistingMigrationTargets(factory, expectedIdentity, hashRecordSet) {
    const inventory = await inspectIndexedDB(factory, expectedIdentity && expectedIdentity.ownerUserId);
    const report = {
      supported: inventory.supported,
      ownerUserId: inventory.ownerUserId,
      readOnly: true,
      ready: inventory.supported,
      databases: [],
      createsDatabases: false,
      overwritesTargets: false
    };
    if (!inventory.supported) {
      report.ready = false;
      report.reason = inventory.reason;
      return report;
    }
    for (const item of inventory.databases) {
      const entry = {
        sourceName: item.sourceName,
        targetName: item.targetName,
        storeName: item.storeName,
        sourceExists: item.sourceExists,
        targetExists: item.targetExists,
        targetVersion: item.targetVersion,
        status: "inspection-required",
        recordCount: null,
        uniqueIdCount: null,
        missingIdCount: null,
        duplicateIds: [],
        blobCount: null,
        blobBytes: null,
        comparison: null
      };
      if (!item.sourceExists) {
        entry.status = "source-missing";
        report.ready = false;
        report.databases.push(entry);
        continue;
      }
      if (!item.targetExists) {
        entry.status = "target-missing";
        report.databases.push(entry);
        continue;
      }
      try {
        const requireMetadataIdentity = expectedIdentity !== undefined || hashRecordSet !== undefined;
        if (requireMetadataIdentity && (!expectedIdentity ||
            typeof expectedIdentity.ownerUserId !== "string" || !expectedIdentity.ownerUserId.trim() ||
            typeof expectedIdentity.archiveId !== "string" || !expectedIdentity.archiveId.trim() ||
            typeof expectedIdentity.migrationId !== "string" || !expectedIdentity.migrationId.trim() ||
            typeof hashRecordSet !== "function")) {
          entry.status = "target-meta-identity-unavailable";
          report.ready = false;
          report.databases.push(entry);
          continue;
        }
        const reads = await Promise.all([
          readDatabaseRecords(factory, item.sourceName, item.storeName),
          readDatabaseRecords(factory, item.targetName, item.storeName),
          ...(requireMetadataIdentity
            ? [readDatabaseRecords(factory, item.targetName, "__myshift_migration_meta")]
            : [])
        ]);
        const source = reads[0];
        const target = reads[1];
        const targetMeta = requireMetadataIdentity ? reads[2] : null;
        if (source.databaseVersion !== item.sourceVersion ||
            target.databaseVersion !== item.targetVersion) {
          entry.status = "version-changed-during-inspection";
          report.ready = false;
          report.databases.push(entry);
          continue;
        }
        // A matching record set is not sufficient if either database has drifted
        // from the reviewed object-store layout. Inspect both schemas and the
        // complete store inventory before classifying a recovery target.
        const sourceStores = Array.from(source.storeNames || []).sort();
        const targetStores = Array.from(target.storeNames || []).sort();
        const expectedSourceStores = [item.storeName];
        const expectedTargetStores = requireMetadataIdentity
          ? [item.storeName, "__myshift_migration_meta"].sort()
          : [item.storeName];
        const sourceSchemaValid = isSupportedLegacyStoreSchema(
          item.sourceName, item.storeName, source.storeSchema
        );
        const targetSchemaValid = isSupportedLegacyStoreSchema(
          item.sourceName, item.storeName, target.storeSchema
        );
        const metaSchema = targetMeta && targetMeta.storeSchema;
        const metaSchemaValid = !requireMetadataIdentity || Boolean(metaSchema &&
          metaSchema.keyPath === "id" && metaSchema.autoIncrement === false &&
          Array.isArray(metaSchema.indexes) && metaSchema.indexes.length === 0);
        if (!sourceSchemaValid || !targetSchemaValid || !metaSchemaValid ||
            sourceStores.length !== expectedSourceStores.length ||
            sourceStores.some((name, index) => name !== expectedSourceStores[index]) ||
            targetStores.length !== expectedTargetStores.length ||
            targetStores.some((name, index) => name !== expectedTargetStores[index])) {
          entry.status = "target-schema-review-required";
          report.ready = false;
          report.databases.push(entry);
          continue;
        }
        if (requireMetadataIdentity) {
          const metaRecords = targetMeta.records || [];
          const meta = metaRecords.length === 1 ? metaRecords[0] : null;
          const sourceSha256 = await hashRecordSet(source.records);
          const metaIdentityValid = Boolean(meta &&
            meta.id === "owner-bound-copy-v1" &&
            meta.schemaVersion === 1 &&
            meta.ownerUserId === expectedIdentity.ownerUserId &&
            meta.archiveId === expectedIdentity.archiveId &&
            meta.sourceName === item.sourceName &&
            meta.targetName === item.targetName &&
            meta.migrationId === expectedIdentity.migrationId &&
            typeof meta.sourceSha256 === "string" && /^[a-f0-9]{64}$/i.test(meta.sourceSha256) &&
            meta.sourceSha256 === sourceSha256 &&
            Number.isSafeInteger(meta.recordCount) && meta.recordCount >= 0 &&
            typeof meta.createdAt === "string" && Number.isFinite(Date.parse(meta.createdAt)));
          if (!metaIdentityValid) {
            entry.status = "target-meta-identity-review-required";
            report.ready = false;
            report.databases.push(entry);
            continue;
          }
          entry.targetMetadata = {
            ownerMatches: true,
            archiveMatches: true,
            migrationMatches: true,
            sourceMatches: true,
            targetMatches: true,
            recordCount: meta.recordCount,
            sourceSha256: meta.sourceSha256,
            sourceSha256MatchesCurrentSource: true
          };
        }
        const summary = inspectRecordSet(target.records);
        Object.assign(entry, {
          recordCount: summary.recordCount,
          uniqueIdCount: summary.uniqueIdCount,
          missingIdCount: summary.missingIdCount,
          duplicateIds: summary.duplicateIds,
          blobCount: summary.blobCount,
          blobBytes: summary.blobBytes
        });
        if (!summary.ok || (requireMetadataIdentity && targetMeta.records[0].recordCount !== source.records.length)) {
          entry.status = "target-integrity-review-required";
          report.ready = false;
        } else {
          const comparison = await compareRecords(source.records, target.records);
          entry.comparison = {
            ok: comparison.ok,
            sourceCount: comparison.sourceCount,
            targetCount: comparison.targetCount,
            missingIds: comparison.missingIds,
            extraIds: comparison.extraIds,
            mismatchedIds: comparison.mismatchedIds
          };
          entry.status = comparison.ok ? "target-exact-match" : "target-conflict-review-required";
          if (!comparison.ok) report.ready = false;
        }
      } catch (error) {
        entry.status = "target-inspection-error";
        entry.error = error && error.message ? error.message : String(error);
        report.ready = false;
      }
      report.databases.push(entry);
    }
    const statuses = report.databases.map(entry => entry.status);
    if (statuses.some(status => [
      "source-missing",
      "target-integrity-review-required",
      "target-meta-identity-review-required",
      "target-meta-identity-unavailable",
      "target-schema-review-required",
      "target-conflict-review-required",
      "target-inspection-error",
      "version-changed-during-inspection"
    ].includes(status))) {
      report.recoveryStatus = "manual-review-required";
    } else if (statuses.every(status => status === "target-missing")) {
      report.recoveryStatus = "safe-to-restart-from-empty";
    } else if (statuses.every(status => status === "target-exact-match")) {
      report.recoveryStatus = "already-migrated-verified";
    } else {
      report.recoveryStatus = "fresh-recovery-inspection-required";
    }
    return report;
  }

  function isStableMigrationProtectionSnapshot(snapshot, ownerUserId) {
    return Boolean(snapshot && snapshot.state === "quiesced" && snapshot.status === "quiesced" &&
      snapshot.pendingWrites === 0 && snapshot.pendingRetries === 0 &&
      snapshot.pendingPulls === 0 && snapshot.pendingApplies === 0 &&
      snapshot.pendingPolls === 0 && snapshot.pendingTimers === 0 &&
      snapshot.quiesceComplete === true && snapshot.migrationAllowed === true &&
      snapshot.syncAllowed === false && snapshot.failClosed === true &&
      snapshot.sessionUserId === ownerUserId && snapshot.ownerUserId === ownerUserId &&
      typeof snapshot.generation === "string" && snapshot.generation.trim());
  }

  function isSupportedLegacyStoreSchema(databaseName, storeName, schema) {
    const expectedRow = expected.find(item => item.name === databaseName && item.store === storeName);
    if (!expectedRow || !schema || schema.keyPath !== "id" ||
        schema.autoIncrement !== false || !Array.isArray(schema.indexes)) return false;
    // The current legacy writers create only the id keyPath and no secondary indexes.
    // Unknown indexes or schema changes require a manual compatibility review.
    return schema.indexes.length === 0;
  }

  async function buildIndexedDBCopyPlan(factory, input) {
    const blocked = (code, details) => ({
      ok: false, code, details: details || null, readOnly: true,
      executesMigration: false, createsTargets: false, deletesLegacyData: false
    });
    if (!input || typeof input.ownerUserId !== "string" || !input.ownerUserId.trim() ||
        typeof input.archiveId !== "string" || !input.archiveId.trim() ||
        !input.archiveIndexedDBApi || typeof input.getProtectionSnapshot !== "function") {
      return blocked("invalid-copy-plan-input");
    }
    let before;
    try {
      before = await input.getProtectionSnapshot();
    } catch (error) {
      return blocked("cloud-protection-snapshot-unavailable", String(error && error.message || error));
    }
    if (!isStableMigrationProtectionSnapshot(before, input.ownerUserId)) {
      return blocked("cloud-sync-not-quiesced");
    }
    const archiveVerification = await verifyPersistedOwnerArchive(
      input.archiveIndexedDBApi,
      factory,
      input.ownerUserId,
      input.archiveId,
      input.getProtectionSnapshot
    );
    if (!archiveVerification.ok) {
      return blocked("persisted-owner-archive-verification-failed", {
        verificationCode: archiveVerification.code
      });
    }
    const archive = archiveVerification.ownerArchive;
    if (!archive || archive.ownerUserId !== input.ownerUserId || archive.archiveId !== input.archiveId) {
      return blocked("persisted-owner-archive-identity-mismatch");
    }
    const inventory = await inspectIndexedDB(factory, input.ownerUserId);
    if (!inventory.supported) return blocked("indexeddb-inventory-unavailable", inventory.reason);
    const plan = [];
    for (const item of inventory.databases) {
      if (!item.sourceExists || item.targetExists) {
        return blocked(item.targetExists ? "migration-target-already-exists" : "migration-source-missing", {
          sourceName: item.sourceName, targetName: item.targetName
        });
      }
      try {
        const source = await readDatabaseRecords(factory, item.sourceName, item.storeName);
        if (source.databaseVersion !== item.sourceVersion) {
          return blocked("source-version-changed-during-copy-plan", { sourceName: item.sourceName });
        }
        const summary = inspectRecordSet(source.records);
        const schema = source.storeSchema;
        if (!summary.ok || !isSupportedLegacyStoreSchema(item.sourceName, item.storeName, schema)) {
          return blocked("source-schema-or-record-integrity-review-required", {
            sourceName: item.sourceName, recordCount: summary.recordCount,
            missingIdCount: summary.missingIdCount, duplicateIds: summary.duplicateIds
          });
        }
        const expectedCount = item.storeName === "snapshots"
          ? archive.backupsRecordCount : archive.jobFilesRecordCount;
        const expectedBlobs = item.storeName === "files"
          ? { count: archive.jobFilesBlobCount, bytes: archive.jobFilesBlobBytes }
          : { count: summary.blobCount, bytes: summary.blobBytes };
        if (summary.recordCount !== expectedCount ||
            summary.blobCount !== expectedBlobs.count ||
            summary.blobBytes !== expectedBlobs.bytes) {
          return blocked("persisted-owner-archive-inventory-mismatch", { sourceName: item.sourceName });
        }
        plan.push({
          sourceName: item.sourceName,
          targetName: item.targetName,
          storeName: item.storeName,
          sourceVersion: source.databaseVersion,
          storeSchema: schema,
          recordCount: summary.recordCount,
          blobCount: summary.blobCount,
          blobBytes: summary.blobBytes
        });
      } catch (error) {
        return blocked("source-copy-plan-inspection-failed", {
          sourceName: item.sourceName, message: String(error && error.message || error)
        });
      }
    }
    let after;
    try {
      after = await input.getProtectionSnapshot();
    } catch (error) {
      return blocked("cloud-protection-snapshot-recheck-failed", String(error && error.message || error));
    }
    if (!isStableMigrationProtectionSnapshot(after, input.ownerUserId) ||
        before.generation !== after.generation ||
        before.sessionUserId !== after.sessionUserId ||
        before.ownerUserId !== after.ownerUserId) {
      return blocked("cloud-session-changed-during-copy-plan");
    }
    return {
      ok: true,
      code: "indexeddb-copy-plan-ready",
      ownerUserId: input.ownerUserId,
      archiveId: archive.archiveId,
      protectionGeneration: before.generation,
      databases: plan,
      readOnly: true,
      executesMigration: false,
      createsTargets: false,
      deletesLegacyData: false
    };
  }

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

  function equalBytes(left, right) {
    if (left.byteLength !== right.byteLength) return false;
    const a = new Uint8Array(left);
    const b = new Uint8Array(right);
    for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
    return true;
  }

  function clonePairMemo(source) {
    return {
      leftToRight: new Map(source.leftToRight),
      rightToLeft: new Map(source.rightToLeft)
    };
  }

  function commitPairMemo(target, source) {
    target.leftToRight = new Map(source.leftToRight);
    target.rightToLeft = new Map(source.rightToLeft);
  }

  class ComparisonIncomplete extends Error {
    constructor(status, message) {
      super(message);
      this.name = "ComparisonIncomplete";
      this.status = status;
    }
  }

  function comparisonCheckpoint(context) {
    if (context.signal && context.signal.aborted) {
      throw new ComparisonIncomplete("aborted", "Az összehasonlítást a hívó megszakította.");
    }
    context.comparisons += 1;
    if (context.comparisons > context.maxComparisons) {
      throw new ComparisonIncomplete("limit-exceeded", "Az összehasonlítás elérte a megengedett próbakeretet.");
    }
  }

  // Binary equality intentionally treats legacy Blob and normalized ArrayBuffer payloads as the same file bytes.
  function comparisonSignature(value) {
    if (value === null) return "null";
    const type = typeof value;
    if (type !== "object") {
      if (type === "number" && Number.isNaN(value)) return "number:NaN";
      if (type === "symbol" || type === "function") return type + ":unknown";
      return type + ":" + String(value);
    }
    if (isBlobValue(value)) return "binary:" + value.size;
    if (isArrayBufferValue(value)) return "binary:" + value.byteLength;
    if (ArrayBuffer.isView(value)) return "view:" + (value.constructor && value.constructor.name || "unknown") + ":" + value.byteLength;
    if (value instanceof Date) return "date:" + value.getTime();
    if (value instanceof RegExp) return "regexp:" + value.source + "/" + value.flags + "/" + value.lastIndex;
    if (value instanceof Map) return "map:" + value.size;
    if (value instanceof Set) return "set:" + value.size;
    if (Array.isArray(value)) return "array:" + value.length;
    return "object:" + Object.keys(value).sort().join("\\u0000");
  }

  function buildCandidateBuckets(values, signatureOf) {
    const buckets = new Map();
    values.forEach((value, index) => {
      const signature = signatureOf(value);
      if (!buckets.has(signature)) buckets.set(signature, []);
      buckets.get(signature).push(index);
    });
    return buckets;
  }

  async function equalMapEntries(leftEntries, rightEntries, index, used, pairs, context, candidateBuckets) {
    if (index >= leftEntries.length) return pairs;
    const [leftKey, leftValue] = leftEntries[index];
    const signature = JSON.stringify([comparisonSignature(leftKey), comparisonSignature(leftValue)]);
    const candidates = candidateBuckets.get(signature) || [];
    for (const candidate of candidates) {
      comparisonCheckpoint(context);
      if (used.has(candidate)) continue;
      const candidatePairs = clonePairMemo(pairs);
      if (!(await equalValue(leftKey, rightEntries[candidate][0], candidatePairs, context))) continue;
      if (!(await equalValue(leftValue, rightEntries[candidate][1], candidatePairs, context))) continue;
      const nextUsed = new Set(used);
      nextUsed.add(candidate);
      const result = await equalMapEntries(leftEntries, rightEntries, index + 1, nextUsed, candidatePairs, context, candidateBuckets);
      if (result) return result;
    }
    return null;
  }

  async function equalSetValues(leftValues, rightValues, index, used, pairs, context, candidateBuckets) {
    if (index >= leftValues.length) return pairs;
    const candidates = candidateBuckets.get(comparisonSignature(leftValues[index])) || [];
    for (const candidate of candidates) {
      comparisonCheckpoint(context);
      if (used.has(candidate)) continue;
      const candidatePairs = clonePairMemo(pairs);
      if (!(await equalValue(leftValues[index], rightValues[candidate], candidatePairs, context))) continue;
      const nextUsed = new Set(used);
      nextUsed.add(candidate);
      const result = await equalSetValues(leftValues, rightValues, index + 1, nextUsed, candidatePairs, context, candidateBuckets);
      if (result) return result;
    }
    return null;
  }

  async function equalValue(left, right, seenPairs, context) {
    const pairs = seenPairs || { leftToRight: new Map(), rightToLeft: new Map() };
    const pending = [[left, right]];

    while (pending.length) {
      comparisonCheckpoint(context);
      const [currentLeft, currentRight] = pending.pop();
      if (currentLeft === currentRight && (currentLeft === null || typeof currentLeft !== "object")) continue;
      if (currentLeft === null || currentRight === null || typeof currentLeft !== "object" || typeof currentRight !== "object") return false;

      if (pairs.leftToRight.has(currentLeft)) {
        if (pairs.leftToRight.get(currentLeft) !== currentRight) return false;
        continue;
      }
      if (pairs.rightToLeft.has(currentRight)) {
        if (pairs.rightToLeft.get(currentRight) !== currentLeft) return false;
        continue;
      }
      pairs.leftToRight.set(currentLeft, currentRight);
      pairs.rightToLeft.set(currentRight, currentLeft);

      const leftIsBlob = isBlobValue(currentLeft);
      const rightIsBlob = isBlobValue(currentRight);
      const leftIsBuffer = isArrayBufferValue(currentLeft);
      const rightIsBuffer = isArrayBufferValue(currentRight);
      if (leftIsBlob || rightIsBlob || leftIsBuffer || rightIsBuffer) {
        if (!(leftIsBlob || leftIsBuffer) || !(rightIsBlob || rightIsBuffer)) return false;
        if (leftIsBlob && rightIsBlob && currentLeft.type !== currentRight.type) return false;
        const leftBytes = leftIsBlob ? await currentLeft.arrayBuffer() : currentLeft;
        const rightBytes = rightIsBlob ? await currentRight.arrayBuffer() : currentRight;
        if (!equalBytes(leftBytes, rightBytes)) return false;
        continue;
      }
      if (ArrayBuffer.isView(currentLeft) || ArrayBuffer.isView(currentRight)) {
        if (!ArrayBuffer.isView(currentLeft) || !ArrayBuffer.isView(currentRight) ||
            currentLeft.constructor !== currentRight.constructor || currentLeft.byteLength !== currentRight.byteLength) return false;
        if (!equalBytes(
          currentLeft.buffer.slice(currentLeft.byteOffset, currentLeft.byteOffset + currentLeft.byteLength),
          currentRight.buffer.slice(currentRight.byteOffset, currentRight.byteOffset + currentRight.byteLength)
        )) return false;
        continue;
      }
      if (currentLeft instanceof Date || currentRight instanceof Date) {
        if (!(currentLeft instanceof Date) || !(currentRight instanceof Date) || currentLeft.getTime() !== currentRight.getTime()) return false;
        continue;
      }
      if (currentLeft instanceof RegExp || currentRight instanceof RegExp) {
        if (!(currentLeft instanceof RegExp) || !(currentRight instanceof RegExp) ||
            currentLeft.source !== currentRight.source || currentLeft.flags !== currentRight.flags ||
            currentLeft.lastIndex !== currentRight.lastIndex) return false;
        continue;
      }
      if (currentLeft instanceof Map || currentRight instanceof Map) {
        if (!(currentLeft instanceof Map) || !(currentRight instanceof Map) || currentLeft.size !== currentRight.size) return false;
        if (currentLeft.size > context.maxCollectionSize) throw new ComparisonIncomplete("limit-exceeded", "A Map túl sok elemet tartalmaz az összehasonlítási kerethez.");
        const leftEntries = Array.from(currentLeft.entries());
        const rightEntries = Array.from(currentRight.entries());
        const candidateBuckets = buildCandidateBuckets(rightEntries, entry =>
          JSON.stringify([comparisonSignature(entry[0]), comparisonSignature(entry[1])])
        );
        const result = await equalMapEntries(
          leftEntries, rightEntries, 0, new Set(), clonePairMemo(pairs), context, candidateBuckets
        );
        if (!result) return false;
        commitPairMemo(pairs, result);
        continue;
      }
      if (currentLeft instanceof Set || currentRight instanceof Set) {
        if (!(currentLeft instanceof Set) || !(currentRight instanceof Set) || currentLeft.size !== currentRight.size) return false;
        if (currentLeft.size > context.maxCollectionSize) throw new ComparisonIncomplete("limit-exceeded", "A Set túl sok elemet tartalmaz az összehasonlítási kerethez.");
        const leftValues = Array.from(currentLeft.values());
        const rightValues = Array.from(currentRight.values());
        const candidateBuckets = buildCandidateBuckets(rightValues, comparisonSignature);
        const result = await equalSetValues(
          leftValues, rightValues, 0, new Set(), clonePairMemo(pairs), context, candidateBuckets
        );
        if (!result) return false;
        commitPairMemo(pairs, result);
        continue;
      }
      if (Array.isArray(currentLeft) || Array.isArray(currentRight)) {
        if (!Array.isArray(currentLeft) || !Array.isArray(currentRight) || currentLeft.length !== currentRight.length) return false;
        for (let i = currentLeft.length - 1; i >= 0; i -= 1) pending.push([currentLeft[i], currentRight[i]]);
        continue;
      }
      if (Object.getPrototypeOf(currentLeft) !== Object.getPrototypeOf(currentRight)) return false;
      const leftKeys = Object.keys(currentLeft).sort();
      const rightKeys = Object.keys(currentRight).sort();
      if (leftKeys.length !== rightKeys.length || leftKeys.some((key, index) => key !== rightKeys[index])) return false;
      for (let i = leftKeys.length - 1; i >= 0; i -= 1) {
        const key = leftKeys[i];
        pending.push([currentLeft[key], currentRight[key]]);
      }
    }
    return true;
  }

  function inspectRecordSet(records) {
    if (!Array.isArray(records)) throw new TypeError("A rekordleltárhoz rekordtömb szükséges.");
    const seen = new Set();
    const missingIds = [];
    const duplicateIds = [];
    let blobCount = 0;
    let blobBytes = 0;
    const visited = new WeakSet();

    function inspectValue(rootValue) {
      const pending = [[rootValue, null]];
      while (pending.length) {
        const [value, propertyName] = pending.pop();
        if (!value || typeof value !== "object" || visited.has(value)) continue;
        visited.add(value);
        if (isBlobValue(value)) {
          blobCount += 1;
          blobBytes += value.size;
          continue;
        }
        if (propertyName === "blob" && isArrayBufferValue(value)) {
          blobCount += 1;
          blobBytes += value.byteLength;
          continue;
        }
        if (propertyName === "blob" && ArrayBuffer.isView(value)) {
          blobCount += 1;
          blobBytes += value.byteLength;
          continue;
        }
        if (Array.isArray(value)) {
          for (let i = 0; i < value.length; i += 1) pending.push([value[i], null]);
        } else if (value instanceof Map) {
          value.forEach((entryValue, entryKey) => {
            pending.push([entryKey, null]);
            pending.push([entryValue, null]);
          });
        } else if (value instanceof Set) {
          value.forEach(entryValue => pending.push([entryValue, null]));
        } else {
          const keys = Object.keys(value);
          for (let i = 0; i < keys.length; i += 1) pending.push([value[keys[i]], keys[i]]);
        }
      }
    }

    records.forEach(record => {
      if (!record || record.id === undefined || record.id === null) {
        missingIds.push(null);
      } else if (seen.has(record.id)) {
        duplicateIds.push(record.id);
      } else {
        seen.add(record.id);
      }
      inspectValue(record);
    });

    return {
      ok: missingIds.length === 0 && duplicateIds.length === 0,
      recordCount: records.length,
      uniqueIdCount: seen.size,
      missingIdCount: missingIds.length,
      duplicateIds,
      blobCount,
      blobBytes,
      readOnly: true
    };
  }

  // Mismatch descriptors are read-only diagnostics; they never alter source or target records.
  // Keep the mismatch report detailed enough to distinguish byte drift from metadata drift.
  // Preserve a concise, non-mutating binary diagnostic snapshot for final verification.
  function describeBinaryValue(value) {
    if (!value || typeof value !== "object") return { type: typeof value, value };
    return {
      tag: Object.prototype.toString.call(value),
      constructor: value.constructor && value.constructor.name || null,
      isBlob: isBlobValue(value),
      isArrayBuffer: isArrayBufferValue(value),
      size: Number.isFinite(value.size) ? value.size : null,
      byteLength: Number.isSafeInteger(value.byteLength) ? value.byteLength : null,
      mimeType: typeof value.type === "string" ? value.type : null
    };
  }

  async function compareRecords(sourceRecords, targetRecords, options) {
    const settings = options || {};
    const maxComparisons = settings.maxComparisons === undefined ? 50000 : settings.maxComparisons;
    const maxCollectionSize = settings.maxCollectionSize === undefined ? 64 : settings.maxCollectionSize;
    if (!Number.isSafeInteger(maxComparisons) || maxComparisons < 1 ||
        !Number.isSafeInteger(maxCollectionSize) || maxCollectionSize < 0) {
      throw new TypeError("Az összehasonlítási korlátok érvényes egész számok legyenek.");
    }
    if (settings.signal !== undefined &&
        (!settings.signal || typeof settings.signal.aborted !== "boolean")) {
      throw new TypeError("A megszakításjelzőnek AbortSignal-kompatibilis objektumnak kell lennie.");
    }
    const context = { comparisons: 0, maxComparisons, maxCollectionSize, signal: settings.signal || null };
    if (!Array.isArray(sourceRecords) || !Array.isArray(targetRecords)) {
      throw new TypeError("A rekord-összehasonlításhoz két rekordtömb szükséges.");
    }
    const sourceById = new Map();
    const targetById = new Map();
    for (const record of sourceRecords) {
      if (!record || record.id === undefined || record.id === null || sourceById.has(record.id)) throw new Error("A forrásrekord hiányzó vagy duplikált id mezőt tartalmaz.");
      sourceById.set(record.id, record);
    }
    for (const record of targetRecords) {
      if (!record || record.id === undefined || record.id === null || targetById.has(record.id)) throw new Error("A célrekord hiányzó vagy duplikált id mezőt tartalmaz.");
      targetById.set(record.id, record);
    }
    const missingIds = [];
    const mismatchedIds = [];
    try {
      comparisonCheckpoint(context);
      for (const [id, source] of sourceById) {
        comparisonCheckpoint(context);
        if (!targetById.has(id)) {
          missingIds.push(id);
        } else if (!(await equalValue(source, targetById.get(id), undefined, context))) {
          mismatchedIds.push(id);
        }
      }
    } catch (error) {
      if (!(error instanceof ComparisonIncomplete)) throw error;
      return {
        ok: false,
        incomplete: true,
        status: error.status,
        reason: error.message,
        comparisons: context.comparisons,
        sourceCount: sourceRecords.length,
        targetCount: targetRecords.length,
        missingIds,
        mismatchedIds,
        extraIds: [...targetById.keys()].filter(id => !sourceById.has(id))
      };
    }
    const extraIds = [...targetById.keys()].filter(id => !sourceById.has(id));
    return {
      ok: missingIds.length === 0 && mismatchedIds.length === 0 && extraIds.length === 0,
      incomplete: false,
      status: "complete",
      comparisons: context.comparisons,
      sourceCount: sourceRecords.length,
      targetCount: targetRecords.length,
      missingIds,
      mismatchedIds,
      extraIds,
      mismatchDetails: await Promise.all(mismatchedIds.map(async id => {
        const source = sourceById.get(id);
        const target = targetById.get(id);
        const sourceBlob = source.blob;
        const targetBlob = target.blob;
        const sourceBytes = isBlobValue(sourceBlob) ? await sourceBlob.arrayBuffer() : sourceBlob;
        const targetBytes = isBlobValue(targetBlob) ? await targetBlob.arrayBuffer() : targetBlob;
        return {
          id,
          sourceKeys: Object.keys(source).sort(),
          targetKeys: Object.keys(target).sort(),
          sourceOtherValues: Object.fromEntries(Object.keys(source).filter(key => key !== "blob").map(key => [key, source[key]])),
          targetOtherValues: Object.fromEntries(Object.keys(target).filter(key => key !== "blob").map(key => [key, target[key]])),
          sourceBlob: describeBinaryValue(sourceBlob),
          targetBlob: describeBinaryValue(targetBlob),
          binaryBytesEqual: isArrayBufferValue(sourceBytes) && isArrayBufferValue(targetBytes)
            ? equalBytes(sourceBytes, targetBytes)
            : null
        };
      }))
    };
  }

  function isIndexedDBInventorySafeForMigration(report) {
    const expected = expectedForOwner(report && report.ownerUserId)
      .map(item => [item.name, item.target, item.store]);
    if (!report || report.supported !== true || report.readOnly !== true ||
        report.ready !== true || !Array.isArray(report.databases) ||
        report.databases.length !== expected.length) return false;

    return expected.every(([sourceName, targetName, storeName], index) => {
      const entry = report.databases[index];
      return Boolean(
        entry &&
        entry.sourceName === sourceName &&
        entry.targetName === targetName &&
        entry.storeName === storeName &&
        entry.sourceExists === true &&
        entry.targetExists === false &&
        entry.status === "inspected-ready" &&
        Number.isSafeInteger(entry.sourceVersion) && entry.sourceVersion > 0 &&
        Number.isSafeInteger(entry.recordCount) && entry.recordCount >= 0 &&
        Number.isSafeInteger(entry.uniqueIdCount) &&
        entry.uniqueIdCount === entry.recordCount &&
        entry.missingIdCount === 0 &&
        Array.isArray(entry.duplicateIds) && entry.duplicateIds.length === 0 &&
        Number.isSafeInteger(entry.blobCount) && entry.blobCount >= 0 &&
        Number.isSafeInteger(entry.blobBytes) && entry.blobBytes >= 0
      );
    });
  }

  function isCompleteMigrationPreflight(input) {
    if (!input || !isIndexedDBInventorySafeForMigration(input.inventory) ||
        !input.comparisons || typeof input.comparisons !== "object") return false;

    const required = [
      ["backups", "myshift_auto_backups_v1"],
      ["jobFiles", "myshift_job_file_v1"]
    ];
    const keys = Object.keys(input.comparisons).sort();
    if (keys.length !== required.length || keys[0] !== "backups" || keys[1] !== "jobFiles") return false;

    return required.every(([key, sourceName]) => {
      const inventoryEntry = input.inventory.databases.find(entry => entry.sourceName === sourceName);
      const comparison = input.comparisons[key];
      return Boolean(
        inventoryEntry &&
        isComparisonSafeForMigration(comparison) &&
        comparison.sourceCount === inventoryEntry.recordCount &&
        comparison.targetCount === inventoryEntry.recordCount
      );
    });
  }

  function isMigrationCompletionVerified(input) {
    if (!input || !input.preflight || !isCompleteMigrationPreflight(input.preflight)) return false;
    const steps = input.steps;
    if (!steps || typeof steps !== "object") return false;
    const names = ["backups", "jobFiles"];
    for (const name of names) {
      const step = steps[name];
      if (!step || step.status !== "verified" ||
          step.comparison === undefined ||
          !isComparisonSafeForMigration(step.comparison)) return false;
      const expectedName = name === "backups" ? "myshift_auto_backups_v1" : "myshift_job_file_v1";
      const source = input.preflight.inventory.databases.find(entry => entry.sourceName === expectedName);
      if (!source || step.comparison.sourceCount !== source.recordCount ||
          step.comparison.targetCount !== source.recordCount) return false;
      if (step.targetInventory !== undefined) {
        const target = step.targetInventory;
        if (!target || target.exists !== true || target.inspected !== true ||
            target.recordCount !== source.recordCount ||
            target.uniqueIdCount !== source.uniqueIdCount ||
            target.missingIdCount !== 0 ||
            !Array.isArray(target.duplicateIds) || target.duplicateIds.length !== 0 ||
            target.blobCount !== source.blobCount || target.blobBytes !== source.blobBytes) return false;
      }
    }
    return true;
  }

  function classifyMigrationRecovery(input) {
    if (!input || !input.current || !input.previous ||
        input.current === input.previous ||
        input.current.targetInventory === input.previous.targetInventory ||
        input.current.comparison === input.previous.comparison) return "fresh-recovery-inspection-required";

    const previousState = classifyMigrationTarget(input.previous);
    const currentState = classifyMigrationTarget(input.current);
    if (currentState === "blocked-source-preflight" ||
        currentState === "target-inspection-required" ||
        currentState === "invalid-target-report") return "fresh-recovery-inspection-required";
    if (currentState === "target-missing") return "safe-to-restart-from-empty";
    if (currentState === "target-exact-match") return "already-migrated-verified";
    if (currentState === "target-conflict-review-required") return "manual-recovery-review-required";
    return previousState === "target-exact-match"
      ? "previous-verification-stale"
      : "manual-recovery-review-required";
  }

  function classifyMigrationTarget(input) {
    if (!input || !input.sourcePreflight ||
        !isCompleteMigrationPreflight(input.sourcePreflight)) return "blocked-source-preflight";
    const source = input.sourcePreflight.inventory.databases.find(entry => entry.sourceName === input.sourceName);
    if (!source) return "invalid-target-report";
    const target = input.targetInventory;
    if (!target || typeof target !== "object" || typeof target.exists !== "boolean") return "target-inspection-required";
    if (target.exists === false) {
      return input.comparison === undefined || input.comparison === null
        ? "target-missing"
        : "invalid-target-report";
    }
    if (target.inspected !== true ||
        !Number.isSafeInteger(target.recordCount) || target.recordCount < 0 ||
        !Number.isSafeInteger(target.uniqueIdCount) || target.uniqueIdCount !== target.recordCount ||
        target.missingIdCount !== 0 ||
        !Array.isArray(target.duplicateIds) || target.duplicateIds.length !== 0 ||
        !Number.isSafeInteger(target.blobCount) || target.blobCount < 0 ||
        !Number.isSafeInteger(target.blobBytes) || target.blobBytes < 0) return "target-inspection-required";
    if (!isComparisonSafeForMigration(input.comparison) ||
        input.comparison.sourceCount !== source.recordCount ||
        input.comparison.targetCount !== target.recordCount ||
        target.recordCount !== source.recordCount ||
        target.blobCount !== source.blobCount ||
        target.blobBytes !== source.blobBytes) return "target-conflict-review-required";
    return "target-exact-match";
  }

  function classifyMigrationAttempt(input) {
    if (!input || !isCompleteMigrationPreflight(input.preflight) ||
        !input.steps || typeof input.steps !== "object") return "blocked-preflight";
    const keys = Object.keys(input.steps).sort();
    if (keys.length !== 2 || keys[0] !== "backups" || keys[1] !== "jobFiles") return "invalid-attempt";
    const allowed = new Set(["not-started", "copying", "copied", "verified", "failed"]);
    const states = [input.steps.backups, input.steps.jobFiles];
    if (states.some(state => !allowed.has(state))) return "invalid-attempt";
    if (states.includes("failed")) return "recovery-required";
    if (states.every(state => state === "verified")) return "verified-complete";
    if (states.every(state => state === "not-started")) return "not-started";
    return "partial-recovery-required";
  }

  function isMigrationPreflightRevalidated(previous, current) {
    if (!isCompleteMigrationPreflight(previous) ||
        !isCompleteMigrationPreflight(current) ||
        previous === current ||
        previous.inventory === current.inventory ||
        previous.comparisons === current.comparisons) return false;

    const previousEntries = previous.inventory.databases;
    const currentEntries = current.inventory.databases;
    return previousEntries.every((entry, index) => {
      const fresh = currentEntries[index];
      return Boolean(
        fresh &&
        entry.sourceName === fresh.sourceName &&
        entry.targetName === fresh.targetName &&
        entry.storeName === fresh.storeName &&
        entry.sourceVersion === fresh.sourceVersion &&
        entry.recordCount === fresh.recordCount &&
        entry.blobCount === fresh.blobCount &&
        entry.blobBytes === fresh.blobBytes &&
        previous.comparisons[entry.storeName === "snapshots" ? "backups" : "jobFiles"] !==
          current.comparisons[entry.storeName === "snapshots" ? "backups" : "jobFiles"]
      );
    });
  }

  function isComparisonSafeForMigration(result) {
    return Boolean(
      result &&
      result.ok === true &&
      result.incomplete === false &&
      result.status === "complete" &&
      Number.isSafeInteger(result.sourceCount) &&
      Number.isSafeInteger(result.targetCount) &&
      result.sourceCount === result.targetCount &&
      Array.isArray(result.missingIds) && result.missingIds.length === 0 &&
      Array.isArray(result.mismatchedIds) && result.mismatchedIds.length === 0 &&
      Array.isArray(result.extraIds) && result.extraIds.length === 0
    );
  }


  function validateMigrationJournal(journal) {
    if (!journal || typeof journal !== "object" ||
        journal.schemaVersion !== 1 ||
        typeof journal.attemptId !== "string" || !journal.attemptId.trim() ||
        !Array.isArray(journal.events) || journal.events.length > 1000) {
      return { ok: false, status: "invalid-journal", eventCount: 0, verifiedSteps: [] };
    }
    const allowedSteps = new Set(["backups", "jobFiles"]);
    const allowedTypes = new Set([
      "inspection-started", "inspection-finished",
      "copy-started", "copy-finished", "verification-finished", "failed"
    ]);
    const seenIds = new Set();
    const verified = new Set();
    let expectedSequence = 1;
    let previousTime = -Infinity;
    for (const event of journal.events) {
      if (!event || !Number.isSafeInteger(event.sequence) ||
          event.sequence !== expectedSequence ||
          typeof event.eventId !== "string" || !event.eventId.trim() ||
          seenIds.has(event.eventId) ||
          !allowedSteps.has(event.step) || !allowedTypes.has(event.type) ||
          typeof event.timestamp !== "string" ||
          !Number.isFinite(Date.parse(event.timestamp)) ||
          Date.parse(event.timestamp) < previousTime) {
        return { ok: false, status: "invalid-journal", eventCount: journal.events.length, verifiedSteps: [] };
      }
      if (event.type === "verification-finished") {
        if (event.verified !== true) {
          return { ok: false, status: "invalid-journal", eventCount: journal.events.length, verifiedSteps: [] };
        }
        verified.add(event.step);
      }
      if (event.type === "failed") verified.delete(event.step);
      seenIds.add(event.eventId);
      previousTime = Date.parse(event.timestamp);
      expectedSequence += 1;
    }
    const verifiedSteps = ["backups", "jobFiles"].filter(step => verified.has(step));
    return {
      ok: true,
      status: verifiedSteps.length === 2 ? "journal-recorded-both-verified" :
        verifiedSteps.length ? "journal-recorded-partial" :
        journal.events.length ? "journal-recorded-incomplete" : "journal-empty",
      eventCount: journal.events.length,
      verifiedSteps,
      lastSequence: journal.events.length
    };
  }



  function validateMigrationJournalTransitions(journal) {
    const base = validateMigrationJournal(journal);
    if (!base.ok) return { ok: false, status: "invalid-journal", verifiedSteps: [] };
    const states = { backups: "new", jobFiles: "new" };
    let journalVerificationId = null;
    for (const event of journal.events) {
      if (event.attemptId !== journal.attemptId ||
          typeof event.verificationId !== "string" || !event.verificationId.trim() ||
          (journalVerificationId !== null && event.verificationId !== journalVerificationId)) {
        return { ok: false, status: "invalid-transition", step: event.step, sequence: event.sequence, verifiedSteps: [] };
      }
      journalVerificationId = event.verificationId;
      const state = states[event.step];
      let next = null;
      if (event.type === "inspection-started" && state === "new") next = "inspecting";
      else if (event.type === "inspection-finished" && state === "inspecting") next = "inspected";
      else if (event.type === "copy-started" && state === "inspected") next = "copying";
      else if (event.type === "copy-finished" && state === "copying") next = "copied";
      else if (event.type === "verification-finished" && state === "copied" && event.verified === true) next = "verified";
      else if (event.type === "failed" && state !== "new" && state !== "verified") next = "failed";
      if (!next) return { ok: false, status: "invalid-transition", step: event.step, sequence: event.sequence, verifiedSteps: [] };
      states[event.step] = next;
    }
    const verifiedSteps = ["backups", "jobFiles"].filter(step => states[step] === "verified");
    return {
      ok: true,
      status: verifiedSteps.length === 2 ? "transitions-complete" :
        Object.values(states).includes("failed") ? "recovery-required" : "transitions-incomplete",
      verifiedSteps,
      stepStates: { ...states }
    };
  }

  function isMigrationJournalConsistentWithVerification(journal, verification) {
    const journalResult = validateMigrationJournal(journal);
    if (!journalResult.ok || journalResult.status !== "journal-recorded-both-verified" ||
        !verification || !verification.comparisons ||
        !verification.targetInventories) return false;
    const stores = [
      { step: "backups", target: verification.targetInventories.backups, comparison: verification.comparisons.backups },
      { step: "jobFiles", target: verification.targetInventories.jobFiles, comparison: verification.comparisons.jobFiles }
    ];
    return stores.every(({ step, target, comparison }) => {
      if (!journalResult.verifiedSteps.includes(step) ||
          !isComparisonSafeForMigration(comparison) ||
          !target || target.exists !== true || target.inspected !== true ||
          !Number.isSafeInteger(target.recordCount) ||
          target.recordCount !== comparison.sourceCount ||
          !Number.isSafeInteger(target.uniqueIdCount) ||
          target.uniqueIdCount !== target.recordCount ||
          target.missingIdCount !== 0 ||
          !Array.isArray(target.duplicateIds) || target.duplicateIds.length !== 0 ||
          !Number.isSafeInteger(target.blobCount) || target.blobCount < 0 ||
          !Number.isSafeInteger(target.blobBytes) || target.blobBytes < 0) return false;
      return true;
    });
  }


  function isMigrationVerificationFresh(journal, verification) {
    if (!isMigrationJournalConsistentWithVerification(journal, verification) ||
        typeof verification.verificationId !== "string" || !verification.verificationId.trim() ||
        typeof verification.inspectedAt !== "string" ||
        !Number.isFinite(Date.parse(verification.inspectedAt)) ||
        typeof verification.sourceRevision !== "string" || !verification.sourceRevision.trim() ||
        typeof verification.targetRevision !== "string" || !verification.targetRevision.trim()) return false;
    const verifiedEvents = journal.events.filter(event =>
      event.type === "verification-finished" && event.verified === true
    );
    if (verifiedEvents.length !== 2 ||
        verifiedEvents.some(event =>
          event.attemptId !== journal.attemptId ||
          event.verificationId !== verification.verificationId
        )) return false;
    const latestEventTime = Math.max(...verifiedEvents.map(event => Date.parse(event.timestamp)));
    if (Date.parse(verification.inspectedAt) < latestEventTime) return false;
    const sourceRevisions = new Set(verifiedEvents.map(event => event.sourceRevision));
    const targetRevisions = new Set(verifiedEvents.map(event => event.targetRevision));
    return sourceRevisions.size === 1 && targetRevisions.size === 1 &&
      sourceRevisions.has(verification.sourceRevision) &&
      targetRevisions.has(verification.targetRevision);
  }


  function createMigrationVerificationSnapshot(journal, verification) {
    if (!isMigrationVerificationFresh(journal, verification)) return null;
    const snapshot = {
      schemaVersion: 1,
      attemptId: journal.attemptId,
      verificationId: verification.verificationId,
      inspectedAt: verification.inspectedAt,
      sourceRevision: verification.sourceRevision,
      targetRevision: verification.targetRevision,
      journalEventIds: journal.events.map(event => event.eventId),
      comparisons: {},
      targetInventories: {}
    };
    for (const step of ["backups", "jobFiles"]) {
      const comparison = verification.comparisons[step];
      const target = verification.targetInventories[step];
      snapshot.comparisons[step] = {
        sourceCount: comparison.sourceCount,
        targetCount: comparison.targetCount,
        missingIds: comparison.missingIds.slice(),
        mismatchedIds: comparison.mismatchedIds.slice(),
        extraIds: comparison.extraIds.slice()
      };
      snapshot.targetInventories[step] = {
        exists: target.exists,
        inspected: target.inspected,
        recordCount: target.recordCount,
        uniqueIdCount: target.uniqueIdCount,
        missingIdCount: target.missingIdCount,
        duplicateIds: target.duplicateIds.slice(),
        blobCount: target.blobCount,
        blobBytes: target.blobBytes
      };
      Object.freeze(snapshot.comparisons[step].missingIds);
      Object.freeze(snapshot.comparisons[step].mismatchedIds);
      Object.freeze(snapshot.comparisons[step].extraIds);
      Object.freeze(snapshot.comparisons[step]);
      Object.freeze(snapshot.targetInventories[step].duplicateIds);
      Object.freeze(snapshot.targetInventories[step]);
    }
    Object.freeze(snapshot.journalEventIds);
    Object.freeze(snapshot.comparisons);
    Object.freeze(snapshot.targetInventories);
    return Object.freeze(snapshot);
  }

  function isMigrationVerificationSnapshotUnchanged(snapshot, journal, verification) {
    const current = createMigrationVerificationSnapshot(journal, verification);
    if (!snapshot || !current || snapshot === current ||
        snapshot.schemaVersion !== 1 || snapshot.attemptId !== current.attemptId ||
        snapshot.verificationId !== current.verificationId ||
        snapshot.inspectedAt !== current.inspectedAt ||
        snapshot.sourceRevision !== current.sourceRevision ||
        snapshot.targetRevision !== current.targetRevision) return false;
    const stable = value => {
      if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
      if (value && typeof value === "object") {
        return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + stable(value[key])).join(",") + "}";
      }
      return JSON.stringify(value);
    };
    return stable(snapshot) === stable(current);
  }

  function classifyMigrationRecoveryAttempt(input) {
    if (!input || !input.previousJournal || !input.currentJournal ||
        !input.previousPreflight || !input.currentPreflight ||
        !input.currentTargets || typeof input.currentTargets !== "object") {
      return "invalid-recovery-input";
    }
    const previousTransitions = validateMigrationJournalTransitions(input.previousJournal);
    if (!previousTransitions.ok ||
        !input.previousJournal.events.length) return "invalid-previous-journal";
    if (previousTransitions.status === "transitions-complete") return "previous-attempt-already-complete";
    if (!["recovery-required", "transitions-incomplete"].includes(previousTransitions.status)) {
      return "invalid-previous-journal";
    }
    const currentTransitions = validateMigrationJournalTransitions(input.currentJournal);
    if (!currentTransitions.ok) return "invalid-current-journal";
    if (input.currentJournal.attemptId === input.previousJournal.attemptId) return "attempt-reuse-blocked";
    if (input.currentJournal.events.length !== 0) return "current-attempt-already-started";
    if (!isMigrationPreflightRevalidated(input.previousPreflight, input.currentPreflight)) {
      return "fresh-preflight-required";
    }
    const targets = [
      {
        step: "backups",
        sourceName: "myshift_auto_backups_v1",
        comparison: input.currentPreflight.comparisons.backups
      },
      {
        step: "jobFiles",
        sourceName: "myshift_job_file_v1",
        comparison: input.currentPreflight.comparisons.jobFiles
      }
    ].map(({ step, sourceName, comparison }) => classifyMigrationTarget({
      sourcePreflight: input.currentPreflight,
      sourceName,
      targetInventory: input.currentTargets[step],
      comparison: input.currentTargets[step] && input.currentTargets[step].exists === false
        ? null
        : comparison
    }));
    if (targets.some(status => status === "target-conflict-review-required")) {
      return "manual-recovery-review-required";
    }
    if (targets.every(status => status === "target-missing")) return "safe-to-restart-from-empty";
    if (targets.every(status => status === "target-exact-match")) return "already-migrated-verified";
    return "fresh-recovery-inspection-required";
  }

  function createOwnerArchiveEnvelope(input) {
    if (!input || typeof input.ownerUserId !== "string" || !input.ownerUserId.trim() ||
        typeof input.archiveId !== "string" || !input.archiveId.trim() ||
        typeof input.createdAt !== "string" || !Number.isFinite(Date.parse(input.createdAt))) {
      return { ok: false, code: "invalid-archive-identity" };
    }
    const backups = input.backups;
    const jobFiles = input.jobFiles;
    if (!backups || backups.databaseName !== "myshift_auto_backups_v1" ||
        backups.storeName !== "snapshots" || !Array.isArray(backups.records) ||
        !jobFiles || jobFiles.databaseName !== "myshift_job_file_v1" ||
        jobFiles.storeName !== "files" || !Array.isArray(jobFiles.records)) {
      return { ok: false, code: "invalid-archive-sources" };
    }
    const backupInventory = inspectRecordSet(backups.records);
    const jobFileInventory = inspectRecordSet(jobFiles.records);
    if (!backupInventory.ok || !jobFileInventory.ok) {
      return { ok: false, code: "archive-record-identifiers-invalid", backups: backupInventory, jobFiles: jobFileInventory };
    }
    return {
      ok: true,
      readOnly: true,
      envelope: Object.freeze({
        schemaVersion: 1,
        archiveId: input.archiveId,
        ownerUserId: input.ownerUserId,
        createdAt: input.createdAt,
        sources: Object.freeze({
          backups: Object.freeze({
            databaseName: backups.databaseName, storeName: backups.storeName,
            recordCount: backupInventory.recordCount, uniqueIdCount: backupInventory.uniqueIdCount,
            blobCount: backupInventory.blobCount, blobBytes: backupInventory.blobBytes
          }),
          jobFiles: Object.freeze({
            databaseName: jobFiles.databaseName, storeName: jobFiles.storeName,
            recordCount: jobFileInventory.recordCount, uniqueIdCount: jobFileInventory.uniqueIdCount,
            blobCount: jobFileInventory.blobCount, blobBytes: jobFileInventory.blobBytes
          })
        }),
        records: Object.freeze({
          backups: backups.records.slice(),
          jobFiles: jobFiles.records.slice()
        })
      })
    };
  }

  async function createOwnerArchiveEnvelopeFromSources(factory, input) {
    const settings = input || {};
    const protectionProvider = settings.getProtectionSnapshot;
    if (typeof protectionProvider !== "function") {
      return { ok: false, code: "cloud-protection-provider-required", readOnly: true };
    }
    const initialProtection = await protectionProvider();
    function validProtection(snapshot) {
      return Boolean(snapshot &&
        snapshot.status === "quiesced" &&
        snapshot.pendingWrites === 0 &&
        snapshot.pendingRetries === 0 &&
        snapshot.pendingPulls === 0 &&
        typeof snapshot.sessionUserId === "string" && snapshot.sessionUserId.trim() &&
        snapshot.ownerUserId === snapshot.sessionUserId &&
        typeof snapshot.generation === "string" && snapshot.generation.trim());
    }
    function sameProtection(left, right) {
      return validProtection(left) && validProtection(right) &&
        left.sessionUserId === right.sessionUserId &&
        left.ownerUserId === right.ownerUserId &&
        left.generation === right.generation;
    }
    if (!validProtection(initialProtection)) {
      return { ok: false, code: "cloud-session-not-quiesced", readOnly: true };
    }
    if (settings.ownerUserId !== initialProtection.sessionUserId ||
        typeof settings.archiveId !== "string" || !settings.archiveId.trim()) {
      return { ok: false, code: "archive-owner-or-id-mismatch", readOnly: true };
    }

    try {
      const inventory = await inspectMigrationReadiness(factory, settings.ownerUserId);
      if (!inventory.ready || inventory.databases.length !== 2) {
        return { ok: false, code: "source-inventory-not-ready", inventory, readOnly: true };
      }
      const backupEntry = inventory.databases[0];
      const jobFileEntry = inventory.databases[1];
      if (backupEntry.sourceName !== "myshift_auto_backups_v1" ||
          backupEntry.storeName !== "snapshots" ||
          jobFileEntry.sourceName !== "myshift_job_file_v1" ||
          jobFileEntry.storeName !== "files") {
        return { ok: false, code: "unexpected-source-inventory", inventory, readOnly: true };
      }

      const backups = await readDatabaseRecords(factory, backupEntry.sourceName, backupEntry.storeName);
      const afterBackups = await protectionProvider();
      if (!sameProtection(initialProtection, afterBackups)) {
        return { ok: false, code: "cloud-session-changed-during-source-read", readOnly: true };
      }
      const jobFiles = await readDatabaseRecords(factory, jobFileEntry.sourceName, jobFileEntry.storeName);
      const afterJobFiles = await protectionProvider();
      if (!sameProtection(initialProtection, afterJobFiles)) {
        return { ok: false, code: "cloud-session-changed-during-source-read", readOnly: true };
      }

      const freshInventory = await inspectMigrationReadiness(factory, settings.ownerUserId);
      const finalProtection = await protectionProvider();
      if (!sameProtection(initialProtection, finalProtection)) {
        return { ok: false, code: "cloud-session-changed-during-source-read", readOnly: true };
      }
      if (!freshInventory.ready ||
          freshInventory.databases.some((entry, index) => {
            const previous = inventory.databases[index];
            return !previous || entry.sourceName !== previous.sourceName ||
              entry.targetName !== previous.targetName ||
              entry.sourceVersion !== previous.sourceVersion ||
              entry.targetExists !== false ||
              entry.recordCount !== previous.recordCount ||
              entry.uniqueIdCount !== previous.uniqueIdCount ||
              entry.blobCount !== previous.blobCount ||
              entry.blobBytes !== previous.blobBytes;
          }) ||
          backups.databaseVersion !== backupEntry.sourceVersion ||
          jobFiles.databaseVersion !== jobFileEntry.sourceVersion) {
        return { ok: false, code: "source-inventory-changed-during-read", inventory: freshInventory, readOnly: true };
      }

      const archive = createOwnerArchiveEnvelope({
        ownerUserId: initialProtection.sessionUserId,
        archiveId: settings.archiveId,
        createdAt: settings.createdAt || new Date().toISOString(),
        backups,
        jobFiles
      });
      if (!archive.ok) return Object.assign({ inventory: freshInventory }, archive);
      const expected = {
        ownerUserId: initialProtection.sessionUserId,
        archiveId: settings.archiveId,
        sources: { backups: backups.records, jobFiles: jobFiles.records }
      };
      const verification = await verifyOwnerArchiveEnvelope(archive.envelope, expected);
      const afterVerification = await protectionProvider();
      if (!sameProtection(initialProtection, afterVerification)) {
        return { ok: false, code: "cloud-session-changed-during-archive-verification", readOnly: true };
      }
      if (!verification.ok) {
        return { ok: false, code: "source-archive-verification-failed", verification, readOnly: true };
      }
      return {
        ok: true,
        code: "source-archive-created-and-verified",
        envelope: archive.envelope,
        inventory: freshInventory,
        verification,
        cloudProtection: {
          sessionUserId: initialProtection.sessionUserId,
          ownerUserId: initialProtection.ownerUserId,
          generation: initialProtection.generation,
          quiesced: true
        },
        readOnly: true,
        persistsArchive: false,
        executesMigration: false,
        deletesLegacyData: false
      };
    } catch (error) {
      return {
        ok: false,
        code: "source-archive-read-failed",
        message: error && error.message ? error.message : "Source archive read failed.",
        readOnly: true
      };
    }
  }

  async function verifyOwnerArchiveEnvelope(envelope, expected) {
    if (!envelope || envelope.schemaVersion !== 1 || !expected ||
        typeof expected.ownerUserId !== "string" || envelope.ownerUserId !== expected.ownerUserId ||
        typeof expected.archiveId !== "string" || envelope.archiveId !== expected.archiveId ||
        !Array.isArray(envelope.records && envelope.records.backups) ||
        !Array.isArray(envelope.records && envelope.records.jobFiles)) {
      return { ok: false, code: "archive-identity-or-shape-mismatch" };
    }
    const source = expected.sources;
    if (!source || !Array.isArray(source.backups) || !Array.isArray(source.jobFiles)) {
      return { ok: false, code: "archive-source-snapshot-required" };
    }
    try {
      const [backups, jobFiles] = await Promise.all([
        compareRecords(source.backups, envelope.records.backups),
        compareRecords(source.jobFiles, envelope.records.jobFiles)
      ]);
      const backupInventory = inspectRecordSet(envelope.records.backups);
      const jobFileInventory = inspectRecordSet(envelope.records.jobFiles);
      const backupMeta = envelope.sources && envelope.sources.backups;
      const jobMeta = envelope.sources && envelope.sources.jobFiles;
      const metadataMatches = backupMeta && jobMeta &&
        backupMeta.recordCount === backupInventory.recordCount &&
        backupMeta.uniqueIdCount === backupInventory.uniqueIdCount &&
        backupMeta.blobCount === backupInventory.blobCount &&
        backupMeta.blobBytes === backupInventory.blobBytes &&
        jobMeta.recordCount === jobFileInventory.recordCount &&
        jobMeta.uniqueIdCount === jobFileInventory.uniqueIdCount &&
        jobMeta.blobCount === jobFileInventory.blobCount &&
        jobMeta.blobBytes === jobFileInventory.blobBytes;
      return {
        ok: backups.ok && jobFiles.ok && backupInventory.ok && jobFileInventory.ok && metadataMatches &&
          backups.missingIds.length === 0 && backups.mismatchedIds.length === 0 && backups.extraIds.length === 0 &&
          jobFiles.missingIds.length === 0 && jobFiles.mismatchedIds.length === 0 && jobFiles.extraIds.length === 0,
        code: backups.ok && jobFiles.ok && metadataMatches ? "archive-verified" : "archive-content-mismatch",
        backups, jobFiles, backupInventory, jobFileInventory, metadataMatches,
        readOnly: true
      };
    } catch (error) {
      return { ok: false, code: "archive-verification-failed", message: error && error.message ? error.message : "Archive verification failed.", readOnly: true };
    }
  }

  const OWNER_ARCHIVE_DATABASE = "myshift_sajat_owner_archives_v1";
  const OWNER_ARCHIVE_STORE = "archives";
  const OWNER_ARCHIVE_JOURNAL_STORE = "journal";
  const ARCHIVE_JOURNAL_TRANSITIONS = Object.freeze({ prepared: ["writing", "recovery-required"], writing: ["stored", "recovery-required"], stored: ["verified", "recovery-required"], "recovery-required": ["writing"], verified: [] });

  function idbRequest(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("IndexedDB request failed."));
    });
  }

  function idbTransactionDone(transaction) {
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error || new Error("IndexedDB transaction aborted."));
      transaction.onerror = () => reject(transaction.error || new Error("IndexedDB transaction failed."));
    });
  }

  async function openOwnerArchiveDatabase(indexedDBApi) {
    if (!indexedDBApi || typeof indexedDBApi.open !== "function") {
      throw new Error("IndexedDB is unavailable.");
    }
    const request = indexedDBApi.open(OWNER_ARCHIVE_DATABASE, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(OWNER_ARCHIVE_STORE)) {
        db.createObjectStore(OWNER_ARCHIVE_STORE, { keyPath: "archiveKey" });
      }
      if (!db.objectStoreNames.contains(OWNER_ARCHIVE_JOURNAL_STORE)) {
        db.createObjectStore(OWNER_ARCHIVE_JOURNAL_STORE, { keyPath: "archiveKey" });
      }
    };
    const db = await idbRequest(request);
    if (!db.objectStoreNames.contains(OWNER_ARCHIVE_STORE) || !db.objectStoreNames.contains(OWNER_ARCHIVE_JOURNAL_STORE)) {
      db.close();
      throw new Error("Archive database schema is incompatible.");
    }
    return db;
  }

  function archiveKeyFor(envelope) {
    return envelope.ownerUserId.length + ":" + envelope.ownerUserId + envelope.archiveId;
  }


  function isArchiveJournalTransitionAllowed(fromStatus, toStatus) {
    if (!Object.prototype.hasOwnProperty.call(ARCHIVE_JOURNAL_TRANSITIONS, toStatus)) return false;
    if (fromStatus === null || fromStatus === undefined) return toStatus === "prepared";
    return ARCHIVE_JOURNAL_TRANSITIONS[fromStatus].includes(toStatus);
  }

  async function transitionOwnerArchiveJournal(indexedDBApi, ownerUserId, archiveId, nextStatus, details) {
    if (typeof ownerUserId !== "string" || !ownerUserId.trim() || typeof archiveId !== "string" || !archiveId.trim()) return { ok: false, code: "invalid-archive-identity" };
    if (!Object.prototype.hasOwnProperty.call(ARCHIVE_JOURNAL_TRANSITIONS, nextStatus)) return { ok: false, code: "invalid-journal-status" };
    let db;
    try {
      db = await openOwnerArchiveDatabase(indexedDBApi);
      const key = ownerUserId.length + ":" + ownerUserId + archiveId;
      const tx = db.transaction(OWNER_ARCHIVE_JOURNAL_STORE, "readwrite");
      const done = idbTransactionDone(tx);
      const store = tx.objectStore(OWNER_ARCHIVE_JOURNAL_STORE);
      const currentRequest = store.get(key);
      const result = await new Promise((resolve, reject) => {
        currentRequest.onsuccess = () => {
          const current = currentRequest.result || null;
          if (current && (current.archiveKey !== key ||
              current.ownerUserId !== ownerUserId || current.archiveId !== archiveId ||
              !Object.prototype.hasOwnProperty.call(ARCHIVE_JOURNAL_TRANSITIONS, current.status))) {
            try { tx.abort(); } catch (_) {}
            resolve({ ok: false, code: "journal-record-identity-or-status-mismatch" });
            return;
          }
          const previousStatus = current ? current.status : null;
          if (!isArchiveJournalTransitionAllowed(previousStatus, nextStatus)) {
            try { tx.abort(); } catch (_) {}
            resolve({ ok: false, code: "invalid-journal-transition", from: previousStatus, to: nextStatus });
            return;
          }
          const record = { archiveKey: key, ownerUserId, archiveId, status: nextStatus, updatedAt: new Date().toISOString(), details: details && typeof details === "object" ? details : null };
          const putRequest = store.put(record);
          putRequest.onsuccess = () => resolve({ ok: true, record });
          putRequest.onerror = () => reject(putRequest.error || new Error("Journal write failed."));
        };
        currentRequest.onerror = () => reject(currentRequest.error || new Error("Journal read failed."));
      });
      if (!result.ok) { await done.catch(() => {}); return result; }
      await done;
      return result;
    } catch (error) {
      return { ok: false, code: "journal-write-failed", message: error && error.message ? error.message : "Journal write failed." };
    } finally { if (db) db.close(); }
  }

  async function readOwnerArchiveJournal(indexedDBApi, ownerUserId, archiveId) {
    if (typeof ownerUserId !== "string" || !ownerUserId.trim() || typeof archiveId !== "string" || !archiveId.trim()) return { ok: false, code: "invalid-archive-identity", readOnly: true };
    let db;
    try {
      db = await openOwnerArchiveDatabase(indexedDBApi);
      const tx = db.transaction(OWNER_ARCHIVE_JOURNAL_STORE, "readonly");
      const done = idbTransactionDone(tx);
      const key = ownerUserId.length + ":" + ownerUserId + archiveId;
      const record = await idbRequest(tx.objectStore(OWNER_ARCHIVE_JOURNAL_STORE).get(key));
      await done;
      if (!record) return { ok: false, code: "journal-not-found", readOnly: true };
      if (record.archiveKey !== key || record.ownerUserId !== ownerUserId ||
          record.archiveId !== archiveId ||
          !Object.prototype.hasOwnProperty.call(ARCHIVE_JOURNAL_TRANSITIONS, record.status)) {
        return { ok: false, code: "journal-record-identity-or-status-mismatch", readOnly: true };
      }
      return { ok: true, record, readOnly: true };
    } catch (error) {
      return { ok: false, code: "journal-read-failed", message: error && error.message ? error.message : "Journal read failed.", readOnly: true };
    } finally { if (db) db.close(); }
  }

  // Keep legacy Blob sources readable, but persist archive/target copies as ArrayBuffer for WebKit ephemeral storage.
  async function prepareJobFileRecordsForIndexedDB(records) {
    return Promise.all(records.map(async record => {
      if (!record || !isBlobValue(record.blob)) return record;
      return Object.assign({}, record, { blob: await record.blob.arrayBuffer() });
    }));
  }

  async function storeOwnerArchiveEnvelope(indexedDBApi, envelope, expected) {
    const sourceVerification = await verifyOwnerArchiveEnvelope(envelope, expected);
    if (!sourceVerification.ok) return { ok: false, code: "source-envelope-not-verified", verification: sourceVerification, readOnly: false };
    let db;
    let archivePersisted = false;
    try {
      db = await openOwnerArchiveDatabase(indexedDBApi);
      const existingJournal = await readOwnerArchiveJournal(indexedDBApi, envelope.ownerUserId, envelope.archiveId);
      if (existingJournal.ok && existingJournal.record.status !== "recovery-required") {
        return { ok: false, code: "archive-journal-already-started", journal: existingJournal.record, readOnly: false };
      }
      if (!existingJournal.ok && existingJournal.code !== "journal-not-found") {
        return { ok: false, code: "archive-journal-read-failed", journal: existingJournal, readOnly: false };
      }
      if (!existingJournal.ok) {
        const prepared = await transitionOwnerArchiveJournal(indexedDBApi, envelope.ownerUserId, envelope.archiveId, "prepared", { sourceVerified: true });
        if (!prepared.ok) return { ok: false, code: "archive-journal-prepare-failed", journal: prepared, readOnly: false };
      }
      const writing = await transitionOwnerArchiveJournal(indexedDBApi, envelope.ownerUserId, envelope.archiveId, "writing", { sourceVerified: true, retry: existingJournal.ok });
      if (!writing.ok) return { ok: false, code: "archive-journal-start-failed", journal: writing, readOnly: false };
      const storedJobFiles = await prepareJobFileRecordsForIndexedDB(envelope.records.jobFiles);
      const storageEnvelope = Object.assign({}, envelope, {
        records: Object.assign({}, envelope.records, { jobFiles: storedJobFiles })
      });
      const record = Object.assign({}, storageEnvelope, { archiveKey: archiveKeyFor(envelope), storedAt: new Date().toISOString() });
      const existingTx = db.transaction(OWNER_ARCHIVE_STORE, "readonly");
      const existingDone = idbTransactionDone(existingTx);
      const existingRecord = await idbRequest(existingTx.objectStore(OWNER_ARCHIVE_STORE).get(record.archiveKey));
      await existingDone;
      if (existingRecord) {
        const existingEnvelope = Object.assign({}, existingRecord);
        delete existingEnvelope.archiveKey;
        delete existingEnvelope.storedAt;
        const existingVerification = await verifyOwnerArchiveEnvelope(existingEnvelope, expected);
        if (!existingVerification.ok) {
          const recovery = await transitionOwnerArchiveJournal(indexedDBApi, envelope.ownerUserId, envelope.archiveId, "recovery-required", { existingArchiveMismatch: true });
          return { ok: false, code: "existing-archive-content-mismatch", persisted: true, verification: existingVerification, journal: recovery, readOnly: false };
        }
        archivePersisted = true;
      } else {
        const tx = db.transaction(OWNER_ARCHIVE_STORE, "readwrite");
        const done = idbTransactionDone(tx);
        const store = tx.objectStore(OWNER_ARCHIVE_STORE);
        let request;
        try {
          request = store.add(record);
        } catch (error) {
          try { tx.abort(); } catch (_) {}
          await done.catch(() => {});
          throw error;
        }
        await idbRequest(request);
        await done;
        archivePersisted = true;
      }
      const storedJournal = await transitionOwnerArchiveJournal(indexedDBApi, envelope.ownerUserId, envelope.archiveId, "stored", { archivePersisted: true });
      if (!storedJournal.ok) return { ok: false, code: "archive-journal-store-failed", persisted: true, journal: storedJournal, readOnly: false };
      const readTx = db.transaction(OWNER_ARCHIVE_STORE, "readonly");
      const readDone = idbTransactionDone(readTx);
      const stored = await idbRequest(readTx.objectStore(OWNER_ARCHIVE_STORE).get(record.archiveKey));
      await readDone;
      if (!stored) { const recovery = await transitionOwnerArchiveJournal(indexedDBApi, envelope.ownerUserId, envelope.archiveId, "recovery-required", { readbackMissing: true }); return { ok: false, code: "archive-readback-missing", persisted: true, journal: recovery, readOnly: false }; }
      const storedEnvelope = Object.assign({}, stored);
      delete storedEnvelope.archiveKey;
      delete storedEnvelope.storedAt;
      const readback = await verifyOwnerArchiveEnvelope(storedEnvelope, expected);
      const journal = await transitionOwnerArchiveJournal(indexedDBApi, envelope.ownerUserId, envelope.archiveId, readback.ok ? "verified" : "recovery-required", { readbackVerified: readback.ok });
      return {
        ok: readback.ok && journal.ok,
        code: readback.ok && journal.ok ? "archive-stored-and-verified" : "archive-readback-verification-failed",
        archiveId: envelope.archiveId,
        ownerUserId: envelope.ownerUserId,
        persisted: true,
        verification: readback,
        readOnly: false
      };
    } catch (error) {
      if (envelope && envelope.ownerUserId && envelope.archiveId) {
        await transitionOwnerArchiveJournal(indexedDBApi, envelope.ownerUserId, envelope.archiveId, "recovery-required", { error: error && error.message ? error.message : "Archive storage failed." }).catch(() => {});
      }
      return { ok: false, code: "archive-storage-failed", message: error && error.message ? error.message : "Archive storage failed.", persisted: archivePersisted, readOnly: false };
    } finally {
      if (db) db.close();
    }
  }

  async function archiveOwnerSources(indexedDBFactory, archiveIndexedDBApi, input) {
    const settings = input || {};
    const protectionProvider = settings.getProtectionSnapshot;
    if (typeof protectionProvider !== "function") {
      return { ok: false, code: "cloud-protection-provider-required", persisted: false, readOnly: true };
    }
    const prepared = await createOwnerArchiveEnvelopeFromSources(indexedDBFactory, settings);
    if (!prepared.ok) return Object.assign({ persisted: false }, prepared);

    const beforePersist = await protectionProvider();
    const expectedGeneration = prepared.cloudProtection.generation;
    if (!beforePersist || beforePersist.status !== "quiesced" ||
        beforePersist.pendingWrites !== 0 || beforePersist.pendingRetries !== 0 ||
        beforePersist.pendingPulls !== 0 ||
        beforePersist.sessionUserId !== prepared.envelope.ownerUserId ||
        beforePersist.ownerUserId !== prepared.envelope.ownerUserId ||
        beforePersist.generation !== expectedGeneration) {
      return { ok: false, code: "cloud-session-changed-before-archive-persist", persisted: false, readOnly: true };
    }

    const expected = {
      ownerUserId: prepared.envelope.ownerUserId,
      archiveId: prepared.envelope.archiveId,
      sources: {
        backups: prepared.envelope.records.backups,
        jobFiles: prepared.envelope.records.jobFiles
      }
    };
    const stored = await storeOwnerArchiveEnvelope(
      archiveIndexedDBApi,
      prepared.envelope,
      expected
    );
    if (!stored.ok) return Object.assign({ prepared: true, persisted: !!stored.persisted }, stored);

    const persistedVerification = await verifyPersistedOwnerArchive(
      archiveIndexedDBApi,
      indexedDBFactory,
      prepared.envelope.ownerUserId,
      prepared.envelope.archiveId,
      protectionProvider
    );
    if (!persistedVerification.ok) {
      return {
        ok: false,
        code: persistedVerification.code,
        archiveId: prepared.envelope.archiveId,
        ownerUserId: prepared.envelope.ownerUserId,
        persisted: true,
        verification: persistedVerification,
        readOnly: true,
        executesMigration: false,
        deletesLegacyData: false
      };
    }

    const afterPersist = await protectionProvider();
    const sessionStillOwned = Boolean(afterPersist &&
      afterPersist.status === "quiesced" &&
      afterPersist.pendingWrites === 0 &&
      afterPersist.pendingRetries === 0 &&
      afterPersist.pendingPulls === 0 &&
      afterPersist.sessionUserId === prepared.envelope.ownerUserId &&
      afterPersist.ownerUserId === prepared.envelope.ownerUserId &&
      afterPersist.generation === expectedGeneration);
    return {
      ok: sessionStillOwned,
      code: sessionStillOwned ? "owner-archive-persisted-and-verified" : "archive-persisted-session-changed-after-write",
      archiveId: prepared.envelope.archiveId,
      ownerUserId: prepared.envelope.ownerUserId,
      persisted: true,
      verification: persistedVerification,
      journalStatus: sessionStillOwned ? "verified" : "verified-owner-bound-session-review-required",
      readOnly: false,
      executesMigration: false,
      deletesLegacyData: false
    };
  }

  async function verifyPersistedOwnerArchive(indexedDBApi, sourceFactory, ownerUserId, archiveId, getProtectionSnapshot) {
    if (typeof ownerUserId !== "string" || !ownerUserId.trim() ||
        typeof archiveId !== "string" || !archiveId.trim() ||
        typeof getProtectionSnapshot !== "function") {
      return { ok: false, code: "invalid-persisted-archive-verification-input", readOnly: true };
    }
    function validProtection(snapshot) {
      return Boolean(snapshot && snapshot.status === "quiesced" &&
        snapshot.pendingWrites === 0 && snapshot.pendingRetries === 0 &&
        snapshot.pendingPulls === 0 && snapshot.sessionUserId === ownerUserId &&
        snapshot.ownerUserId === ownerUserId &&
        typeof snapshot.generation === "string" && snapshot.generation.trim());
    }
    function sameProtection(left, right) {
      return validProtection(left) && validProtection(right) &&
        left.generation === right.generation;
    }
    try {
      const initialProtection = await getProtectionSnapshot();
      if (!validProtection(initialProtection)) {
        return { ok: false, code: "cloud-session-not-quiesced-for-archive-verification", readOnly: true };
      }
      const [journal, stored, inventory] = await Promise.all([
        readOwnerArchiveJournal(indexedDBApi, ownerUserId, archiveId),
        readOwnerArchiveEnvelope(indexedDBApi, ownerUserId, archiveId),
        inspectMigrationReadiness(sourceFactory, ownerUserId)
      ]);
      if (!journal.ok || journal.record.status !== "verified") {
        return { ok: false, code: "owner-archive-journal-not-verified", journal, readOnly: true };
      }
      if (!stored.ok) return { ok: false, code: "owner-archive-record-not-found", stored, readOnly: true };
      if (!inventory.ready || inventory.databases.length !== 2) {
        return { ok: false, code: "live-source-inventory-not-ready", inventory, readOnly: true };
      }
      const [backups, jobFiles] = await Promise.all([
        readDatabaseRecords(sourceFactory, "myshift_auto_backups_v1", "snapshots"),
        readDatabaseRecords(sourceFactory, "myshift_job_file_v1", "files")
      ]);
      const sourceEntries = inventory.databases;
      if (backups.databaseVersion !== sourceEntries[0].sourceVersion ||
          jobFiles.databaseVersion !== sourceEntries[1].sourceVersion) {
        return { ok: false, code: "live-source-version-changed-during-archive-verification", readOnly: true };
      }
      const verification = await verifyOwnerArchiveEnvelope(stored.envelope, {
        ownerUserId,
        archiveId,
        sources: { backups: backups.records, jobFiles: jobFiles.records }
      });
      const finalProtection = await getProtectionSnapshot();
      if (!sameProtection(initialProtection, finalProtection)) {
        return { ok: false, code: "cloud-session-changed-during-persisted-archive-verification", readOnly: true };
      }
      if (!verification.ok) {
        return { ok: false, code: "persisted-owner-archive-content-mismatch", verification, readOnly: true };
      }
      return {
        ok: true,
        code: "persisted-owner-archive-verified",
        ownerArchive: {
          verified: true,
          persisted: true,
          ownerUserId,
          archiveId,
          journalStatus: journal.record.status,
          backupsRecordCount: backups.records.length,
          jobFilesRecordCount: jobFiles.records.length,
          jobFilesBlobCount: sourceEntries[1].blobCount,
          jobFilesBlobBytes: sourceEntries[1].blobBytes
        },
        verification,
        readOnly: true,
        executesMigration: false,
        deletesLegacyData: false
      };
    } catch (error) {
      return {
        ok: false,
        code: "persisted-owner-archive-verification-failed",
        message: error && error.message ? error.message : "Persisted owner archive verification failed.",
        readOnly: true
      };
    }
  }

  async function readOwnerArchiveEnvelope(indexedDBApi, ownerUserId, archiveId) {
    if (typeof ownerUserId !== "string" || !ownerUserId.trim() ||
        typeof archiveId !== "string" || !archiveId.trim()) {
      return { ok: false, code: "invalid-archive-identity", readOnly: true };
    }
    let db;
    try {
      db = await openOwnerArchiveDatabase(indexedDBApi);
      const tx = db.transaction(OWNER_ARCHIVE_STORE, "readonly");
      const done = idbTransactionDone(tx);
      const record = await idbRequest(tx.objectStore(OWNER_ARCHIVE_STORE).get(ownerUserId.length + ":" + ownerUserId + archiveId));
      await done;
      if (!record) return { ok: false, code: "archive-not-found", readOnly: true };
      if (record.archiveKey !== ownerUserId.length + ":" + ownerUserId + archiveId ||
          record.ownerUserId !== ownerUserId || record.archiveId !== archiveId) {
        return { ok: false, code: "archive-record-identity-mismatch", readOnly: true };
      }
      const envelope = Object.assign({}, record);
      delete envelope.archiveKey;
      delete envelope.storedAt;
      return { ok: true, envelope, storedAt: record.storedAt, readOnly: true };
    } catch (error) {
      return { ok: false, code: "archive-read-failed", message: error && error.message ? error.message : "Archive read failed.", readOnly: true };
    } finally {
      if (db) db.close();
    }
  }

  function isExistingTargetMergeSchema(schema) {
    return Boolean(schema && schema.keyPath === "id" &&
      schema.autoIncrement === false && Array.isArray(schema.indexes) &&
      schema.indexes.length === 0);
  }

  async function buildExistingTargetMergePlan(input) {
    const blocked = (code, details) => ({
      ok: false, code, details: details || null, readOnly: true,
      executesMigration: false, overwritesTargetRecords: false,
      deletesSourceRecords: false
    });
    if (!input || typeof input.ownerUserId !== "string" || !input.ownerUserId.trim() ||
        typeof input.archiveId !== "string" || !input.archiveId.trim() ||
        typeof input.jobFileOwnerMarker !== "string" ||
        !input.backups || !input.jobFiles ||
        !Array.isArray(input.backups.sourceRecords) || !Array.isArray(input.backups.targetRecords) ||
        !Array.isArray(input.jobFiles.sourceRecords) || !Array.isArray(input.jobFiles.targetRecords)) {
      return blocked("existing-target-merge-input-invalid");
    }
    const ownerUserId = input.ownerUserId;
    if (!isStableMigrationProtectionSnapshot(input.protection, ownerUserId)) {
      return blocked("existing-target-merge-session-not-quiesced");
    }
    const archive = input.archiveVerification && input.archiveVerification.ownerArchive;
    if (!input.archiveVerification || input.archiveVerification.ok !== true ||
        !archive || archive.verified !== true || archive.persisted !== true ||
        archive.ownerUserId !== ownerUserId || archive.archiveId !== input.archiveId ||
        archive.journalStatus !== "verified") {
      return blocked("existing-target-merge-archive-not-verified");
    }
    if (input.jobFileOwnerMarker !== ownerUserId) {
      return blocked("existing-target-merge-job-file-owner-mismatch");
    }
    const rows = [
      { key: "backups", storeName: "snapshots", sourceName: "myshift_auto_backups_v1", targetPrefix: "myshift_sajat_auto_backups_v1:", value: input.backups },
      { key: "jobFiles", storeName: "files", sourceName: "myshift_job_file_v1", targetPrefix: "myshift_sajat_job_file_v1:", value: input.jobFiles }
    ];
    const plans = {};
    for (const row of rows) {
      const value = row.value;
      const expectedTarget = row.targetPrefix + encodeURIComponent(ownerUserId);
      if (value.sourceName !== row.sourceName || value.targetName !== expectedTarget ||
          value.storeName !== row.storeName ||
          value.sourceVersion !== 1 || value.targetVersion !== 1 ||
          !isExistingTargetMergeSchema(value.sourceSchema) ||
          !isExistingTargetMergeSchema(value.targetSchema)) {
        return blocked("existing-target-merge-schema-or-identity-review-required", { step: row.key });
      }
      const sourceInventory = inspectRecordSet(value.sourceRecords);
      const targetInventory = inspectRecordSet(value.targetRecords);
      if (!sourceInventory.ok || !targetInventory.ok) {
        return blocked("existing-target-merge-record-integrity-review-required", {
          step: row.key, source: sourceInventory, target: targetInventory
        });
      }
      if (row.key === "backups" &&
          value.sourceRecords.some(record => !record || record.ownerId !== ownerUserId)) {
        return blocked("existing-target-merge-backup-owner-mismatch");
      }
      if (row.key === "backups" &&
          value.targetRecords.some(record => !record || record.ownerId !== ownerUserId)) {
        return blocked("existing-target-merge-target-backup-owner-mismatch");
      }
      let comparison;
      try {
        comparison = await compareRecords(value.sourceRecords, value.targetRecords, input.comparisonOptions);
      } catch (error) {
        return blocked("existing-target-merge-comparison-failed", {
          step: row.key, message: String(error && error.message || error)
        });
      }
      if (!comparison || comparison.incomplete !== false ||
          !Array.isArray(comparison.missingIds) || !Array.isArray(comparison.mismatchedIds) ||
          comparison.mismatchedIds.length) {
        return blocked("existing-target-merge-conflict-or-incomplete-comparison", {
          step: row.key, comparison
        });
      }
      const missing = new Set(comparison.missingIds);
      plans[row.key] = {
        sourceName: row.sourceName, targetName: expectedTarget,
        storeName: row.storeName, sourceCount: value.sourceRecords.length,
        targetCount: value.targetRecords.length,
        addCount: missing.size,
        addRecords: value.sourceRecords.filter(record => missing.has(record.id)),
        alreadyPresentCount: value.sourceRecords.length - missing.size - comparison.mismatchedIds.length
      };
    }
    return {
      ok: true, code: "existing-target-merge-preflight-ready",
      ownerUserId, archiveId: input.archiveId,
      strategy: "preflight-all-then-add-only-per-database-transaction-with-external-recovery-journal",
      plans, readOnly: true, executesMigration: false,
      overwritesTargetRecords: false, deletesSourceRecords: false,
      requiresQuiescedOwnerSession: true, requiresRecoveryJournal: true
    };
  }

  const EXISTING_TARGET_MERGE_JOURNAL_DB = "myshift_sajat_existing_target_merge_journal_v1";
  const EXISTING_TARGET_MERGE_JOURNAL_STORE = "merges";

  async function openExistingTargetMergeJournal(factory) {
    const request = factory.open(EXISTING_TARGET_MERGE_JOURNAL_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(EXISTING_TARGET_MERGE_JOURNAL_STORE)) {
        db.createObjectStore(EXISTING_TARGET_MERGE_JOURNAL_STORE, { keyPath: "mergeKey" });
      }
    };
    const db = await idbRequest(request);
    if (!db.objectStoreNames.contains(EXISTING_TARGET_MERGE_JOURNAL_STORE)) {
      db.close();
      throw new Error("Existing-target merge journal schema is incompatible.");
    }
    return db;
  }

  async function writeExistingTargetMergeJournal(factory, input) {
    let db;
    try {
      db = await openExistingTargetMergeJournal(factory);
      const mergeKey = input.ownerUserId.length + ":" + input.ownerUserId + input.archiveId;
      const tx = db.transaction(EXISTING_TARGET_MERGE_JOURNAL_STORE, "readwrite");
      const done = idbTransactionDone(tx);
      const store = tx.objectStore(EXISTING_TARGET_MERGE_JOURNAL_STORE);
      const currentRequest = store.get(mergeKey);
      const result = await new Promise((resolve, reject) => {
        currentRequest.onsuccess = () => {
          const current = currentRequest.result || null;
          if (current && (current.mergeKey !== mergeKey ||
              current.ownerUserId !== input.ownerUserId ||
              current.archiveId !== input.archiveId ||
              current.schemaVersion !== 1)) {
            try { tx.abort(); } catch (_) {}
            resolve({ ok: false, code: "merge-journal-identity-mismatch" });
            return;
          }
          if (current && current.status === "verified" && input.status !== "verified") {
            try { tx.abort(); } catch (_) {}
            resolve({ ok: false, code: "merge-journal-already-verified" });
            return;
          }
          const record = Object.assign({}, current || {}, input, {
            mergeKey, schemaVersion: 1, updatedAt: new Date().toISOString()
          });
          const write = store.put(record);
          write.onsuccess = () => resolve({ ok: true, record });
          write.onerror = () => reject(write.error || new Error("Merge journal write failed."));
        };
        currentRequest.onerror = () => reject(currentRequest.error || new Error("Merge journal read failed."));
      });
      if (!result.ok) { await done.catch(() => {}); return result; }
      await done;
      return result;
    } catch (error) {
      return { ok: false, code: "merge-journal-write-failed", message: String(error && error.message || error) };
    } finally { if (db) db.close(); }
  }

  async function readExistingTargetMergeJournal(factory, ownerUserId, archiveId) {
    let db;
    try {
      db = await openExistingTargetMergeJournal(factory);
      const tx = db.transaction(EXISTING_TARGET_MERGE_JOURNAL_STORE, "readonly");
      const done = idbTransactionDone(tx);
      const key = ownerUserId.length + ":" + ownerUserId + archiveId;
      const record = await idbRequest(tx.objectStore(EXISTING_TARGET_MERGE_JOURNAL_STORE).get(key));
      await done;
      if (!record) return { ok: false, code: "merge-journal-not-found", readOnly: true };
      if (record.mergeKey !== key || record.ownerUserId !== ownerUserId ||
          record.archiveId !== archiveId || record.schemaVersion !== 1) {
        return { ok: false, code: "merge-journal-identity-mismatch", readOnly: true };
      }
      return { ok: true, record, readOnly: true };
    } catch (error) {
      return { ok: false, code: "merge-journal-read-failed", message: String(error && error.message || error), readOnly: true };
    } finally { if (db) db.close(); }
  }

  async function addExistingTargetMergeRecords(factory, plan, ownerUserId, protectionProvider, expectedProtection) {
    let db;
    try {
      const before = await protectionProvider();
      if (!isStableMigrationProtectionSnapshot(before, ownerUserId) ||
          before.generation !== expectedProtection.generation) {
        return { ok: false, code: "merge-session-changed-before-target-write" };
      }
      const known = await factory.databases();
      const entry = (known || []).find(item => item && item.name === plan.targetName);
      if (!entry || entry.version !== 1) return { ok: false, code: "merge-target-missing-or-version-changed" };
      const request = factory.open(plan.targetName);
      const opened = await new Promise((resolve, reject) => {
        request.onupgradeneeded = event => {
          try { event.target.transaction.abort(); } catch (_) {}
          reject(new Error("Merge target open would require a schema upgrade."));
        };
        request.onerror = () => reject(request.error || new Error("Merge target open failed."));
        request.onsuccess = () => resolve(request.result);
      });
      db = opened;
      const stores = Array.from(db.objectStoreNames || []);
      if (db.version !== 1 || stores.length !== 1 || stores[0] !== plan.storeName) {
        return { ok: false, code: "merge-target-schema-changed" };
      }
      if (!Array.isArray(plan.addRecords) || !plan.addRecords.length) {
        return { ok: true, added: 0 };
      }
      const recordsToAdd = plan.storeName === "files"
        ? await prepareJobFileRecordsForIndexedDB(plan.addRecords)
        : plan.addRecords;
      const tx = db.transaction(plan.storeName, "readwrite");
      const done = idbTransactionDone(tx);
      const store = tx.objectStore(plan.storeName);
      for (const record of recordsToAdd) store.add(record);
      await done;
      const after = await protectionProvider();
      if (!isStableMigrationProtectionSnapshot(after, ownerUserId) ||
          after.generation !== expectedProtection.generation) {
        return { ok: false, code: "merge-session-changed-after-target-write", added: plan.addRecords.length };
      }
      return { ok: true, added: plan.addRecords.length };
    } catch (error) {
      return { ok: false, code: "merge-target-transaction-failed", message: String(error && error.message || error) };
    } finally { if (db) db.close(); }
  }

  async function executeExistingTargetMerge(factory, input) {
    const blocked = (code, details) => ({
      ok: false, code, details: details || null,
      overwritesTargetRecords: false, deletesSourceRecords: false
    });
    if (!factory || typeof factory.databases !== "function" || typeof factory.open !== "function" ||
        !input || typeof input.getProtectionSnapshot !== "function" ||
        typeof input.ownerUserId !== "string" || !input.ownerUserId.trim() ||
        typeof input.archiveId !== "string" || !input.archiveId.trim()) {
      return blocked("existing-target-merge-execution-input-invalid");
    }
    const ownerUserId = input.ownerUserId;
    const protectionProvider = input.getProtectionSnapshot;
    let initialProtection;
    try { initialProtection = await protectionProvider(); }
    catch (error) { return blocked("existing-target-merge-protection-unavailable", String(error && error.message || error)); }
    if (!isStableMigrationProtectionSnapshot(initialProtection, ownerUserId)) {
      return blocked("existing-target-merge-session-not-quiesced");
    }

    const journal = await readExistingTargetMergeJournal(factory, ownerUserId, input.archiveId);
    const wasPreviouslyVerified = journal.ok && journal.record.status === "verified";
    if (!journal.ok && journal.code !== "merge-journal-not-found") {
      return blocked("existing-target-merge-journal-unreadable", journal);
    }

    try {
      const archiveJournal = await readOwnerArchiveJournal(factory, ownerUserId, input.archiveId);
      const storedArchive = await readOwnerArchiveEnvelope(factory, ownerUserId, input.archiveId);
      if (!archiveJournal.ok || archiveJournal.record.status !== "verified" || !storedArchive.ok) {
        return blocked("existing-target-merge-archive-unavailable", { archiveJournal, storedArchive });
      }
      const archiveSelfCheck = await verifyOwnerArchiveEnvelope(storedArchive.envelope, {
        ownerUserId, archiveId: input.archiveId,
        sources: storedArchive.envelope.records
      });
      if (!archiveSelfCheck.ok) return blocked("existing-target-merge-archive-content-invalid", archiveSelfCheck);

      const inventory = await factory.databases();
      const expectedRows = expectedForOwner(ownerUserId);
      const loaded = {};
      for (const item of expectedRows) {
        const sourceInfo = (inventory || []).find(row => row && row.name === item.name);
        const targetInfo = (inventory || []).find(row => row && row.name === item.target);
        if (!sourceInfo || !targetInfo || sourceInfo.version !== 1 || targetInfo.version !== 1) {
          return blocked("existing-target-merge-database-inventory-mismatch", { sourceName: item.name, targetName: item.target });
        }
        const [source, target] = await Promise.all([
          readDatabaseRecords(factory, item.name, item.store),
          readDatabaseRecords(factory, item.target, item.store)
        ]);
        if (source.databaseVersion !== 1 || target.databaseVersion !== 1 ||
            source.storeNames.length !== 1 || target.storeNames.length !== 1 ||
            source.storeNames[0] !== item.store || target.storeNames[0] !== item.store ||
            !isExistingTargetMergeSchema(source.storeSchema) ||
            !isExistingTargetMergeSchema(target.storeSchema)) {
          return blocked("existing-target-merge-schema-review-required", { sourceName: item.name, targetName: item.target });
        }
        loaded[item.store === "snapshots" ? "backups" : "jobFiles"] = {
          sourceName: item.name, targetName: item.target, storeName: item.store,
          sourceVersion: source.databaseVersion, targetVersion: target.databaseVersion,
          sourceSchema: source.storeSchema, targetSchema: target.storeSchema,
          sourceRecords: source.records, targetRecords: target.records
        };
      }
      const sourceArchiveCheck = await verifyOwnerArchiveEnvelope(storedArchive.envelope, {
        ownerUserId, archiveId: input.archiveId,
        sources: { backups: loaded.backups.sourceRecords, jobFiles: loaded.jobFiles.sourceRecords }
      });
      if (!sourceArchiveCheck.ok) return blocked("existing-target-merge-live-source-differs-from-archive", sourceArchiveCheck);

      const plan = await buildExistingTargetMergePlan({
        ownerUserId, archiveId: input.archiveId,
        jobFileOwnerMarker: input.jobFileOwnerMarker,
        protection: initialProtection,
        archiveVerification: {
          ok: true,
          ownerArchive: {
            verified: true, persisted: true, ownerUserId,
            archiveId: input.archiveId, journalStatus: "verified"
          }
        },
        backups: loaded.backups, jobFiles: loaded.jobFiles,
        comparisonOptions: input.comparisonOptions
      });
      if (!plan.ok) return blocked(plan.code, plan.details);
      const preWriteProtection = await protectionProvider();
      if (!isStableMigrationProtectionSnapshot(preWriteProtection, ownerUserId) ||
          preWriteProtection.generation !== initialProtection.generation) {
        return blocked("existing-target-merge-session-changed-before-first-write");
      }
      const [latestBackups, latestJobFiles] = await Promise.all([
        readDatabaseRecords(factory, "myshift_auto_backups_v1", "snapshots"),
        readDatabaseRecords(factory, "myshift_job_file_v1", "files")
      ]);
      const [latestBackupCheck, latestJobFileCheck] = await Promise.all([
        compareRecords(loaded.backups.sourceRecords, latestBackups.records),
        compareRecords(loaded.jobFiles.sourceRecords, latestJobFiles.records)
      ]);
      if (latestBackups.databaseVersion !== loaded.backups.sourceVersion ||
          latestJobFiles.databaseVersion !== loaded.jobFiles.sourceVersion ||
          latestBackupCheck.incomplete || latestBackupCheck.missingIds.length ||
          latestBackupCheck.mismatchedIds.length || latestBackupCheck.extraIds.length ||
          latestJobFileCheck.incomplete || latestJobFileCheck.missingIds.length ||
          latestJobFileCheck.mismatchedIds.length || latestJobFileCheck.extraIds.length) {
        return blocked("existing-target-merge-source-changed-after-preflight", {
          latestBackupCheck, latestJobFileCheck
        });
      }
      if (wasPreviouslyVerified) {
        if (plan.plans.backups.addCount || plan.plans.jobFiles.addCount) {
          return blocked("verified-merge-target-drift-review-required", {
            backupMissing: plan.plans.backups.addCount,
            jobFilesMissing: plan.plans.jobFiles.addCount
          });
        }
        return {
          ok: true, code: "existing-target-merge-already-verified",
          ownerUserId, archiveId: input.archiveId,
          backups: { added: 0, total: plan.plans.backups.targetCount },
          jobFiles: { added: 0, total: plan.plans.jobFiles.targetCount },
          journal: journal.record,
          overwritesTargetRecords: false, deletesSourceRecords: false
        };
      }

      const prepared = await writeExistingTargetMergeJournal(factory, {
        ownerUserId, archiveId: input.archiveId, status: "prepared",
        backupStatus: "pending", jobFilesStatus: "pending",
        backupAddCount: plan.plans.backups.addCount,
        jobFilesAddCount: plan.plans.jobFiles.addCount
      });
      if (!prepared.ok) return blocked("existing-target-merge-journal-prepare-failed", prepared);

      const backupWrite = await addExistingTargetMergeRecords(factory, plan.plans.backups, ownerUserId, protectionProvider, initialProtection);
      if (!backupWrite.ok) {
        await writeExistingTargetMergeJournal(factory, {
          ownerUserId, archiveId: input.archiveId, status: "recovery-required",
          backupStatus: "review-required", jobFilesStatus: "pending",
          failureCode: backupWrite.code
        });
        return blocked("existing-target-merge-backups-failed", backupWrite);
      }
      const backupJournal = await writeExistingTargetMergeJournal(factory, {
        ownerUserId, archiveId: input.archiveId, status: "backups-committed",
        backupStatus: "committed", jobFilesStatus: "pending"
      });
      if (!backupJournal.ok) return blocked("existing-target-merge-backup-journal-failed", backupJournal);

      const jobFileWrite = await addExistingTargetMergeRecords(factory, plan.plans.jobFiles, ownerUserId, protectionProvider, initialProtection);
      if (!jobFileWrite.ok) {
        await writeExistingTargetMergeJournal(factory, {
          ownerUserId, archiveId: input.archiveId, status: "recovery-required",
          backupStatus: "committed", jobFilesStatus: "review-required",
          failureCode: jobFileWrite.code
        });
        return blocked("existing-target-merge-job-files-failed", jobFileWrite);
      }
      const jobJournal = await writeExistingTargetMergeJournal(factory, {
        ownerUserId, archiveId: input.archiveId, status: "job-files-committed",
        backupStatus: "committed", jobFilesStatus: "committed"
      });
      if (!jobJournal.ok) return blocked("existing-target-merge-job-file-journal-failed", jobJournal);

      const [backupTargetAfter, jobFileTargetAfter] = await Promise.all([
        readDatabaseRecords(factory, plan.plans.backups.targetName, "snapshots"),
        readDatabaseRecords(factory, plan.plans.jobFiles.targetName, "files")
      ]);
      const [backupVerify, jobFileVerify] = await Promise.all([
        compareRecords(loaded.backups.sourceRecords, backupTargetAfter.records),
        compareRecords(loaded.jobFiles.sourceRecords, jobFileTargetAfter.records)
      ]);
      const finalProtection = await protectionProvider();
      if (!backupVerify || backupVerify.incomplete || backupVerify.missingIds.length ||
          backupVerify.mismatchedIds.length || !jobFileVerify || jobFileVerify.incomplete ||
          jobFileVerify.missingIds.length || jobFileVerify.mismatchedIds.length ||
          !isStableMigrationProtectionSnapshot(finalProtection, ownerUserId) ||
          finalProtection.generation !== initialProtection.generation) {
        await writeExistingTargetMergeJournal(factory, {
          ownerUserId, archiveId: input.archiveId, status: "recovery-required",
          backupStatus: "committed", jobFilesStatus: "committed",
          failureCode: "post-merge-verification-failed"
        });
        return blocked("existing-target-merge-post-verification-failed", { backupVerify, jobFileVerify });
      }
      const verified = await writeExistingTargetMergeJournal(factory, {
        ownerUserId, archiveId: input.archiveId, status: "verified",
        backupStatus: "verified", jobFilesStatus: "verified",
        backupRecordCount: backupTargetAfter.records.length,
        jobFilesRecordCount: jobFileTargetAfter.records.length,
        archiveVerified: true, sourceRetained: true, targetOverwriteUsed: false
      });
      if (!verified.ok) return blocked("existing-target-merge-final-journal-failed", verified);
      return {
        ok: true, code: "existing-target-merge-verified",
        ownerUserId, archiveId: input.archiveId,
        backups: { added: backupWrite.added, total: backupTargetAfter.records.length },
        jobFiles: { added: jobFileWrite.added, total: jobFileTargetAfter.records.length },
        journal: verified.record,
        overwritesTargetRecords: false, deletesSourceRecords: false
      };
    } catch (error) {
      await writeExistingTargetMergeJournal(factory, {
        ownerUserId, archiveId: input.archiveId, status: "recovery-required",
        failureCode: "existing-target-merge-unhandled-error",
        failureMessage: String(error && error.message || error)
      });
      return blocked("existing-target-merge-execution-failed", String(error && error.message || error));
    }
  }

  function validateMigrationLifecycleJournal(journal) {
    const invalid = (status, state) => ({
      ok: false, status, state: state || "invalid",
      committed: false, readOnly: true
    });
    if (!journal || typeof journal !== "object" ||
        journal.schemaVersion !== 1 ||
        typeof journal.migrationId !== "string" || !journal.migrationId.trim() ||
        typeof journal.ownerUserId !== "string" || !journal.ownerUserId.trim() ||
        typeof journal.archiveId !== "string" || !journal.archiveId.trim() ||
        !Array.isArray(journal.events) || journal.events.length < 1 ||
        journal.events.length > 32) return invalid("invalid-lifecycle-journal");
    const sequence = [
      "prepared", "target-created", "records-copied",
      "target-verified", "restore-verified", "committed"
    ];
    let state = "new";
    let previousTime = -Infinity;
    const seen = new Set();
    for (let index = 0; index < journal.events.length; index += 1) {
      const event = journal.events[index];
      if (!event || event.sequence !== index + 1 ||
          typeof event.eventId !== "string" || !event.eventId.trim() ||
          seen.has(event.eventId) ||
          event.migrationId !== journal.migrationId ||
          event.ownerUserId !== journal.ownerUserId ||
          event.archiveId !== journal.archiveId ||
          typeof event.timestamp !== "string" ||
          !Number.isFinite(Date.parse(event.timestamp)) ||
          Date.parse(event.timestamp) < previousTime) {
        return invalid("invalid-lifecycle-event", state);
      }
      const next = event.state;
      if (next === "recovery-required") {
        if (state === "new" || state === "committed") return invalid("invalid-lifecycle-transition", state);
      } else {
        const expectedIndex = state === "new" ? 0 : sequence.indexOf(state) + 1;
        if (next !== sequence[expectedIndex] || expectedIndex < 0) {
          return invalid("invalid-lifecycle-transition", state);
        }
      }
      if (state === "recovery-required") return invalid("event-after-recovery-required", state);
      state = next;
      previousTime = Date.parse(event.timestamp);
      seen.add(event.eventId);
    }
    return {
      ok: true,
      status: state === "committed" ? "committed" :
        state === "recovery-required" ? "recovery-required" : "incomplete",
      state,
      committed: state === "committed",
      requiresRestoreVerification: state !== "committed" && state !== "recovery-required",
      eventCount: journal.events.length,
      readOnly: true
    };
  }

  global.MYSHIFT_INDEXEDDB_MIGRATION = Object.freeze({ executeExistingTargetMerge, readExistingTargetMergeJournal, buildExistingTargetMergePlan, validateLegacySourceOwnership, isSupportedLegacyStoreSchema, inspectIndexedDB, readDatabaseRecords, inspectRecordSet, inspectMigrationReadiness, inspectExistingMigrationTargets, buildIndexedDBCopyPlan, compareRecords, createOwnerArchiveEnvelope, createOwnerArchiveEnvelopeFromSources, archiveOwnerSources, verifyOwnerArchiveEnvelope, verifyPersistedOwnerArchive, storeOwnerArchiveEnvelope, readOwnerArchiveEnvelope, transitionOwnerArchiveJournal, readOwnerArchiveJournal, isArchiveJournalTransitionAllowed, isComparisonSafeForMigration, isIndexedDBInventorySafeForMigration, isCompleteMigrationPreflight, isMigrationPreflightRevalidated, classifyMigrationAttempt, classifyMigrationTarget, classifyMigrationRecovery, classifyMigrationRecoveryAttempt, isMigrationCompletionVerified, validateMigrationJournal, validateMigrationJournalTransitions, isMigrationJournalConsistentWithVerification, isMigrationVerificationFresh, createMigrationVerificationSnapshot, isMigrationVerificationSnapshotUnchanged, validateMigrationLifecycleJournal });
})(window);
