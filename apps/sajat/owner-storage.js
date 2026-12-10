/* MYSHIFT SAJÁT – owner-scoped localStorage adapter.
 * Importing this module is inert. It never falls back to legacy/global keys.
 * A fresh immutable adapter must be created for each authenticated owner.
 */
(function (global) {
  "use strict";

  const PREFIX = "myshift_sajat_owner_v1:";
  const KEY_PATTERN = /^[a-zA-Z0-9._-]{1,120}$/;

  function validateOwnerId(ownerId) {
    if (typeof ownerId !== "string" || !ownerId.trim() ||
        ownerId.length > 128 || ownerId !== ownerId.trim() ||
        /[\u0000-\u001f\u007f]/.test(ownerId)) {
      throw new TypeError("Érvényes, hitelesített tulajdonosazonosító szükséges.");
    }
    return ownerId;
  }

  function validateKey(key) {
    if (typeof key !== "string" || !KEY_PATTERN.test(key)) {
      throw new TypeError("Érvénytelen személyes tárhelykulcs.");
    }
    return key;
  }

  function createOwnerStorage(options) {
    const storage = options && options.storage;
    const ownerId = validateOwnerId(options && options.ownerId);
    if (!storage || typeof storage.getItem !== "function" ||
        typeof storage.setItem !== "function" ||
        typeof storage.removeItem !== "function") {
      throw new TypeError("A tárhelyadapterhez localStorage-kompatibilis tároló szükséges.");
    }

    const ownerPrefix = PREFIX + encodeURIComponent(ownerId) + ":";
    const fullKey = key => ownerPrefix + validateKey(key);

    function getItem(key) { return storage.getItem(fullKey(key)); }
    function setItem(key, value) {
      if (value === undefined || value === null) {
        throw new TypeError("A személyes tárhely nem fogad el null vagy undefined értéket.");
      }
      storage.setItem(fullKey(key), String(value));
    }
    function removeItem(key) { storage.removeItem(fullKey(key)); }

    function listKeys() {
      if (!Number.isSafeInteger(storage.length) || typeof storage.key !== "function") {
        throw new TypeError("A tárhely nem támogatja a kulcsleltárt.");
      }
      const result = [], count = storage.length;
      for (let i = 0; i < count; i += 1) {
        const key = storage.key(i);
        if (typeof key === "string" && key.startsWith(ownerPrefix)) result.push(key.slice(ownerPrefix.length));
      }
      return result.sort();
    }

    function writeBatch(entries) {
      if (!Array.isArray(entries) || !entries.length) {
        throw new TypeError("A kötegelt mentéshez nem üres kulcslista szükséges.");
      }
      const normalized = entries.map(entry => {
        if (!entry || typeof entry !== "object") throw new TypeError("Hibás mentési bejegyzés.");
        const key = validateKey(entry.key);
        if (entry.value === null || entry.value === undefined) throw new TypeError("A kötegelt mentés nem fogad el null értéket.");
        return { key: fullKey(key), value: String(entry.value) };
      });
      if (new Set(normalized.map(entry => entry.key)).size !== normalized.length) {
        throw new Error("A kötegelt mentésben ismétlődő kulcs szerepel.");
      }

      const before = normalized.map(entry => ({ ...entry, previous: storage.getItem(entry.key) }));
      const attempted = [];
      try {
        for (const entry of before) {
          if (storage.getItem(entry.key) !== entry.previous) {
            throw new Error("A tárhely a mentés előtt párhuzamosan megváltozott.");
          }
          // Track before setItem/readback: a storage adapter may write and then
          // fail during verification, so rollback must include this key too.
          attempted.push(entry);
          storage.setItem(entry.key, entry.value);
          if (storage.getItem(entry.key) !== entry.value) {
            throw new Error("A személyes tárhely visszaellenőrzése sikertelen.");
          }
        }
      } catch (error) {
        const rollbackErrors = Array.isArray(error.rollbackErrors) ? error.rollbackErrors.slice() : [];
        for (const entry of attempted.reverse()) {
          try {
            const current = storage.getItem(entry.key);
            if (current !== entry.value) {
              if (current !== entry.previous) rollbackErrors.push({ key: entry.key, error: "Concurrent replacement preserved; rollback skipped" });
              continue;
            }
            if (entry.previous === null) storage.removeItem(entry.key);
            else storage.setItem(entry.key, entry.previous);
            if (storage.getItem(entry.key) !== entry.previous) {
              rollbackErrors.push({ key: entry.key, error: "Rollback readback failed" });
            }
          } catch (rollbackError) {
            rollbackErrors.push({ key: entry.key, error: String(rollbackError && rollbackError.message || rollbackError) });
          }
        }
        if (rollbackErrors.length) error.rollbackErrors = rollbackErrors;
        throw error;
      }
      return { ok: true, written: attempted.length };
    }

    return Object.freeze({ getItem, setItem, removeItem, listKeys, writeBatch, keyFor: key => fullKey(key) });
  }

  global.MYSHIFT_SAJAT_OWNER_STORAGE = Object.freeze({ createOwnerStorage, prefix: PREFIX });
})(typeof window !== "undefined" ? window : globalThis);
