"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
const start = source.indexOf("function exportPayHTML()");
const end = source.indexOf("\nlet lastReminderDate=", start);
assert.ok(start >= 0 && end > start, "monthly pay export function must exist");
const exportSource = source.slice(start, end);

test("driving time and kilometer allowance stay outside net wage", () => {
  assert.match(exportSource, /let total=r\.c\.total\+commutePay;/);
  assert.doesNotMatch(exportSource, /let total=r\.c\.total\+drivingPay\+kmPay/);
  assert.doesNotMatch(exportSource, /Vezetési idő díja/);
  assert.doesNotMatch(exportSource, /Vezetett kilométer térítése/);
  assert.match(exportSource, /Kilométertérítés/);
  assert.match(exportSource, /<td>Nettó munkabér<\/td><td class="right">\$\{money\(r\.c\.total\)\}/);
});
