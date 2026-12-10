/*
 * Run from repository root:
 *   node --test apps/sajat/storage-migration.test.js
 *
 * Uses only Node.js built-ins. Does not access browser storage or real user data.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const source = fs.readFileSync(
  path.join(__dirname, "storage-migration.js"),
  "utf8"
);

function createStorage(initial = {}, options = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      if (options.failSetKey === key) {
        throw new Error("quota/write failure");
      }
      values.set(key, String(value));
    },
    removeItem(key) {
      if (options.failRemoveKey === key) {
        throw new Error("rollback failure");
      }
      values.delete(key);
    },
    get length() { return values.size; },
    key(index) { return Array.from(values.keys())[index] ?? null; },
    snapshot() {
      return Object.fromEntries(values.entries());
    }
  };
}

function loadMigration() {
  const window = {};
  vm.runInNewContext(source, { window });
  return window.MYSHIFT_STORAGE_MIGRATION;
}

test("personal storage readiness inventory is read-only and hides values", () => {
  const migration = loadMigration();
  let writes = 0;
  const values = new Map([
    ["works", '[{"hours":8}]'],
    ["settings", '{"rate":3000}'],
    ["myshift_sajat_settings", '{"rate":3200}']
  ]);
  const storage = {
    get length() { return values.size; },
    key(index) { return Array.from(values.keys())[index] ?? null; },
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem() { writes += 1; },
    removeItem() { writes += 1; }
  };
  const report = migration.inspectPersonalStorageReadiness(storage);
  assert.equal(report.readOnly, true);
  assert.equal(report.contentExposed, false);
  assert.equal(report.ok, false);
  assert.equal(report.rows.find(row => row.legacyKey === "works").legacyLength, 13);
  assert.equal(report.rows.find(row => row.legacyKey === "settings").status, "target-conflict");
  assert.equal(writes, 0);
  assert.equal(values.get("works"), '[{"hours":8}]');
});

test("personal storage readiness includes the complete explicit key mapping", () => {
  const migration = loadMigration();
  const storage = createStorage({});
  const report = migration.inspectPersonalStorageReadiness(storage);
  assert.deepEqual(
    Array.from(report.rows, row => [row.legacyKey, row.targetKey]),
    [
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
    ]
  );
  assert.ok(report.rows.every(row => row.status === "legacy-missing"));
  assert.equal(report.archives.supported, true);
  assert.equal(report.archives.entries.length, 0);
  assert.deepEqual(
    Array.from(report.nativeKeys, row => [row.key, row.exists, row.status]),
    [["myshift_sajat_last_workspace_v1", false, "not-yet-created"]]
  );
  assert.equal(report.readOnly, true);
});

test("personal readiness inventories existing native workspace state without exposing its value", () => {
  const migration = loadMigration();
  const storage = createStorage({
    myshift_sajat_last_workspace_v1: "personal"
  });
  const report = migration.inspectPersonalStorageReadiness(storage);
  assert.deepEqual(
    Array.from(report.nativeKeys, row => [row.key, row.exists, row.valueLength, row.status]),
    [["myshift_sajat_last_workspace_v1", true, 8, "native-personal-key"]]
  );
  assert.equal(JSON.stringify(report).includes("personal"), false);
  assert.equal(report.readOnly, true);
});

test("copies legacy values and preserves every legacy key", () => {
  const migration = loadMigration();
  const storage = createStorage({ works: '[{"hours":8}]', settings: '{"rate":3000}' });

  const result = migration.copyLocalStorage(storage, {
    works: "myshift_sajat_works",
    settings: "myshift_sajat_settings"
  });

  assert.equal(result.ok, true);
  assert.equal(result.legacyKeysDeleted, 0);
  assert.equal(storage.getItem("works"), '[{"hours":8}]');
  assert.equal(storage.getItem("settings"), '{"rate":3000}');
  assert.equal(storage.getItem("myshift_sajat_works"), '[{"hours":8}]');
  assert.equal(storage.getItem("myshift_sajat_settings"), '{"rate":3000}');
});

test("stops before writing when a target contains different data", () => {
  const migration = loadMigration();
  const storage = createStorage({
    works: "legacy",
    myshift_sajat_works: "different"
  });

  assert.throws(
    () => migration.copyLocalStorage(storage, {
      works: "myshift_sajat_works"
    }),
    /az új kulcs már eltérő adatot tartalmaz/i
  );
  assert.deepEqual(storage.snapshot(), {
    works: "legacy",
    myshift_sajat_works: "different"
  });
});

test("reports missing legacy keys and does not create empty targets", () => {
  const migration = loadMigration();
  const storage = createStorage({ settings: "ok" });

  const inspection = migration.inspectLocalStorage(storage, {
    works: "myshift_sajat_works",
    settings: "myshift_sajat_settings"
  });
  assert.equal(inspection.rows[0].status, "legacy-missing");
  assert.equal(inspection.rows[1].status, "ready-to-copy");

  const result = migration.copyLocalStorage(storage, {
    works: "myshift_sajat_works",
    settings: "myshift_sajat_settings"
  });
  assert.equal(result.copied[0].status, "legacy-missing");
  assert.equal(storage.getItem("myshift_sajat_works"), null);
  assert.equal(storage.getItem("myshift_sajat_settings"), "ok");
});

test("rolls back targets created earlier in the same failed run", () => {
  const migration = loadMigration();
  const storage = createStorage(
    { works: "work-data", settings: "settings-data" },
    { failSetKey: "myshift_sajat_settings" }
  );

  assert.throws(
    () => migration.copyLocalStorage(storage, {
      works: "myshift_sajat_works",
      settings: "myshift_sajat_settings"
    }),
    /quota\/write failure/
  );
  assert.equal(storage.getItem("works"), "work-data");
  assert.equal(storage.getItem("settings"), "settings-data");
  assert.equal(storage.getItem("myshift_sajat_works"), null);
  assert.equal(storage.getItem("myshift_sajat_settings"), null);
});

test("rejects ambiguous or unsafe key mappings", () => {
  const migration = loadMigration();
  const storage = createStorage({ works: "x", settings: "y" });

  assert.throws(
    () => migration.inspectLocalStorage(storage, {
      works: "myshift_sajat_data",
      settings: "myshift_sajat_data"
    }),
    /ugyanarra az új kulcsra/
  );
  assert.throws(
    () => migration.copyLocalStorage(storage, { works: "works" }),
    /nem lehet azonos/
  );
});

test("re-running a completed migration is idempotent", () => {
  const migration = loadMigration();
  const storage = createStorage({ works: "same-data" });
  const mapping = { works: "myshift_sajat_works" };

  const first = migration.copyLocalStorage(storage, mapping);
  const second = migration.copyLocalStorage(storage, mapping);

  assert.equal(first.copied[0].status, "copied");
  assert.equal(second.copied[0].status, "already-migrated");
  assert.equal(storage.getItem("myshift_sajat_works"), "same-data");
  assert.equal(storage.getItem("works"), "same-data");
});

test("rolls back a newly created target if a concurrent change is detected", () => {
  const migration = loadMigration();
  const values = new Map([["works", "legacy"]]);
  let targetReads = 0;
  const storage = {
    getItem(key) {
      if (key === "myshift_sajat_works") {
        targetReads += 1;
        return targetReads === 1 ? null : "concurrent-data";
      }
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); }
  };

  assert.throws(
    () => migration.copyLocalStorage(storage, { works: "myshift_sajat_works" }),
    /az új kulcs időközben eltérő adatot kapott/
  );
  assert.equal(values.has("myshift_sajat_works"), false);
  assert.equal(values.get("works"), "legacy");
});


test("importing the helper performs no storage access or migration", () => {
  const window = {};
  let touched = false;
  const guardedStorage = {
    getItem() { touched = true; throw new Error("unexpected read"); },
    setItem() { touched = true; throw new Error("unexpected write"); },
    removeItem() { touched = true; throw new Error("unexpected delete"); }
  };
  vm.runInNewContext(source, { window, localStorage: guardedStorage });
  assert.equal(touched, false);
  assert.equal(typeof window.MYSHIFT_STORAGE_MIGRATION.copyLocalStorage, "function");
});

test("reports rollback failures without hiding the original write error", () => {
  const migration = loadMigration();
  const storage = createStorage(
    { works: "work-data", settings: "settings-data" },
    {
      failSetKey: "myshift_sajat_settings",
      failRemoveKey: "myshift_sajat_works"
    }
  );

  let caught;
  try {
    migration.copyLocalStorage(storage, {
      works: "myshift_sajat_works",
      settings: "myshift_sajat_settings"
    });
  } catch (error) {
    caught = error;
  }

  assert.match(caught.message, /quota\/write failure/);
  assert.equal(caught.rollbackErrors.length, 1);
  assert.equal(caught.rollbackErrors[0].targetKey, "myshift_sajat_works");
  assert.equal(storage.getItem("works"), "work-data");
  assert.equal(storage.getItem("settings"), "settings-data");
});


test("preflight conflict prevents every write in a multi-key migration", () => {
  const migration = loadMigration();
  const storage = createStorage({
    works: "work-data",
    settings: "legacy-settings",
    myshift_sajat_settings: "different-settings"
  });
  let writes = 0;
  const originalSet = storage.setItem.bind(storage);
  storage.setItem = (key, value) => { writes += 1; originalSet(key, value); };

  assert.throws(() => migration.copyLocalStorage(storage, {
    works: "myshift_sajat_works",
    settings: "myshift_sajat_settings"
  }), /eltérő adatot tartalmaz/i);
  assert.equal(writes, 0);
  assert.equal(storage.getItem("myshift_sajat_works"), null);
  assert.equal(storage.getItem("works"), "work-data");
});

test("rollback does not delete a target changed by another tab", () => {
  const migration = loadMigration();
  const values = new Map([["works", "work-data"], ["settings", "settings-data"]]);
  const storage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) {
      values.set(key, String(value));
      if (key === "myshift_sajat_works") values.set(key, "concurrent-update");
      if (key === "myshift_sajat_settings") throw new Error("quota/write failure");
    },
    removeItem(key) { values.delete(key); }
  };

  let caught;
  try {
    migration.copyLocalStorage(storage, {
      works: "myshift_sajat_works",
      settings: "myshift_sajat_settings"
    });
  } catch (error) {
    caught = error;
  }

  assert.match(caught.message, /ellenőrzése sikertelen/i);
  assert.equal(values.get("myshift_sajat_works"), "concurrent-update");
  assert.equal(caught.rollbackSkipped.length, 1);
  assert.equal(caught.rollbackSkipped[0].targetKey, "myshift_sajat_works");
  assert.equal(values.get("works"), "work-data");
});


test("personal archive inventory is read-only and maps owner/timestamp suffixes", () => {
  const migration = loadMigration();
  const storage = createStorage({
    "myshift_local_archive_v1:owner-a:100": '{"works":[]}',
    "myshift_local_archive_v1:owner-b:200": '{"works":[1]}'
  });
  const before = storage.snapshot();
  const report = migration.inspectPersonalStorageReadiness(storage);
  assert.equal(report.archives.ok, true);
  assert.deepEqual(
    Array.from(report.archives.entries, row => [row.legacyKey, row.targetKey, row.status]),
    [
      ["myshift_local_archive_v1:owner-a:100", "myshift_sajat_local_archive_v1:owner-a:100", "ready-to-copy"],
      ["myshift_local_archive_v1:owner-b:200", "myshift_sajat_local_archive_v1:owner-b:200", "ready-to-copy"]
    ]
  );
  assert.deepEqual(storage.snapshot(), before);
});

test("personal archive copy preserves originals and is idempotent", () => {
  const migration = loadMigration();
  const storage = createStorage({
    "myshift_local_archive_v1:owner-a:100": '{"snapshot":"A"}'
  });
  const first = migration.copyPrefixedLocalStorage(storage, "myshift_local_archive_v1:", "myshift_sajat_local_archive_v1:");
  const second = migration.copyPrefixedLocalStorage(storage, "myshift_local_archive_v1:", "myshift_sajat_local_archive_v1:");
  assert.equal(first.copied[0].status, "copied");
  assert.equal(second.copied[0].status, "already-migrated");
  assert.equal(storage.getItem("myshift_local_archive_v1:owner-a:100"), '{"snapshot":"A"}');
  assert.equal(storage.getItem("myshift_sajat_local_archive_v1:owner-a:100"), '{"snapshot":"A"}');
});

test("personal archive conflict blocks every archive write", () => {
  const migration = loadMigration();
  const storage = createStorage({
    "myshift_local_archive_v1:owner-a:100": "legacy-A",
    "myshift_local_archive_v1:owner-b:200": "legacy-B",
    "myshift_sajat_local_archive_v1:owner-b:200": "different-B"
  });
  assert.throws(
    () => migration.copyPrefixedLocalStorage(storage, "myshift_local_archive_v1:", "myshift_sajat_local_archive_v1:"),
    /előellenőrzése nem biztonságos/
  );
  assert.equal(storage.getItem("myshift_sajat_local_archive_v1:owner-a:100"), null);
  assert.equal(storage.getItem("myshift_sajat_local_archive_v1:owner-b:200"), "different-B");
});

test("personal archive rollback preserves a concurrently changed destination", () => {
  const migration = loadMigration();
  const values = new Map([
    ["myshift_local_archive_v1:owner-a:100", "A"],
    ["myshift_local_archive_v1:owner-b:200", "B"]
  ]);
  const storage = {
    get length() { return values.size; },
    key(index) { return Array.from(values.keys())[index] ?? null; },
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) {
      values.set(key, String(value));
      if (key.endsWith("owner-b:200")) {
        values.set("myshift_sajat_local_archive_v1:owner-a:100", "concurrent-A");
        throw new Error("quota/write failure");
      }
    },
    removeItem(key) { values.delete(key); }
  };
  let caught;
  try {
    migration.copyPrefixedLocalStorage(storage, "myshift_local_archive_v1:", "myshift_sajat_local_archive_v1:");
  } catch (error) { caught = error; }
  assert.match(caught.message, /quota\/write failure/);
  assert.equal(values.get("myshift_sajat_local_archive_v1:owner-a:100"), "concurrent-A");
  assert.equal(caught.rollbackSkipped.length, 1);
});


test("personal archive copy aborts and rolls back if a later source changes concurrently", () => {
  const migration = loadMigration();
  const values = new Map([
    ["myshift_local_archive_v1:owner-a:100", "archive-A"],
    ["myshift_local_archive_v1:owner-b:200", "archive-B"]
  ]);
  const storage = {
    get length() { return values.size; },
    key(index) { return Array.from(values.keys())[index] ?? null; },
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) {
      values.set(key, String(value));
      if (key.endsWith("owner-a:100")) {
        values.set("myshift_local_archive_v1:owner-b:200", "concurrent-B");
      }
    },
    removeItem(key) { values.delete(key); }
  };

  assert.throws(
    () => migration.copyPrefixedLocalStorage(
      storage, "myshift_local_archive_v1:", "myshift_sajat_local_archive_v1:"
    ),
    /forrása másolás közben megváltozott/
  );
  assert.equal(values.get("myshift_local_archive_v1:owner-a:100"), "archive-A");
  assert.equal(values.get("myshift_local_archive_v1:owner-b:200"), "concurrent-B");
  assert.equal(values.has("myshift_sajat_local_archive_v1:owner-a:100"), false);
  assert.equal(values.has("myshift_sajat_local_archive_v1:owner-b:200"), false);
});


test("personal archive helper rejects overlapping namespaces and oversized inventories", () => {
  const migration = loadMigration();
  const storage = createStorage({ "archive:one": "x" });
  assert.equal(
    migration.inspectPrefixedLocalStorage(storage, "archive:", "archive:new:").status,
    "unsupported-storage-interface"
  );
  const oversized = {
    get length() { return 10001; },
    key() { throw new Error("must not enumerate oversized storage"); },
    getItem() { throw new Error("must not read oversized storage"); }
  };
  assert.equal(
    migration.inspectPrefixedLocalStorage(oversized, "archive:", "personal:").status,
    "archive-entry-limit-exceeded"
  );
});
