"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "personal-file-utils.js"), "utf8");

function loadModule() {
  const window = {};
  vm.runInNewContext(source, { window, Number, Math, Object }, { filename: "personal-file-utils.js" });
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
