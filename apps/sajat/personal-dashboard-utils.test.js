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

test("year heatmap renders all months, leap days, and Hungarian weekday layout", () => {
  const { window } = loadModule();
  const html = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.buildYearHeatmap(2024, [], value => value);
  assert.equal((html.match(/class="heat-month"/g) || []).length, 12);
  assert.match(html, /2024-02-29/);
  assert.match(html, /<h4>február<\/h4>/);
  assert.match(html, /<span>H<\/span><span>K<\/span><span>Sze<\/span>/);
});

test("year heatmap preserves work, leave, sick leave, and non-work categories", () => {
  const { window } = loadModule();
  const entries = [
    { date: "2026-01-01", category: "Munka" },
    { date: "2026-01-02", category: "Szabadság" },
    { date: "2026-01-03", category: "Betegszabadság" },
    { date: "2026-01-04", category: "Nem dolgoztam" }
  ];
  const html = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.buildYearHeatmap(2026, entries, value => value);
  assert.match(html, /heat-day work" title="2026-01-01 · Munka"/);
  assert.match(html, /heat-day vacation" title="2026-01-02 · Szabadság"/);
  assert.match(html, /heat-day sick" title="2026-01-03 · Betegszabadság"/);
  assert.match(html, /heat-day off" title="2026-01-04 · Nem dolgoztam"/);
});

test("year heatmap escapes labels and safely handles missing entry arrays", () => {
  const { window } = loadModule();
  const escapeHtml = value => String(value).replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const html = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.buildYearHeatmap(2026, [
    { date: "2026-01-01", category: "<script>" }
  ], escapeHtml);
  assert.match(html, /2026-01-01 · &lt;script&gt;/);
  assert.doesNotMatch(html, /title="2026-01-01 · <script>/);
  assert.equal(typeof window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.buildYearHeatmap(2026, null, escapeHtml), "string");
});
