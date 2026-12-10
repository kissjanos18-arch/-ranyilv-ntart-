"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const source = fs.readFileSync(path.join(__dirname, "owner-storage.js"), "utf8");

function createStorage(initial = {}, options = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) {
      if (options.failKey === key) throw new Error("quota/write failure");
      values.set(key, String(value));
    },
    removeItem(key) { values.delete(key); },
    get length() { return values.size; },
    key(index) { return Array.from(values.keys())[index] ?? null; },
    snapshot() { return Object.fromEntries(values); }
  };
}
function load() {
  const window = {};
  vm.runInNewContext(source, { window, globalThis: {} });
  return window.MYSHIFT_SAJAT_OWNER_STORAGE;
}
test("owner namespace isolates two authenticated users", () => {
  const api = load(), storage = createStorage();
  const a = api.createOwnerStorage({ storage, ownerId: "user-a" });
  const b = api.createOwnerStorage({ storage, ownerId: "user-b" });
  a.setItem("works", "A");
  b.setItem("works", "B");
  assert.equal(a.getItem("works"), "A");
  assert.equal(b.getItem("works"), "B");
  assert.notEqual(a.keyFor("works"), b.keyFor("works"));
});
test("adapter never falls back to legacy or unscoped keys", () => {
  const api = load(), storage = createStorage({ works: "legacy" });
  const owner = api.createOwnerStorage({ storage, ownerId: "user-a" });
  assert.equal(owner.getItem("works"), null);
  owner.setItem("works", "new");
  assert.equal(storage.getItem("works"), "legacy");
  assert.equal(storage.getItem(owner.keyFor("works")), "new");
});
test("owner identifier and logical keys are validated", () => {
  const api = load(), storage = createStorage();
  for (const ownerId of ["", " user ", "bad\nuser", "x".repeat(129), null]) {
    assert.throws(() => api.createOwnerStorage({ storage, ownerId }));
  }
  const owner = api.createOwnerStorage({ storage, ownerId: "valid-user" });
  for (const key of ["", "../works", "a:b", "a b", "x".repeat(121)]) {
    assert.throws(() => owner.getItem(key));
  }
});
test("owner key inventory lists only the current owner's keys", () => {
  const api = load(), storage = createStorage();
  const a = api.createOwnerStorage({ storage, ownerId: "a" });
  const b = api.createOwnerStorage({ storage, ownerId: "b" });
  a.setItem("settings", "{}"); b.setItem("works", "[]");
  assert.deepEqual(Array.from(a.listKeys()), ["settings"]);
  assert.deepEqual(Array.from(b.listKeys()), ["works"]);
});
test("batch writes are verified and duplicate keys are rejected", () => {
  const api = load(), storage = createStorage();
  const owner = api.createOwnerStorage({ storage, ownerId: "a" });
  assert.equal(owner.writeBatch([{ key: "works", value: "[]" }, { key: "settings", value: "{}" }]).written, 2);
  assert.throws(() => owner.writeBatch([{ key: "works", value: "1" }, { key: "works", value: "2" }]), /ismétlődő/);
});
test("batch failure rolls back only values written by this batch", () => {
  const api = load(), storage = createStorage({}, { failKey: "myshift_sajat_owner_v1:a:settings" });
  const owner = api.createOwnerStorage({ storage, ownerId: "a" });
  assert.throws(() => owner.writeBatch([{ key: "works", value: "[]" }, { key: "settings", value: "{}" }]), /quota/);
  assert.equal(owner.getItem("works"), null);
  assert.equal(owner.getItem("settings"), null);
});
test("batch rollback preserves a concurrently replaced value", () => {
  const api = load(), storage = createStorage();
  const owner = api.createOwnerStorage({ storage, ownerId: "a" });
  const original = storage.setItem.bind(storage);
  let writes = 0;
  storage.setItem = (key, value) => {
    writes += 1;
    original(key, value);
    if (writes === 1) storage.setItem = (otherKey, otherValue) => original(otherKey, otherValue);
    if (writes === 1) original("myshift_sajat_owner_v1:a:works", "other-tab");
    if (writes === 2) throw new Error("later failure");
  };
  assert.throws(() => owner.writeBatch([{ key: "works", value: "ours" }, { key: "settings", value: "{}" }]), /visszaellenőrzése sikertelen/);
  assert.equal(owner.getItem("works"), "other-tab");
});
test("loading the adapter is inert", () => {
  const window = {};
  let touched = false;
  vm.runInNewContext(source, { window, localStorage: { getItem() { touched = true; } }, globalThis: {} });
  assert.equal(touched, false);
});

test("batch readback failure rolls back the just-written key and verifies restoration", () => {
  const api = load(), storage = createStorage();
  const owner = api.createOwnerStorage({ storage, ownerId: "a" });
  const originalGet = storage.getItem.bind(storage);
  let failReadback = true;
  storage.getItem = key => {
    if (key === "myshift_sajat_owner_v1:a:works" && failReadback &&
        originalGet(key) === "new-value") {
      failReadback = false;
      return null;
    }
    return originalGet(key);
  };
  assert.throws(() => owner.writeBatch([{ key: "works", value: "new-value" }]), /visszaellenőrzése sikertelen/);
  assert.equal(originalGet("myshift_sajat_owner_v1:a:works"), null);
});
test("batch rollback reports and preserves a concurrent replacement", () => {
  const api = load(), storage = createStorage();
  const owner = api.createOwnerStorage({ storage, ownerId: "a" });
  const originalSet = storage.setItem.bind(storage);
  let injectReplacement = true;
  storage.setItem = (key, value) => {
    originalSet(key, value);
    if (key === "myshift_sajat_owner_v1:a:works" && injectReplacement) {
      injectReplacement = false;
      originalSet(key, "concurrent-value");
      throw new Error("readback/write race");
    }
  };
  assert.throws(error => owner.writeBatch([{ key: "works", value: "ours" }]), error => {
    assert.equal(Array.isArray(error.rollbackErrors), true);
    assert.equal(error.rollbackErrors[0].error, "Concurrent replacement preserved; rollback skipped");
    return true;
  });
  assert.equal(owner.getItem("works"), "concurrent-value");
});
