"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const workerSource = fs.readFileSync(path.join(__dirname, "..", "service-worker.js"), "utf8");

function createFetchHandler(scope = "https://example.test/-ranyilv-ntart-/") {
  const handlers = {};
  const self = {
    location: { origin: "https://example.test" },
    registration: { scope },
    addEventListener(type, handler) { handlers[type] = handler; },
    skipWaiting() { return Promise.resolve(); },
    clients: { claim() { return Promise.resolve(); } }
  };
  const context = {
    self,
    URL,
    caches: {
      open() { return Promise.resolve({ addAll() {}, put() {}, match() { return Promise.resolve(null); } }); },
      keys() { return Promise.resolve([]); },
      match() { return Promise.resolve(null); },
      delete() { return Promise.resolve(true); }
    },
    fetch() { return Promise.resolve({ ok: true, clone() { return this; } }); },
    Promise,
    console
  };
  vm.runInNewContext(workerSource, context, { filename: "service-worker.js" });
  return handlers.fetch;
}

function dispatch(fetchHandler, requestUrl, mode = "no-cors") {
  let responseHandlerRegistered = false;
  fetchHandler({
    request: { url: requestUrl, method: "GET", mode },
    respondWith() { responseHandlerRegistered = true; }
  });
  return responseHandlerRegistered;
}

test("legacy root worker leaves all standalone PWA navigation requests to their own scopes", () => {
  const handleFetch = createFetchHandler();
  for (const app of ["sajat", "ceges", "kozponti"]) {
    assert.equal(
      dispatch(handleFetch, `https://example.test/-ranyilv-ntart-/apps/${app}/`, "navigate"),
      false,
      `root worker must not intercept /apps/${app}/ navigation`
    );
    assert.equal(
      dispatch(handleFetch, `https://example.test/-ranyilv-ntart-/apps/${app}/index.html`),
      false,
      `root worker must not cache /apps/${app}/ assets`
    );
  }
});

test("legacy root worker still serves its own root PWA navigation and assets", () => {
  const handleFetch = createFetchHandler();
  assert.equal(dispatch(handleFetch, "https://example.test/-ranyilv-ntart-/", "navigate"), true);
  assert.equal(dispatch(handleFetch, "https://example.test/-ranyilv-ntart-/index.html"), true);
});

test("standalone route exclusion is scoped to the deployed repository path", () => {
  const handleFetch = createFetchHandler("https://example.test/custom-project/");
  assert.equal(dispatch(handleFetch, "https://example.test/custom-project/apps/sajat/", "navigate"), false);
  assert.equal(dispatch(handleFetch, "https://example.test/apps/sajat/", "navigate"), true);
});
