"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "personal-file-utils.js"), "utf8");

function loadModule() {
  const window = {};
  vm.runInNewContext(source, { window, Number, Math, Object, Blob, ArrayBuffer, Uint8Array }, { filename: "personal-file-utils.js" });
  return window;
}

test("file size formatter preserves legacy KB and MB output", () => {
  const { myshiftJobFileSize } = loadModule().MYSHIFT_PERSONAL_FILE_UTILS;
  assert.equal(myshiftJobFileSize(0), "1 KB");
  assert.equal(myshiftJobFileSize(1), "1 KB");
  assert.equal(myshiftJobFileSize(1024), "1 KB");
  assert.equal(myshiftJobFileSize(1536), "2 KB");
  assert.equal(myshiftJobFileSize(1024 * 1024), "1.0 MB");
  assert.equal(myshiftJobFileSize(1572864), "1.5 MB");
});

test("file size formatter handles nullish and malformed inputs as before", () => {
  const { myshiftJobFileSize } = loadModule().MYSHIFT_PERSONAL_FILE_UTILS;
  assert.equal(myshiftJobFileSize(null), "1 KB");
  assert.equal(myshiftJobFileSize(undefined), "1 KB");
  assert.equal(myshiftJobFileSize("not-a-number"), "1 KB");
});

test("file utility preserves the global compatibility reference", () => {
  const window = loadModule();
  assert.equal(window.myshiftJobFileSize, window.MYSHIFT_PERSONAL_FILE_UTILS.myshiftJobFileSize);
  assert.ok(Object.isFrozen(window.MYSHIFT_PERSONAL_FILE_UTILS));
});


test("JOB FILE storage converts File/Blob payloads to ArrayBuffer and reconstructs Blob", async () => {
  const { myshiftJobFileToStoredBytes, myshiftJobFileToBlob } = loadModule().MYSHIFT_PERSONAL_FILE_UTILS;
  const source = new Blob(["MYSHIFT WebKit-safe file"], { type: "application/pdf" });
  const bytes = await myshiftJobFileToStoredBytes(source);
  assert.equal(bytes instanceof ArrayBuffer, true);
  assert.equal(bytes.byteLength, source.size);
  const restored = myshiftJobFileToBlob(bytes, "application/pdf");
  assert.equal(restored instanceof Blob, true);
  assert.equal(restored.type, "application/pdf");
  assert.equal(await restored.text(), "MYSHIFT WebKit-safe file");
});

test("JOB FILE storage accepts historical Blob records and typed-array payloads", async () => {
  const { myshiftJobFileToStoredBytes, myshiftJobFileToBlob } = loadModule().MYSHIFT_PERSONAL_FILE_UTILS;
  const legacy = new Blob(["legacy"], { type: "text/plain" });
  assert.equal(myshiftJobFileToBlob(legacy, "ignored/type"), legacy);
  const view = new Uint8Array([65, 66, 67]);
  const bytes = await myshiftJobFileToStoredBytes(view);
  assert.deepEqual(Array.from(new Uint8Array(bytes)), [65, 66, 67]);
  assert.equal(await myshiftJobFileToBlob(bytes, "text/plain").text(), "ABC");
});
