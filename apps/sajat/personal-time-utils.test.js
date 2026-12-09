"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "personal-time-utils.js"), "utf8");

function loadModule() {
  const window = {};
  vm.runInNewContext(source, { window, String, Number, Object }, { filename: "personal-time-utils.js" });
  return window;
}

test("timeMinutes converts valid clock strings to minutes", () => {
  const { timeMinutes } = loadModule();
  assert.equal(timeMinutes("00:00"), 0);
  assert.equal(timeMinutes("08:15"), 495);
  assert.equal(timeMinutes("23:59"), 1439);
});

test("timeMinutes preserves legacy handling of missing and malformed values", () => {
  const { timeMinutes } = loadModule();
  assert.equal(timeMinutes(""), 0);
  assert.equal(timeMinutes(null), 0);
  assert.equal(timeMinutes("invalid"), 0);
});

test("minutesTime wraps positive and negative values into a 24-hour clock", () => {
  const { minutesTime } = loadModule();
  assert.equal(minutesTime(0), "00:00");
  assert.equal(minutesTime(495), "08:15");
  assert.equal(minutesTime(1440), "00:00");
  assert.equal(minutesTime(1500), "01:00");
  assert.equal(minutesTime(-1), "23:59");
});

test("timeText formats local hours and minutes with two digits", () => {
  const { timeText } = loadModule();
  assert.equal(timeText(new Date(2026, 11, 9, 8, 5)), "08:05");
  assert.equal(timeText(new Date(2026, 11, 9, 16, 40)), "16:40");
});

test("time utility module exposes stable global and namespace references", () => {
  const window = loadModule();
  assert.equal(window.timeMinutes, window.MYSHIFT_PERSONAL_TIME_UTILS.timeMinutes);
  assert.equal(window.minutesTime, window.MYSHIFT_PERSONAL_TIME_UTILS.minutesTime);
  assert.equal(window.timeText, window.MYSHIFT_PERSONAL_TIME_UTILS.timeText);
  assert.ok(Object.isFrozen(window.MYSHIFT_PERSONAL_TIME_UTILS));
});
