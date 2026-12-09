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

    if (input.indexedDBPreflightSafe !== true) reasons.push("indexeddb-preflight-incomplete");
    if (input.indexedDBPreflightRevalidated !== true) reasons.push("indexeddb-preflight-not-revalidated");
    if (input.jobFilesBlobVerified !== true) reasons.push("job-file-blob-verification-missing");
    if (input.cloudSyncQuiesced !== true) reasons.push("cloud-sync-not-quiesced");
    if (input.ownerAndBaselineTransitionVerified !== true) reasons.push("owner-baseline-transition-not-verified");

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
