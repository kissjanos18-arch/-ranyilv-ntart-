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
    MYSHIFT_PERSONAL_CLOUD_SYNC_DIAGNOSTICS: { getSnapshot: () => ({ state: "legacy-active", status: "legacy-active", activeOperations: 0, pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0, pendingPolls: 0, pendingTimers: 0, quiesceComplete: false, migrationAllowed: false, syncAllowed: true, failClosed: false, sessionUserId: "user-1", ownerUserId: "user-1", generation: "1" }) },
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
  assert.match(text, /Felhőszinkron-védelem: jelenleg aktív/);
  assert.match(text, /migráció jelenleg nem engedélyezhető/);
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

test("read-only migration panel only recognizes a fully quiesced owner-bound sync snapshot", async () => {
  const panel = loadPanel({
    supported: true, readOnly: true, ready: true,
    databases: [
      { sourceName: "myshift_auto_backups_v1", targetName: "myshift_sajat_auto_backups_v1", status: "inspected-ready", recordCount: 0, blobCount: 0, blobBytes: 0 },
      { sourceName: "myshift_job_file_v1", targetName: "myshift_sajat_job_file_v1", status: "inspected-ready", recordCount: 0, blobCount: 0, blobBytes: 0 }
    ]
  });
  panel.button.disabled = false;
  const sync = {
    state: "quiesced", status: "quiesced", activeOperations: 0,
    pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0,
    pendingPolls: 0, pendingTimers: 0, quiesceComplete: true,
    migrationAllowed: true, syncAllowed: false, failClosed: true,
    sessionUserId: "user-1", ownerUserId: "user-1", generation: "2"
  };
  // Replace only the diagnostic provider; the panel itself never requests quiescence.
  const sourceWithReadySync = source.replace(
    /state: "legacy-active", status: "legacy-active"[\\s\\S]*?generation: "1"/,
    Object.entries(sync).map(([key, value]) => key + ": " + (typeof value === "string" ? JSON.stringify(value) : value)).join(", ")
  );
  const handlers = {};
  const output = { children: [], replaceChildren() { this.children = []; }, appendChild(node) { this.children.push(node); } };
  const button = { disabled: false, textContent: "", addEventListener(type, handler) { handlers[type] = handler; } };
  const window = {
    indexedDB: {},
    MYSHIFT_SAJAT_OWNER_SESSION: { getState: () => ({ ready: true, ownerId: "user-1" }) },
    MYSHIFT_RUNTIME: { ready: true, user: { id: "user-1" } },
    MYSHIFT_PERSONAL_CLOUD_SYNC_DIAGNOSTICS: { getSnapshot: () => sync },
    MYSHIFT_INDEXEDDB_MIGRATION: { inspectMigrationReadiness: async () => ({
      supported: true, readOnly: true, ready: true, databases: [
        { sourceName: "myshift_auto_backups_v1", targetName: "myshift_sajat_auto_backups_v1", status: "inspected-ready", recordCount: 0, blobCount: 0, blobBytes: 0 },
        { sourceName: "myshift_job_file_v1", targetName: "myshift_sajat_job_file_v1", status: "inspected-ready", recordCount: 0, blobCount: 0, blobBytes: 0 }
      ]
    }) }
  };
  const document = { getElementById(id) { return id === "personalMigrationInspect" ? button : id === "personalMigrationReport" ? output : null; }, createElement() { return { textContent: "", className: "" }; } };
  vm.runInNewContext(sourceWithReadySync, { window, document, String, Number, Array, Promise });
  await handlers.click();
  const text = output.children.map(node => node.textContent).join("\\n");
  assert.match(text, /Felhőszinkron-védelem: leállított/);
  assert.match(text, /archiválás, tulajdonosi alapállapot és másolási terv továbbra is szükséges/);
});

