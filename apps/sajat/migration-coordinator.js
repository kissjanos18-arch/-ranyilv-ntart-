/* Read-only policy coordinator for the personal PWA storage migration. */
(function (global) {
  "use strict";

  const REQUIRED_KEYS = Object.freeze([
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
  ]);

  function buildPersonalMigrationReadiness(input) {
    const reasons = [];
    if (!input || typeof input !== "object") {
      return Object.freeze({ ready: false, status: "invalid-input", reasons: Object.freeze(["missing-input"]) });
    }

    const local = input.localStorageReport;
    if (!local || local.readOnly !== true || local.contentExposed !== false || !Array.isArray(local.rows)) {
      reasons.push("local-storage-report-invalid");
    } else {
      const byLegacy = new Map(local.rows.map(row => [row && row.legacyKey, row]));
      for (const [legacyKey, targetKey] of REQUIRED_KEYS) {
        const row = byLegacy.get(legacyKey);
        if (!row || row.targetKey !== targetKey ||
            !["legacy-missing", "ready-to-copy", "already-migrated"].includes(row.status)) {
          reasons.push("local-storage-key-not-ready:" + legacyKey);
        }
      }
      if (local.rows.length !== REQUIRED_KEYS.length) reasons.push("unexpected-local-storage-key-set");
      const archives = local.archives;
      if (!archives || archives.readOnly !== true || archives.supported !== true ||
          archives.ok !== true || !Array.isArray(archives.entries) ||
          archives.entries.some(entry => !entry || !["ready-to-copy", "already-migrated"].includes(entry.status))) {
        reasons.push("personal-archives-not-ready");
      }
    }

    const indexedDB = input.indexedDB;
    const migrationOwnerId = input.cloudSync && input.cloudSync.sessionUserId;
    const ownerSuffix = typeof migrationOwnerId === "string" && migrationOwnerId.trim()
      ? encodeURIComponent(migrationOwnerId) : null;
    const expectedDatabases = ownerSuffix ? [
      ["myshift_auto_backups_v1", "myshift_sajat_auto_backups_v1:" + ownerSuffix, "snapshots"],
      ["myshift_job_file_v1", "myshift_sajat_job_file_v1:" + ownerSuffix, "files"]
    ] : [
      ["myshift_auto_backups_v1", "myshift_sajat_auto_backups_v1", "snapshots"],
      ["myshift_job_file_v1", "myshift_sajat_job_file_v1", "files"]
    ];
    const indexedEntries = Array.isArray(indexedDB && indexedDB.databases) ? indexedDB.databases : [];
    const indexedBySource = new Map(indexedEntries.map(entry => [entry && entry.sourceName, entry]));
    const indexedInventoryValid = indexedEntries.length === 2 && indexedBySource.size === 2 &&
      expectedDatabases.every(([sourceName]) => indexedBySource.has(sourceName));
    if (!indexedDB || indexedDB.safe !== true || indexedDB.revalidated !== true ||
        !indexedInventoryValid ||
        expectedDatabases.some(([sourceName, targetName, storeName]) => {
          const entry = indexedBySource.get(sourceName);
          return !entry || entry.targetName !== targetName || entry.storeName !== storeName ||
            entry.sourceExists !== true || entry.targetExists !== false ||
            entry.status !== "inspected-ready" ||
            !Number.isSafeInteger(entry.recordCount) || entry.recordCount < 0 ||
            !Number.isSafeInteger(entry.uniqueIdCount) || entry.uniqueIdCount !== entry.recordCount ||
            entry.missingIdCount !== 0 || !Array.isArray(entry.duplicateIds) ||
            entry.duplicateIds.length !== 0 || !Number.isSafeInteger(entry.blobCount) ||
            entry.blobCount < 0 || !Number.isSafeInteger(entry.blobBytes) || entry.blobBytes < 0;
        })) reasons.push("indexeddb-preflight-incomplete-or-stale");
    if (!indexedDB || indexedDB.revalidated !== true ||
        typeof indexedDB.sourceRevision !== "string" || !indexedDB.sourceRevision.trim() ||
        typeof indexedDB.targetRevision !== "string" || !indexedDB.targetRevision.trim()) {
      reasons.push("indexeddb-preflight-not-revalidated");
    }
    if (!indexedDB || indexedDB.jobFilesBlobVerified !== true ||
        !Number.isSafeInteger(indexedDB.verifiedBlobCount) ||
        !Number.isSafeInteger(indexedDB.verifiedBlobBytes) ||
        !indexedBySource.get("myshift_job_file_v1") ||
        indexedDB.verifiedBlobCount !== indexedBySource.get("myshift_job_file_v1").blobCount ||
        indexedDB.verifiedBlobBytes !== indexedBySource.get("myshift_job_file_v1").blobBytes) {
      reasons.push("job-file-blob-verification-missing");
    }
    const sync = input.cloudSync;
    const generationValid = typeof (sync && sync.generation) === "string" && !!sync.generation.trim();
    const quiesced = !!sync && (sync.state === "quiesced" || (sync.state === undefined && sync.status === "quiesced"));
    if (!sync || !quiesced ||
        sync.activeOperations !== 0 ||
        sync.pendingWrites !== 0 || sync.pendingRetries !== 0 ||
        sync.pendingPulls !== 0 || sync.pendingApplies !== 0 ||
        sync.pendingPolls !== 0 || sync.pendingTimers !== 0 ||
        sync.quiesceComplete !== true || sync.migrationAllowed !== true ||
        sync.syncAllowed !== false || sync.failClosed !== true ||
        typeof sync.sessionUserId !== "string" || !sync.sessionUserId.trim() ||
        typeof sync.ownerUserId !== "string" || sync.ownerUserId !== sync.sessionUserId ||
        !generationValid) {
      reasons.push("cloud-sync-not-quiesced");
    }
    const ownerArchive = input.ownerArchive;
    if (!ownerArchive || ownerArchive.verified !== true || ownerArchive.persisted !== true ||
        ownerArchive.journalStatus !== "verified" ||
        typeof ownerArchive.ownerUserId !== "string" ||
        ownerArchive.ownerUserId !== (sync && sync.sessionUserId) ||
        typeof ownerArchive.archiveId !== "string" || !ownerArchive.archiveId.trim() ||
        !indexedDB || !Array.isArray(indexedDB.databases) ||
        ownerArchive.backupsRecordCount !== indexedBySource.get("myshift_auto_backups_v1")?.recordCount ||
        ownerArchive.jobFilesRecordCount !== indexedBySource.get("myshift_job_file_v1")?.recordCount ||
        ownerArchive.jobFilesBlobCount !== indexedBySource.get("myshift_job_file_v1")?.blobCount ||
        ownerArchive.jobFilesBlobBytes !== indexedBySource.get("myshift_job_file_v1")?.blobBytes) {
      reasons.push("persisted-owner-archive-not-verified");
    }
    const copyPlan = input.copyPlan;
    if (!copyPlan || copyPlan.ok !== true ||
        copyPlan.code !== "indexeddb-copy-plan-ready" ||
        copyPlan.readOnly !== true || copyPlan.executesMigration !== false ||
        copyPlan.createsTargets !== false || copyPlan.deletesLegacyData !== false ||
        copyPlan.ownerUserId !== (sync && sync.sessionUserId) ||
        copyPlan.archiveId !== (ownerArchive && ownerArchive.archiveId) ||
        copyPlan.protectionGeneration !== (sync && sync.generation) ||
        !Array.isArray(copyPlan.databases) || copyPlan.databases.length !== 2 ||
        new Map(copyPlan.databases.map(entry => [entry && entry.sourceName, entry])).size !== 2 ||
        expectedDatabases.some(([sourceName, targetName, storeName]) => {
          const entry = copyPlan.databases.find(candidate => candidate && candidate.sourceName === sourceName);
          return !entry || entry.targetName !== targetName || entry.storeName !== storeName ||
            !Number.isSafeInteger(entry.sourceVersion) || entry.sourceVersion < 1 ||
            entry.recordCount !== indexedBySource.get(sourceName)?.recordCount ||
            !entry.storeSchema || entry.storeSchema.keyPath === null ||
            !Array.isArray(entry.storeSchema.indexes);
        })) {
      reasons.push("indexeddb-copy-plan-not-verified");
    }

    const ownership = input.ownerBaseline;
    if (!ownership || ownership.verified !== true ||
        ownership.ownerUserId !== (sync && sync.sessionUserId) ||
        typeof ownership.baselineRevision !== "string" || !ownership.baselineRevision.trim() ||
        ownership.localOwnerPreserved !== true || ownership.cloudBaselinePreserved !== true) {
      reasons.push("owner-baseline-transition-not-verified");
    }

    return Object.freeze({
      ready: reasons.length === 0,
      status: reasons.length === 0 ? "ready-for-explicit-migration-review" : "blocked",
      reasons: Object.freeze(reasons),
      readOnly: true,
      executesMigration: false,
      deletesLegacyData: false
    });
  }

  global.MYSHIFT_PERSONAL_MIGRATION_COORDINATOR = Object.freeze({
    buildPersonalMigrationReadiness
  });
})(typeof window !== "undefined" ? window : globalThis);
