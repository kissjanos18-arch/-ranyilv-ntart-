"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const source = fs.readFileSync(path.join(__dirname, "indexeddb-migration.js"), "utf8");
function load(factory) {
  const window = {};
  vm.runInNewContext(source, { window });
  return window.MYSHIFT_INDEXEDDB_MIGRATION.inspectIndexedDB(factory);
}
test("lists the two legacy databases without opening or creating databases", async () => {
  let opened = false;
  const result = await load({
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
  const result = await load({ async databases() { return [
    { name: "myshift_auto_backups_v1", version: 1 },
    { name: "myshift_sajat_auto_backups_v1", version: 1 }
  ]; } });
  assert.equal(result.databases[0].status, "target-exists-review-required");
  assert.equal(result.databases[1].status, "source-missing");
});
test("unsupported browsers fail closed without opening a database", async () => {
  const result = await load({ open() { throw new Error("must not open"); } });
  assert.equal(result.supported, false);
  assert.equal(result.readOnly, true);
  assert.equal(result.databases.length, 0);
});