test("migration preparation requires explicit confirmation and calls only the readonly preparation API", async () => {
  const handlers = {};
  let calls = 0, confirms = 0;
  const output = { children: [], replaceChildren() { this.children = []; }, appendChild(node) { this.children.push(node); } };
  const inspectButton = { disabled: false, textContent: "", addEventListener(type, handler) { handlers.inspect = handler; } };
  const prepareButton = { disabled: false, textContent: "", addEventListener(type, handler) { handlers.prepare = handler; } };
  const window = {
    confirm: () => { confirms += 1; return true; },
    MYSHIFT_PERSONAL_MIGRATION_PREPARATION: { createArchiveAndReadOnlyPlan: async () => {
      calls += 1;
      return { ownerUserId: "user-1", archive: { archiveId: "archive-1" }, plan: {
        code: "indexeddb-copy-plan-ready", databases: [
          { sourceName: "legacy-a", targetName: "target-a", recordCount: 1, blobCount: 0, blobBytes: 0 },
          { sourceName: "legacy-b", targetName: "target-b", recordCount: 2, blobCount: 1, blobBytes: 512 }
        ]
      } };
    } }
  };
  const document = { getElementById(id) { return id === "personalMigrationInspect" ? inspectButton : id === "personalMigrationReport" ? output : id === "personalMigrationPrepare" ? prepareButton : null; }, createElement() { return { textContent: "", className: "" }; } };
  vm.runInNewContext(source, { window, document, String, Number, Array, Promise });
  await handlers.prepare();
  const rendered = output.children.map(node => node.textContent).join("\\n");
  assert.equal(confirms, 1);
  assert.equal(calls, 1);
  assert.match(rendered, /arch[ií]vum.*mentve és visszaellenőrizve/i);
  assert.match(rendered, /céladatbázis nem jött létre/i);
});

test("target copy requires a second explicit confirmation and reports verified results", async () => {
  const handlers = {};
  let calls = 0, confirms = 0;
  const output = { children: [], replaceChildren() { this.children = []; }, appendChild(node) { this.children.push(node); } };
  const button = { disabled: false, textContent: "", addEventListener(type, handler) { handlers.inspect = handler; } };
  const prepareButton = { disabled: false, textContent: "", addEventListener(type, handler) { handlers.prepare = handler; } };
  const executeButton = { disabled: false, hidden: false, textContent: "", addEventListener(type, handler) { handlers.execute = handler; } };
  const window = {
    confirm: () => { confirms += 1; return true; },
    MYSHIFT_PERSONAL_MIGRATION_PREPARATION: { executePreparedCopy: async () => {
      calls += 1;
      return { ok: true, code: "indexeddb-targets-copied-and-verified", strategy: "create-new-targets", cloudSyncStatus: "synchronized", databases: [
        { sourceName: "legacy-a", targetName: "target-a", status: "verified", recordCount: 1, blobCount: 0, blobBytes: 0 },
        { sourceName: "legacy-b", targetName: "target-b", status: "verified", recordCount: 2, blobCount: 1, blobBytes: 512 }
      ] };
    } }
  };
  const document = { getElementById(id) { return id === "personalMigrationInspect" ? button : id === "personalMigrationReport" ? output : id === "personalMigrationPrepare" ? prepareButton : id === "personalMigrationExecute" ? executeButton : null; }, createElement() { return { textContent: "", className: "" }; } };
  vm.runInNewContext(source, { window, document, String, Number, Array, Promise });
  await handlers.execute();
  const rendered = output.children.map(node => node.textContent).join("\\n");
  assert.equal(confirms, 1);
  assert.equal(calls, 1);
  assert.match(rendered, /két SAJÁT céladatbázis létrejött és teljes tartalmában visszaellenőrzött/);
  assert.match(rendered, /Felhőszinkron: sikeresen elindult az új, tulajdonoshoz kötött adattérben/);
});


