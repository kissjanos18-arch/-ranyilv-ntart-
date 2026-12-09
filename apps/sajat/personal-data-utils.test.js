"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "personal-data-utils.js"), "utf8");

function loadModule() {
  const calls = [];
  const sharedFetchAllRows = async (...args) => { calls.push(args); return { data: ["shared"], error: null }; };
  const sharedEscapeHtml = value => String(value ?? "").replace(/[&<>"']/g, character => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[character]));
  const window = { MYSHIFT_DOM: { fetchAllRows: sharedFetchAllRows, escapeHtml: sharedEscapeHtml } };
  vm.runInNewContext(source, { window, Promise, TypeError, RangeError, Number, Array }, {
    filename: "personal-data-utils.js"
  });
  return window;
}

test("fetchAllRows delegates to the shared DOM implementation", async () => {
  const window = loadModule();
  const factory = () => ({ range: async () => ({ data: [], error: null }) });
  const result = await window.myshiftFetchAllRows(factory, 25);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), { data: ["shared"], error: null });
});

test("personal pagination aliases share one stable delegated function", () => {
  const window = loadModule();
  assert.equal(window.myshiftFetchAllRows, window.MYSHIFT_PERSONAL_DATA_UTILS.fetchAllRows);
  assert.equal(window.MYSHIFT_PERSONAL_DATA_UTILS.fetchAllRows.toString().includes("MYSHIFT_DOM.fetchAllRows"), true);
});

test("escapeHtml safely encodes HTML-sensitive characters and preserves plain text", () => {
  const { escapeHtml } = loadModule().MYSHIFT_PERSONAL_DATA_UTILS;
  assert.equal(escapeHtml('<tag attr="x">& \'text\'</tag>'), '&lt;tag attr=&quot;x&quot;&gt;&amp; &#39;text&#39;&lt;/tag&gt;');
  assert.equal(escapeHtml(null), "");
  assert.equal(escapeHtml(42), "42");
  assert.equal(escapeHtml("plain text"), "plain text");
  assert.equal(escapeHtml("C:\\MYSHIFT\\data"), "C:\\MYSHIFT\\data");
});

test("module exposes one stable shared function reference", () => {
  const window = loadModule();
  assert.equal(window.myshiftFetchAllRows, window.MYSHIFT_PERSONAL_DATA_UTILS.fetchAllRows);
  assert.equal(window.myshiftEscapeHtml, window.MYSHIFT_PERSONAL_DATA_UTILS.escapeHtml);
  assert.ok(Object.isFrozen(window.MYSHIFT_PERSONAL_DATA_UTILS));
});
