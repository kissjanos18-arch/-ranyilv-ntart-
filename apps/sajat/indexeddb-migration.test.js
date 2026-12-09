"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const source = fs.readFileSync(path.join(__dirname, "indexeddb-migration.js"), "utf8");
function load(factory) {
  const window = {};
  vm.runInNewContext(source, { window, Blob, ArrayBuffer, Uint8Array, Date });
  return window.MYSHIFT_INDEXEDDB_MIGRATION;
}
test("lists the two legacy databases without opening or creating databases", async () => {
  let opened = false;
  const result = await load().inspectIndexedDB({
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
  const result = await load().inspectIndexedDB({ async databases() { return [
    { name: "myshift_auto_backups_v1", version: 1 },
    { name: "myshift_sajat_auto_backups_v1", version: 1 }
  ]; } });
  assert.equal(result.databases[0].status, "target-exists-review-required");
  assert.equal(result.databases[1].status, "source-missing");
});
test("unsupported browsers fail closed without opening a database", async () => {
  const result = await load().inspectIndexedDB({ open() { throw new Error("must not open"); } });
  assert.equal(result.supported, false);
  assert.equal(result.readOnly, true);
  assert.equal(result.databases.length, 0);
});

test("record comparison detects missing, extra and changed records", async () => {
  const compare = load();
  const result = await compare.compareRecords(
    [{ id: "a", createdAt: 1, data: { hours: 8 } }, { id: "b", createdAt: 2, data: { hours: 4 } }],
    [{ id: "a", createdAt: 1, data: { hours: 8 } }, { id: "c", createdAt: 3, data: { hours: 2 } }]
  );
  assert.equal(result.ok, false);
  assert.deepEqual(Array.from(result.missingIds), ["b"]);
  assert.deepEqual(Array.from(result.extraIds), ["c"]);
});

test("record comparison verifies Blob MIME type and exact bytes", async () => {
  const compare = load({ async databases() { return []; } });
  const sourceBlob = new Blob(["JOB FILE content"], { type: "application/pdf" });
  const sameBlob = new Blob(["JOB FILE content"], { type: "application/pdf" });
  const differentBytes = new Blob(["JOB FILE altered"], { type: "application/pdf" });
  const differentType = new Blob(["JOB FILE content"], { type: "image/png" });
  assert.equal((await compare.compareRecords([{ id: "f1", blob: sourceBlob }], [{ id: "f1", blob: sameBlob }])).ok, true);
  assert.equal((await compare.compareRecords([{ id: "f1", blob: sourceBlob }], [{ id: "f1", blob: differentBytes }])).ok, false);
  assert.equal((await compare.compareRecords([{ id: "f1", blob: sourceBlob }], [{ id: "f1", blob: differentType }])).ok, false);
});

test("record comparison rejects duplicate or missing record identifiers", async () => {
  const compare = load({ async databases() { return []; } });
  await assert.rejects(() => compare.compareRecords([{ id: "x" }, { id: "x" }], []), /duplikált id/);
  await assert.rejects(() => compare.compareRecords([{}], []), /hiányzó vagy duplikált id/);
});
