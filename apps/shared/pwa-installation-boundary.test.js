"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const apps = ["sajat", "ceges", "kozponti"];
const manifests = Object.fromEntries(apps.map(app => [
  app,
  JSON.parse(fs.readFileSync(path.join(root, app, "manifest.webmanifest"), "utf8"))
]));
const entries = Object.fromEntries(apps.map(app => [
  app,
  fs.readFileSync(path.join(root, app, "index.html"), "utf8")
]));
const installers = {
  sajat: entries.sajat,
  ceges: fs.readFileSync(path.join(root, "ceges", "company-pwa-install.js"), "utf8"),
  kozponti: fs.readFileSync(path.join(root, "kozponti", "central-pwa-install.js"), "utf8")
};

test("each PWA manifest has an app-local start URL and scope", () => {
  for (const app of apps) {
    assert.equal(manifests[app].start_url, "./index.html", app + " start URL");
    assert.equal(manifests[app].scope, "./", app + " scope");
    assert.equal(manifests[app].display, "standalone", app + " standalone display");
  }
});

test("manifest IDs and start URLs resolve to distinct app paths", () => {
  const ids = apps.map(app => new URL(manifests[app].id || "./", "https://example.test/apps/" + app + "/").pathname);
  const starts = apps.map(app => new URL(manifests[app].start_url, "https://example.test/apps/" + app + "/").pathname);
  assert.equal(new Set(ids).size, apps.length);
  assert.equal(new Set(starts).size, apps.length);
  assert.deepEqual(starts, ["/apps/sajat/index.html", "/apps/ceges/index.html", "/apps/kozponti/index.html"]);
});

test("each PWA references its own manifest and registers its own service worker", () => {
  for (const app of apps) {
    assert.ok(entries[app].includes('href="./manifest.webmanifest"'), app + " manifest link");
    const registrationSource = installers[app];
    assert.ok(registrationSource.includes('serviceWorker.register("./service-worker.js"'), app + " service worker registration");
  }
});

test("each manifest icon resolves inside its own app directory", () => {
  for (const app of apps) {
    for (const icon of manifests[app].icons || []) {
      const resolved = new URL(icon.src, "https://example.test/apps/" + app + "/").pathname;
      assert.ok(resolved.startsWith("/apps/" + app + "/"), app + " icon stays inside app directory");
    }
  }
});
