"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = __dirname;
const runtime = fs.readFileSync(path.join(root, "runtime.js"), "utf8");
const personal = fs.readFileSync(path.join(root, "..", "sajat", "index.html"), "utf8");
const company = fs.readFileSync(path.join(root, "..", "ceges", "company-bootstrap.js"), "utf8");
const centralHtml = fs.readFileSync(path.join(root, "..", "kozponti", "index.html"), "utf8");

test("shared runtime exposes authentication infrastructure only", () => {
  for (const method of ["initialize", "subscribe", "signIn", "signUp", "resetPasswordForEmail", "updateUser", "signOut", "getClient"]) {
    assert.match(runtime, new RegExp(method));
  }
  assert.doesNotMatch(runtime, /myshift_is_platform_admin|organization_members|myshift_platform_|cloud-sync|localStorage|sessionStorage|indexedDB/);
});

test("shared runtime protects newer auth events from stale session responses", () => {
  assert.match(runtime, /sessionRevision/);
  assert.match(runtime, /revisionAtStart/);
  assert.match(runtime, /state\.sessionRevision===revisionAtStart/);
});

test("all three PWA entry points load the same shared auth runtime", () => {
  assert.ok(personal.includes("../shared/runtime.js"));
  assert.ok(company.includes("../shared/runtime.js"));
  assert.ok(centralHtml.includes("../shared/runtime.js"));
});

test("shared runtime publishes immutable API and supports listener unsubscribe", () => {
  assert.match(runtime, /window\.MYSHIFT_RUNTIME=Object\.freeze/);
  assert.match(runtime, /return \(\)=>listeners\.delete\(listener\)/);
});
