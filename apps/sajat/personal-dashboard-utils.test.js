"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "personal-dashboard-utils.js"), "utf8");

function loadModule({ reducedMotion = false } = {}) {
  const frames = [];
  const window = { matchMedia: () => ({ matches: reducedMotion }) };
  const sandbox = {
    window, Number, Math, Object,
    performance: { now: () => 100 },
    requestAnimationFrame: callback => frames.push(callback)
  };
  vm.runInNewContext(source, sandbox, { filename: "personal-dashboard-utils.js" });
  return { window, frames };
}

test("metricHTML preserves the dashboard metric markup contract", () => {
  const { window } = loadModule();
  assert.equal(window.metricHTML("Ledolgozott idő", "8,5 óra"),
    '<div class="metric"><small>Ledolgozott idő</small><strong data-countup>8,5 óra</strong></div>');
  assert.equal(window.metricHTML, window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.metricHTML);
});

test("count-up animation respects reduced-motion preference", () => {
  const { window, frames } = loadModule({ reducedMotion: true });
  const node = { textContent: "12 óra", dataset: {} };
  window.animateCountUps({ querySelectorAll: () => [node] });
  assert.equal(frames.length, 0);
  assert.equal(node.textContent, "12 óra");
  assert.equal(node.dataset.counted, undefined);
});

test("count-up animation preserves labels, decimals, and final value", () => {
  const { window, frames } = loadModule();
  const node = { textContent: "Összesen 1 234,50 óra", dataset: {} };
  window.animateCountUps({ querySelectorAll: () => [node] });
  assert.equal(node.dataset.counted, "true");
  assert.equal(node.textContent, "Összesen 0,00 óra");
  assert.equal(frames.length, 1);
  frames.shift()(720);
  assert.equal(node.textContent, "Összesen " + Number(1234.5).toLocaleString("hu-HU", {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  }) + " óra");
  assert.equal(frames.length, 0);
});

test("count-up animation ignores malformed values and already animated nodes", () => {
  const { window, frames } = loadModule();
  const malformed = { textContent: "nincs adat", dataset: {} };
  const counted = { textContent: "8 óra", dataset: { counted: "true" } };
  window.animateCountUps({ querySelectorAll: () => [malformed, counted] });
  assert.equal(frames.length, 0);
  assert.equal(malformed.dataset.counted, undefined);
  assert.equal(counted.textContent, "8 óra");
});

test("dashboard helper namespace is frozen and exposes legacy globals", () => {
  const { window } = loadModule();
  assert.equal(window.animateCountUps, window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.animateCountUps);
  assert.ok(Object.isFrozen(window.MYSHIFT_PERSONAL_DASHBOARD_UTILS));
});
