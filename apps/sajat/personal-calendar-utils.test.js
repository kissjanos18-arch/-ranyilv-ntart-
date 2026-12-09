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

test("Hungarian calendar day info labels fixed and movable public holidays", () => {
  const { getHungarianCalendarDayInfo } = loadModule().MYSHIFT_PERSONAL_CALENDAR_UTILS;
  assert.deepEqual(JSON.parse(JSON.stringify(getHungarianCalendarDayInfo("2026-01-01"))), {
    className: "public-holiday", label: "Újév"
  });
  assert.deepEqual(JSON.parse(JSON.stringify(getHungarianCalendarDayInfo("2026-04-03"))), {
    className: "public-holiday", label: "Nagypéntek"
  });
  assert.deepEqual(JSON.parse(JSON.stringify(getHungarianCalendarDayInfo("2026-04-06"))), {
    className: "public-holiday", label: "Húsvéthétfő"
  });
  assert.deepEqual(JSON.parse(JSON.stringify(getHungarianCalendarDayInfo("2026-05-25"))), {
    className: "public-holiday", label: "Pünkösdhétfő"
  });
});

test("Hungarian calendar day info preserves the currently configured 2026 makeup workdays", () => {
  const { getHungarianCalendarDayInfo } = loadModule().MYSHIFT_PERSONAL_CALENDAR_UTILS;
  assert.deepEqual(JSON.parse(JSON.stringify(getHungarianCalendarDayInfo("2026-01-10"))), {
    className: "makeup-workday", label: "Áthelyezett munkanap"
  });
  assert.deepEqual(JSON.parse(JSON.stringify(getHungarianCalendarDayInfo("2026-08-08"))), {
    className: "makeup-workday", label: "Áthelyezett munkanap"
  });
  assert.equal(getHungarianCalendarDayInfo("2026-12-12"), null);
});

test("calendar utility exposes day info through the legacy global", () => {
  const window = loadModule();
  assert.equal(window.getHungarianCalendarDayInfo, window.MYSHIFT_PERSONAL_CALENDAR_UTILS.getHungarianCalendarDayInfo);
});
