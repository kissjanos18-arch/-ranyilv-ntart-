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
function load() {
  const window = {};
  vm.runInNewContext(source, { window, globalThis: window });
  return window.MYSHIFT_PERSONAL_MIGRATION_COORDINATOR;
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
    indexedDBPreflightSafe: true,
    indexedDBPreflightRevalidated: true,
    jobFilesBlobVerified: true,
    cloudSyncQuiesced: true,
    ownerAndBaselineTransitionVerified: true
  };
}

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
  const gates = [
    "indexedDBPreflightSafe", "indexedDBPreflightRevalidated",
    "jobFilesBlobVerified", "cloudSyncQuiesced", "ownerAndBaselineTransitionVerified"
  ];
  for (const gate of gates) {
    const input = readyInput();
    input[gate] = false;
    const result = load().buildPersonalMigrationReadiness(input);
    assert.equal(result.ready, false, gate);
    assert.ok(result.reasons.length > 0, gate);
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
  input.jobFilesBlobVerified = false;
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