test("existing owner targets use add-only merge confirmation and truthful success reporting", async () => {
  const handlers = {};
  const confirmations = [];
  const output = { children: [], replaceChildren() { this.children = []; }, appendChild(node) { this.children.push(node); } };
  const makeButton = key => ({ disabled: false, hidden: false, textContent: "", addEventListener(type, handler) { handlers[key] = handler; } });
  const window = {
    confirm: message => { confirmations.push(message); return true; },
    MYSHIFT_PERSONAL_MIGRATION_PREPARATION: {
      createArchiveAndReadOnlyPlan: async () => ({
        ownerUserId: "user-1",
        archive: { archiveId: "archive-merge" },
        plan: { code: "existing-target-merge-preflight-ready", mergePlan: { ok: true }, databases: [] }
      }),
      executePreparedCopy: async () => ({
        ok: true, code: "indexeddb-targets-copied-and-verified",
        strategy: "merge-existing-targets", cloudSyncStatus: "synchronized",
        databases: [
          { sourceName: "myshift_auto_backups_v1", targetName: "myshift_sajat_auto_backups_v1:user-1", status: "verified", recordCount: 4, addedCount: 2, blobCount: 0, blobBytes: 0 },
          { sourceName: "myshift_job_file_v1", targetName: "myshift_sajat_job_file_v1:user-1", status: "verified", recordCount: 7, addedCount: 3, blobCount: 2, blobBytes: 4096 }
        ]
      })
    }
  };
  const document = {
    getElementById(id) {
      return id === "personalMigrationInspect" ? makeButton("inspect") :
        id === "personalMigrationReport" ? output :
        id === "personalMigrationPrepare" ? makeButton("prepare") :
        id === "personalMigrationExecute" ? makeButton("execute") : null;
    },
    createElement() { return { textContent: "", className: "" }; }
  };
  vm.runInNewContext(source, { window, document, String, Number, Array, Promise });
  await handlers.prepare();
  await handlers.execute();
  const rendered = output.children.map(node => node.textContent).join("\\n");
  assert.match(confirmations[1], /már létező SAJÁT IndexedDB-adatbázisokba csak a hiányzó rekordok/);
  assert.match(confirmations[1], /nem írjuk felül/);
  assert.match(rendered, /két már létező SAJÁT adatbázis összevezetése befejeződött/);
  assert.match(rendered, /újonnan hozzáadva: 2/);
  assert.match(rendered, /újonnan hozzáadva: 3/);
  assert.doesNotMatch(rendered, /adatbázis létrejött/);
});


test("migration preparation can be safely cancelled and resumes the legacy sync", async () => {
  const handlers = {};
  let cancelCalls = 0;
  const output = { children: [], replaceChildren() { this.children = []; }, appendChild(node) { this.children.push(node); } };
  const makeButton = key => ({ disabled: false, hidden: true, textContent: "", addEventListener(type, handler) { handlers[key] = handler; } });
  const inspectButton = makeButton("inspect");
  const prepareButton = makeButton("prepare");
  const executeButton = makeButton("execute");
  const cancelButton = makeButton("cancel");
  const window = {
    confirm: () => true,
    MYSHIFT_PERSONAL_MIGRATION_PREPARATION: {
      createArchiveAndReadOnlyPlan: async () => ({
        ownerUserId: "user-1",
        archive: { archiveId: "archive-cancel" },
        plan: { code: "indexeddb-copy-plan-ready", databases: [
          { sourceName: "myshift_auto_backups_v1", targetName: "target-a", recordCount: 1, blobCount: 0, blobBytes: 0 },
          { sourceName: "myshift_job_file_v1", targetName: "target-b", recordCount: 2, blobCount: 1, blobBytes: 512 }
        ] }
      })
    },
    MYSHIFT_PERSONAL_MIGRATION_CANCEL: async () => {
      cancelCalls += 1;
      return { ok: true, code: "prepared-migration-cancelled" };
    }
  };
  const document = {
    getElementById(id) {
      return id === "personalMigrationInspect" ? inspectButton :
        id === "personalMigrationReport" ? output :
        id === "personalMigrationPrepare" ? prepareButton :
        id === "personalMigrationExecute" ? executeButton :
        id === "personalMigrationCancel" ? cancelButton : null;
    },
    createElement() { return { textContent: "", className: "" }; }
  };
  vm.runInNewContext(source, { window, document, String, Number, Array, Promise });
  await handlers.prepare();
  assert.equal(prepareButton.disabled, true);
  assert.equal(executeButton.hidden, false);
  assert.equal(cancelButton.hidden, false);
  await handlers.cancel();
  assert.equal(cancelCalls, 1);
  assert.equal(prepareButton.disabled, false);
  assert.equal(executeButton.hidden, true);
  assert.equal(cancelButton.hidden, true);
  assert.match(output.children.map(node => node.textContent).join("\\n"), /előkészítés megszakítva/i);
});

