"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = __dirname;
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const runtime = fs.readFileSync(path.join(root, "..", "shared", "runtime.js"), "utf8");
const ids = new Set([...html.matchAll(/\\bid=["']([^"']+)["']/g)].map(match => match[1]));
const references = new Set([...html.matchAll(/\\$\\(\\s*["']([^"']+)["']\\s*\\)/g)].map(match => match[1]));

test("all literal central DOM references resolve in the standalone HTML", () => {
  assert.deepEqual([...references].filter(id => !ids.has(id)), []);
});

test("central PWA uses the shared runtime without a direct Supabase client", () => {
  assert.match(html, /MYSHIFT_RUNTIME\\.subscribe\\(applySession\\)/);
  assert.match(html, /MYSHIFT_RUNTIME\\.initialize\\(\\)/);
  assert.doesNotMatch(html, /createClient\\s*\\(/);
  assert.match(runtime, /signIn/);
});

test("platform-admin authorization is checked before admin data is loaded", () => {
  const start = html.indexOf("async function applySession");
  const end = html.indexOf('document.querySelectorAll("[data-central-tab]")', start);
  const sessionHandler = html.slice(start, end);
  assert.match(sessionHandler, /rpc\\("myshift_is_platform_admin"\\)/);
  assert.ok(sessionHandler.indexOf('rpc("myshift_is_platform_admin")') < sessionHandler.indexOf("loadDashboard()"));
  assert.match(sessionHandler, /data !== true/);
});

test("denied platform-admin access does not sign out the shared MYSHIFT session", () => {
  const denied = html.match(/if \\(data !== true\\) \\{([\\s\\S]*?)\\n\\s*\\}/);
  assert.ok(denied, "expected an explicit denied-access branch");
  assert.doesNotMatch(denied[1], /signOut\\s*\\(/);
  assert.match(denied[1], /showSignedOut/);
});

test("central entry does not directly use browser storage for privileges or app state", () => {
  assert.doesNotMatch(html, /\\b(?:localStorage|sessionStorage)\\b|indexedDB\\.open\\s*\\(/);
});

test("central PWA has its own service worker and does not import personal or company app modules", () => {
  assert.match(html, /service-worker\\.js/);
  assert.doesNotMatch(html, /apps\\/(?:sajat|ceges)|company\\.js|cloud-sync-engine\\.js/);
});
