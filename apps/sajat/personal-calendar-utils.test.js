"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "personal-calendar-utils.js"), "utf8");

function loadModule() {
  const window = {};
  vm.runInNewContext(source, { window, Date, Math, Object }, { filename: "personal-calendar-utils.js" });
  return window;
}

test("Hungarian Easter helper returns known Gregorian Easter Sundays", () => {
  const { getHungarianEasterSunday } = loadModule().MYSHIFT_PERSONAL_CALENDAR_UTILS;
  for (const [year, month, day] of [[2024, 2, 31], [2025, 3, 20], [2026, 3, 5], [2027, 2, 28]]) {
    const actual = getHungarianEasterSunday(year);
    assert.equal(actual.getFullYear(), year);
    assert.equal(actual.getMonth(), month);
    assert.equal(actual.getDate(), day);
    assert.equal(actual.getHours(), 12);
  }
});

test("calendar utility keeps the legacy global function reference", () => {
  const window = loadModule();
  assert.equal(window.getHungarianEasterSunday, window.MYSHIFT_PERSONAL_CALENDAR_UTILS.getHungarianEasterSunday);
  assert.ok(Object.isFrozen(window.MYSHIFT_PERSONAL_CALENDAR_UTILS));
});