test("migration panel locks every retry and cancel control when copy recovery is required", async () => {
  const handlers = {};
  const output = { children: [], replaceChildren() { this.children = []; }, appendChild(node) { this.children.push(node); } };
  const makeButton = key => ({ disabled: false, hidden: true, textContent: "", addEventListener(type, handler) { handlers[key] = handler; } });
  const inspectButton = makeButton("inspect");
  const prepareButton = makeButton("prepare");
  const executeButton = makeButton("execute");
  const cancelButton = makeButton("cancel");
  const window = {
    confirm: () => true,
    MYSHIFT_PERSONAL_CLOUD_SYNC_DIAGNOSTICS: { getSnapshot: () => ({ state: "recovery-required" }) },
    MYSHIFT_PERSONAL_MIGRATION_PREPARATION: {
      createArchiveAndReadOnlyPlan: async () => ({
        ownerUserId: "user-1",
        archive: { archiveId: "archive-recovery" },
        plan: { code: "indexeddb-copy-plan-ready", databases: [
          { sourceName: "myshift_auto_backups_v1", targetName: "target-a", recordCount: 1, blobCount: 0, blobBytes: 0 },
          { sourceName: "myshift_job_file_v1", targetName: "target-b", recordCount: 2, blobCount: 1, blobBytes: 512 }
        ] }
      }),
      executePreparedCopy: async () => { throw new Error("copy interrupted"); }
    },
    MYSHIFT_PERSONAL_MIGRATION_CANCEL: async () => ({ ok: false, code: "migration-recovery-required" })
  };
  const document = {
    getElementById(id) {
      return id === "personalMigrationInspect" ? inspectButton :
        id === "personalMigrationReport" ? output :
        id === "personalMigrationPrepare" ? prepareButton :
        id === "personalMigrationExecute" ? executeButton :
        id === "personalMigrationCancel" ? cancelButton : null;
    },
    createElement() { return { textContent: "", className: "" }; }
  };
  vm.runInNewContext(source, { window, document, String, Number, Array, Promise });
  await handlers.prepare();
  await handlers.execute();
  assert.equal(prepareButton.disabled, true);
  assert.equal(inspectButton.disabled, true);
  assert.equal(executeButton.hidden, true);
  assert.equal(executeButton.disabled, true);
  assert.equal(cancelButton.hidden, true);
  assert.match(output.children.map(node => node.textContent).join("\\n"), /helyreállítási ellenőrzés szükséges/i);
});


test("pre-copy readiness rejection keeps only the safe cancel path available while sync is quiesced", async () => {
  const handlers = {};
  const output = { children: [], replaceChildren() { this.children = []; }, appendChild(node) { this.children.push(node); } };
  const makeButton = key => ({ disabled: false, hidden: true, textContent: "", addEventListener(type, handler) { handlers[key] = handler; } });
  const inspectButton = makeButton("inspect");
  const prepareButton = makeButton("prepare");
  const executeButton = makeButton("execute");
  const cancelButton = makeButton("cancel");
  let lifecycleState = "quiesced";
  let cancelCalls = 0;
  const window = {
    confirm: () => true,
    MYSHIFT_PERSONAL_CLOUD_SYNC_DIAGNOSTICS: { getSnapshot: () => ({ state: lifecycleState }) },
    MYSHIFT_PERSONAL_MIGRATION_PREPARATION: {
      createArchiveAndReadOnlyPlan: async () => ({
        ownerUserId: "user-1",
        archive: { archiveId: "archive-precopy" },
        plan: { code: "indexeddb-copy-plan-ready", databases: [
          { sourceName: "myshift_auto_backups_v1", targetName: "target-a", recordCount: 1, blobCount: 0, blobBytes: 0 },
          { sourceName: "myshift_job_file_v1", targetName: "target-b", recordCount: 2, blobCount: 1, blobBytes: 512 }
        ] }
      }),
      executePreparedCopy: async () => { throw new Error("owner-data-paths-not-ready"); }
    },
    MYSHIFT_PERSONAL_MIGRATION_CANCEL: async () => {
      cancelCalls += 1;
      lifecycleState = "legacy-active";
      return { ok: true, code: "prepared-migration-cancelled" };
    }
  };
  const document = {
    getElementById(id) {
      return id === "personalMigrationInspect" ? inspectButton :
        id === "personalMigrationReport" ? output :
        id === "personalMigrationPrepare" ? prepareButton :
        id === "personalMigrationExecute" ? executeButton :
        id === "personalMigrationCancel" ? cancelButton : null;
    },
    createElement() { return { textContent: "", className: "" }; }
  };
  vm.runInNewContext(source, { window, document, String, Number, Array, Promise });
  await handlers.prepare();
  await handlers.execute();
  assert.equal(prepareButton.disabled, true);
  assert.equal(inspectButton.disabled, true);
  assert.equal(executeButton.hidden, true);
  assert.equal(cancelButton.hidden, false);
  assert.equal(cancelButton.disabled, false);
  await handlers.cancel();
  assert.equal(cancelCalls, 1);
  assert.equal(prepareButton.disabled, false);
  assert.equal(inspectButton.disabled, false);
  assert.equal(cancelButton.hidden, true);
});
