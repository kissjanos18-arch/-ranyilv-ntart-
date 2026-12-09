"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = __dirname;
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const app = fs.readFileSync(path.join(root, "central.js"), "utf8");
const runtime = fs.readFileSync(path.join(root, "..", "shared", "runtime.js"), "utf8");
const ids = new Set([...html.matchAll(/\\bid=["']([^"']+)["']/g)].map(match => match[1]));
const references = new Set([...app.matchAll(/\\$\\(\\s*["']([^"']+)["']\\s*\\)/g)].map(match => match[1]));

test("all literal central DOM references resolve in the standalone HTML", () => {
  assert.deepEqual([...references].filter(id => !ids.has(id)), []);
});

test("central PWA loads its standalone module and shared runtime", () => {
  assert.match(html, /\\.\\.\\/shared\\/runtime\\.js/);
  assert.match(html, /\\.\\/central\\.js/);
  assert.doesNotMatch(html, /createClient\\s*\\(/);
  assert.match(runtime, /signIn/);
});

test("central app subscribes to and initializes the shared runtime", () => {
  assert.match(app, /MYSHIFT_RUNTIME\\.subscribe\\(applySession\\)/);
  assert.match(app, /MYSHIFT_RUNTIME\\.initialize\\(\\)/);
  assert.match(app, /MYSHIFT_RUNTIME\\.signIn/);
  assert.match(app, /MYSHIFT_RUNTIME\\.signOut/);
});

test("platform-admin authorization is checked before admin data is loaded", () => {
  const start = app.indexOf("async function applySession");
  const end = app.indexOf('document.querySelectorAll("[data-central-tab]")', start);
  assert.notEqual(start, -1, "expected the central session handler");
  assert.notEqual(end, -1, "expected the end of the session handler");
  const sessionHandler = app.slice(start, end);
  assert.match(sessionHandler, /state\\.client\\.rpc\\("myshift_is_platform_admin"\\)/);
  assert.ok(sessionHandler.indexOf('rpc("myshift_is_platform_admin")') < sessionHandler.indexOf("loadDashboard()"));
  assert.match(sessionHandler, /data !== true/);
});

test("denied platform-admin access does not sign out the shared MYSHIFT session", () => {
  const denied = app.match(/if \\(data !== true\\) \\{([\\s\\S]*?)\\n\\s*\\}/);
  assert.ok(denied, "expected an explicit denied-access branch");
  assert.doesNotMatch(denied[1], /signOut\\s*\\(/);
  assert.match(denied[1], /showSignedOut/);
});

test("central app does not directly use browser storage for privileges or app state", () => {
  assert.doesNotMatch(app, /\\b(?:localStorage|sessionStorage)\\b|indexedDB\\.open\\s*\\(/);
});

test("central PWA has its own service worker and does not import personal or company app modules", () => {
  assert.match(html, /service-worker\\.js/);
  assert.doesNotMatch(html + app, /apps\\/(?:sajat|ceges)|company\\.js|cloud-sync-engine\\.js/);
});
