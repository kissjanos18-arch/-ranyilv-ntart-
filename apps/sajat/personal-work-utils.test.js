"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "personal-work-utils.js"), "utf8");

function loadModule() {
  const window = {};
  vm.runInNewContext(source, { window, Number, Math, Object }, { filename: "personal-work-utils.js" });
  return window;
}

test("work duration counts only valid work entries and subtracts breaks", () => {
  const { hours } = loadModule();
  assert.equal(hours({ category: "Munka", start: "08:00", end: "16:00", breakMinutes: 30 }), 7.5);
  assert.equal(hours({ category: "Szabadság", start: "08:00", end: "16:00" }), 0);
  assert.equal(hours({ category: "Munka", start: "08:00", end: "08:00" }), 0);
});

test("work duration supports overnight shifts and malformed clock values", () => {
  const { hours } = loadModule();
  assert.equal(hours({ category: "Munka", start: "22:00", end: "06:00", breakMinutes: 60 }), 7);
  assert.equal(hours({ category: "Munka", start: "bad", end: "06:00" }), 0);
  assert.equal(hours(null), 0);
});

test("overtime uses planned hours and never returns a negative duration", () => {
  const { overtime } = loadModule();
  assert.equal(overtime({ category: "Munka", start: "08:00", end: "18:00", breakMinutes: 0, planned: 8 }), 2);
  assert.equal(overtime({ category: "Munka", start: "08:00", end: "16:00", breakMinutes: 0, planned: 8 }), 0);
  assert.equal(overtime({ category: "Szabadság", planned: 8 }), 0);
});

test("Hungarian number and money formatting retain the existing output contract", () => {
  const { fmt, money } = loadModule();
  assert.equal(fmt(1234.5), Number(1234.5).toLocaleString("hu-HU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  assert.equal(money(1234.6), Math.round(1234.6).toLocaleString("hu-HU") + " Ft");
  assert.equal(money(-12.4), Math.round(-12.4).toLocaleString("hu-HU") + " Ft");
});

test("monthEntriesFor preserves the existing month-prefix filtering behavior", () => {
  const { monthEntriesFor } = loadModule().MYSHIFT_PERSONAL_WORK_UTILS;
  const entries = [
    { date: "2026-12-01", id: 1 },
    { date: "2026-12-31", id: 2 },
    { date: "2027-01-01", id: 3 }
  ];
  assert.deepEqual(monthEntriesFor(entries, "2026-12").map(entry => entry.id), [1, 2]);
  assert.deepEqual(monthEntriesFor(entries, "2027-01").map(entry => entry.id), [3]);
  assert.deepEqual(monthEntriesFor(entries, "2025-01"), []);
});

test("work utility module exposes legacy globals and a frozen namespace", () => {
  const window = loadModule();
  for (const name of ["fmt", "money", "hours", "overtime"]) {
    assert.equal(window[name], window.MYSHIFT_PERSONAL_WORK_UTILS[name]);
  }
  assert.equal(typeof window.MYSHIFT_PERSONAL_WORK_UTILS.monthEntriesFor, "function");
  assert.ok(Object.isFrozen(window.MYSHIFT_PERSONAL_WORK_UTILS));
});
