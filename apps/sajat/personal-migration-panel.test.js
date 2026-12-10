/*
 * Read-only UI behavior tests. No browser storage or real IndexedDB is accessed.
 * Run from repository root with the SAJÁT storage migration test workflow.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "personal-migration-panel.js"), "utf8");

function loadPanel(report, runtimeUserId = "user-1") {
  const handlers = {};
  const output = {
    children: [],
    replaceChildren() { this.children = []; },
    appendChild(node) { this.children.push(node); }
  };
  const button = {
    disabled: false,
    textContent: "",
    addEventListener(type, handler) { handlers[type] = handler; }
  };
  const window = {
    indexedDB: {},
    MYSHIFT_SAJAT_OWNER_SESSION: {
      getState: () => ({ ready: true, ownerId: "user-1" })
    },
    MYSHIFT_RUNTIME: { ready: true, user: { id: runtimeUserId } },
    MYSHIFT_INDEXEDDB_MIGRATION: {
      inspectMigrationReadiness: async () => report,
      copyIndexedDBTargets() { throw new Error("copy must never run from the read-only panel"); },
      archiveOwnerSources() { throw new Error("archive must never run from the read-only panel"); }
    }
  };
  const document = {
    getElementById(id) {
      return id === "personalMigrationInspect" ? button :
        id === "personalMigrationReport" ? output : null;
    },
    createElement() { return { textContent: "", className: "" }; }
  };
  vm.runInNewContext(source, { window, document, String, Number, Array, Promise });
  return { button, output, click: handlers.click };
}

test("read-only migration panel displays both verified source inventories without invoking writes", async () => {
  const panel = loadPanel({
    supported: true, readOnly: true, ready: true,
    databases: [
      { sourceName: "myshift_auto_backups_v1", targetName: "myshift_sajat_auto_backups_v1", status: "inspected-ready", recordCount: 2, blobCount: 0, blobBytes: 0 },
      { sourceName: "myshift_job_file_v1", targetName: "myshift_sajat_job_file_v1", status: "inspected-ready", recordCount: 3, blobCount: 2, blobBytes: 4096 }
    ]
  });
  await panel.click();
  const text = panel.output.children.map(node => node.textContent).join("\n");
  assert.match(text, /myshift_auto_backups_v1/);
  assert.match(text, /myshift_job_file_v1/);
  assert.match(text, /Tulajdonosi munkamenet: ellenőrizve/);
  assert.match(text, /archiválás, szinkronvédelem és másolási terv továbbra is szükséges/);
  assert.equal(panel.button.disabled, false);
  assert.equal(panel.button.textContent, "IndexedDB-források ellenőrzése");
});

test("read-only migration panel blocks a source inventory with an existing target", async () => {
  const panel = loadPanel({
    supported: true, readOnly: true, ready: false,
    databases: [
      { sourceName: "myshift_auto_backups_v1", targetName: "myshift_sajat_auto_backups_v1", status: "target-exists-review-required" },
      { sourceName: "myshift_job_file_v1", targetName: "myshift_sajat_job_file_v1", status: "inspected-ready", recordCount: 0, blobCount: 0, blobBytes: 0 }
    ]
  });
  await panel.click();
  const text = panel.output.children.map(node => node.textContent).join("\n");
  assert.match(text, /kézi ellenőrzés/);
  assert.match(text, /migráció jelenleg nem engedélyezhető/);
});


test("read-only migration panel blocks IndexedDB readiness when the authenticated owner does not match the runtime session", async () => {
  const panel = loadPanel({
    supported: true, readOnly: true, ready: true,
    databases: [
      { sourceName: "myshift_auto_backups_v1", targetName: "myshift_sajat_auto_backups_v1", status: "inspected-ready", recordCount: 0, blobCount: 0, blobBytes: 0 },
      { sourceName: "myshift_job_file_v1", targetName: "myshift_sajat_job_file_v1", status: "inspected-ready", recordCount: 0, blobCount: 0, blobBytes: 0 }
    ]
  }, "different-user");
  await panel.click();
  const text = panel.output.children.map(node => node.textContent).join("\n");
  assert.match(text, /Tulajdonosi munkamenet: nem igazolható/);
  assert.match(text, /migráció jelenleg nem engedélyezhető/);
});
