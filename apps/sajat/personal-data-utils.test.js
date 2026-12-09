"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "personal-data-utils.js"), "utf8");

function loadModule() {
  const window = {};
  vm.runInNewContext(source, { window, Promise, TypeError, RangeError, Number, Array }, {
    filename: "personal-data-utils.js"
  });
  return window;
}

test("fetchAllRows loads every page and preserves row order", async () => {
  const window = loadModule();
  const calls = [];
  const result = await window.myshiftFetchAllRows(() => ({
    range: async (from, to) => {
      calls.push([from, to]);
      return { data: from < 5 ? Array.from({ length: Math.min(2, 5 - from) }, (_, i) => from + i) : [], error: null };
    }
  }), 2);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), { data: [0, 1, 2, 3, 4], error: null });
  assert.deepEqual(calls, [[0, 1], [2, 3], [4, 5]]);
});

test("fetchAllRows stops immediately and returns the original query error", async () => {
  const window = loadModule();
  const error = { message: "permission denied" };
  let calls = 0;
  const result = await window.MYSHIFT_PERSONAL_DATA_UTILS.fetchAllRows(() => ({
    range: async () => { calls++; return { data: null, error }; }
  }), 10);
  assert.equal(result.data, null);
  assert.equal(result.error, error);
  assert.equal(calls, 1);
});

test("fetchAllRows validates page size and query factories", async () => {
  const window = loadModule();
  await assert.rejects(window.myshiftFetchAllRows(() => ({ range: async () => ({ data: [], error: null }) }), 0), RangeError);
  await assert.rejects(window.myshiftFetchAllRows(null), TypeError);
  await assert.rejects(window.myshiftFetchAllRows(() => ({})), TypeError);
});

test("escapeHtml safely encodes HTML-sensitive characters and preserves plain text", () => {
  const { escapeHtml } = loadModule().MYSHIFT_PERSONAL_DATA_UTILS;
  assert.equal(escapeHtml('<tag attr="x">& \'text\'</tag>'), '&lt;tag attr=&quot;x&quot;&gt;&amp; &#39;text&#39;&lt;/tag&gt;');
  assert.equal(escapeHtml(null), "");
  assert.equal(escapeHtml(42), "42");
  assert.equal(escapeHtml("plain text"), "plain text");
});

test("module exposes one stable shared function reference", () => {
  const window = loadModule();
  assert.equal(window.myshiftFetchAllRows, window.MYSHIFT_PERSONAL_DATA_UTILS.fetchAllRows);
  assert.equal(window.myshiftEscapeHtml, window.MYSHIFT_PERSONAL_DATA_UTILS.escapeHtml);
  assert.ok(Object.isFrozen(window.MYSHIFT_PERSONAL_DATA_UTILS));
});
