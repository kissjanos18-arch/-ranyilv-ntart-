/*
 * MYSHIFT SAJÁT – explicit, non-destructive localStorage migration helper.
 *
 * This file is intentionally NOT loaded by index.html yet.
 * It performs no work on import. A future migration must call
 * copyLocalStorage() with an explicit, reviewed legacy->target mapping.
 *
 * Guarantees:
 * - never deletes or overwrites a legacy key;
 * - checks every destination collision before writing anything;
 * - verifies each copied value after writing;
 * - rolls back only newly-created target keys if a write/verification fails;
 * - returns a report and leaves legacy values untouched.
 */
(function (global) {
  "use strict";

  function validateMapping(mapping) {
    if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) {
      throw new TypeError("A migrációhoz explicit kulcsleképezés szükséges.");
    }

    const entries = Object.entries(mapping);
    if (!entries.length) {
      throw new Error("A migrációs kulcslista üres.");
    }

    const targets = new Set();
    for (const [legacyKey, targetKey] of entries) {
      if (typeof legacyKey !== "string" || !legacyKey.trim() ||
          typeof targetKey !== "string" || !targetKey.trim()) {
        throw new Error("A migrációs kulcsok csak nem üres szövegek lehetnek.");
      }
      if (legacyKey === targetKey) {
        throw new Error("A régi és az új kulcs nem lehet azonos: " + legacyKey);
      }
      if (targets.has(targetKey)) {
        throw new Error("Több régi kulcs ugyanarra az új kulcsra mutat: " + targetKey);
      }
      targets.add(targetKey);
    }
    return entries;
  }

  function inspectLocalStorage(storage, mapping) {
    const entries = validateMapping(mapping);
    const rows = entries.map(([legacyKey, targetKey]) => {
      const legacyValue = storage.getItem(legacyKey);
      const targetValue = storage.getItem(targetKey);
      return {
        legacyKey,
        targetKey,
        legacyExists: legacyValue !== null,
        targetExists: targetValue !== null,
        valuesMatch: legacyValue !== null && legacyValue === targetValue,
        status: legacyValue === null
          ? "legacy-missing"
          : targetValue === null
            ? "ready-to-copy"
            : legacyValue === targetValue
              ? "already-migrated"
              : "target-conflict"
      };
    });
    return {
      ok: rows.every(row => row.status !== "target-conflict"),
      rows
    };
  }

  const PERSONAL_KEY_MAPPING = Object.freeze({
    works: "myshift_sajat_works",
    drives: "myshift_sajat_drives",
    projects: "myshift_sajat_projects",
    settings: "myshift_sajat_settings",
    myshift_garage_vehicles_v1: "myshift_sajat_garage_vehicles_v1",
    myshift_drive_active_v1: "myshift_sajat_drive_active_v1",
    mp_unlocked_workhour_milestones: "myshift_sajat_unlocked_workhour_milestones",
    myshift_local_owner_v1: "myshift_sajat_local_owner_v1",
    myshift_cloud_baseline_v1: "myshift_sajat_cloud_baseline_v1",
    mp_works: "myshift_sajat_legacy_mp_works",
    mp_settings: "myshift_sajat_legacy_mp_settings",
    mp_last_reminder_date: "myshift_sajat_last_reminder_date"
  });

  // Keys already created inside the personal namespace are inventoried separately:
  // they are native target data, not legacy values to be copied.
  const PERSONAL_NATIVE_KEYS = Object.freeze([
    "myshift_sajat_last_workspace_v1"
  ]);

  const PERSONAL_ARCHIVE_PREFIX = Object.freeze({
    legacy: "myshift_local_archive_v1:",
    target: "myshift_sajat_local_archive_v1:"
  });

  function inspectPrefixedLocalStorage(storage, sourcePrefix, targetPrefix) {
    if (!storage || !Number.isSafeInteger(storage.length) ||
        typeof storage.key !== "function" ||
        typeof storage.getItem !== "function" ||
        typeof sourcePrefix !== "string" || !sourcePrefix ||
        typeof targetPrefix !== "string" || !targetPrefix ||
        sourcePrefix === targetPrefix ||
        sourcePrefix.startsWith(targetPrefix) ||
        targetPrefix.startsWith(sourcePrefix)) {
      return { ok: false, readOnly: true, supported: false, entries: [], status: "unsupported-storage-interface" };
    }
    const entries = [];
    const keys = [];
    const initialLength = storage.length;
    if (initialLength > 10000) {
      return { ok: false, readOnly: true, supported: true, entries, status: "archive-entry-limit-exceeded" };
    }
    for (let index = 0; index < initialLength; index += 1) {
      const key = storage.key(index);
      if (typeof key === "string" && key.startsWith(sourcePrefix)) keys.push(key);
    }
    for (const key of keys) {
      const suffix = key.slice(sourcePrefix.length);
      if (!suffix) return { ok: false, readOnly: true, supported: true, entries, status: "invalid-archive-key" };
      const targetKey = targetPrefix + suffix;
      const sourceValue = storage.getItem(key);
      const targetValue = storage.getItem(targetKey);
      if (sourceValue === null) {
        return { ok: false, readOnly: true, supported: true, entries, status: "archive-changed-during-inspection" };
      }
      entries.push({
        legacyKey: key,
        targetKey,
        legacyLength: sourceValue === null ? 0 : sourceValue.length,
        targetLength: targetValue === null ? 0 : targetValue.length,
        status: sourceValue === null ? "legacy-missing" :
          targetValue === null ? "ready-to-copy" :
          targetValue === sourceValue ? "already-migrated" : "target-conflict"
      });
    }
    return {
      ok: entries.every(entry => entry.status !== "target-conflict" && entry.status !== "legacy-missing"),
      readOnly: true,
      supported: true,
      entries,
      status: entries.some(entry => entry.status === "target-conflict") ? "target-conflict" : "ready"
    };
  }

  function copyPrefixedLocalStorage(storage, sourcePrefix, targetPrefix) {
    const inspection = inspectPrefixedLocalStorage(storage, sourcePrefix, targetPrefix);
    if (!inspection.supported || !inspection.ok) {
      throw new Error("Az archívum-migráció előellenőrzése nem biztonságos: " + inspection.status);
    }
    // Capture a private source snapshot before writing. Re-check it immediately
    // before each destination write so a concurrent archive update is never
    // silently copied as if it were the inspected version.
    const sourceSnapshot = new Map(
      inspection.entries.map(entry => [entry.legacyKey, storage.getItem(entry.legacyKey)])
    );
    if (inspection.entries.some(entry => sourceSnapshot.get(entry.legacyKey) === null)) {
      throw new Error("Az archívum forrása az előellenőrzés után megváltozott.");
    }
    const confirmed = inspectPrefixedLocalStorage(storage, sourcePrefix, targetPrefix);
    if (!confirmed.ok ||
        confirmed.entries.length !== inspection.entries.length ||
        confirmed.entries.some((entry, index) =>
          entry.legacyKey !== inspection.entries[index].legacyKey ||
          storage.getItem(entry.legacyKey) !== sourceSnapshot.get(entry.legacyKey)
        )) {
      throw new Error("Az archívum forrása az előellenőrzés közben megváltozott.");
    }

    const created = [];
    const copied = [];
    try {
      for (const entry of inspection.entries) {
        const sourceValue = storage.getItem(entry.legacyKey);
        const expectedSourceValue = sourceSnapshot.get(entry.legacyKey);
        const currentTarget = storage.getItem(entry.targetKey);
        if (sourceValue !== expectedSourceValue) {
          throw new Error("Az archívum forrása másolás közben megváltozott: " + entry.legacyKey);
        }
        if (currentTarget === sourceValue) {
          copied.push({ ...entry, status: "already-migrated" });
          continue;
        }
        if (sourceValue === null || currentTarget !== null) {
          throw new Error("Az archívum célkulcsa időközben megváltozott: " + entry.targetKey);
        }
        storage.setItem(entry.targetKey, sourceValue);
        created.push({ targetKey: entry.targetKey, expectedValue: sourceValue });
        if (storage.getItem(entry.targetKey) !== sourceValue) {
          throw new Error("Az archívum célkulcsának visszaellenőrzése sikertelen: " + entry.targetKey);
        }
        copied.push({ ...entry, status: "copied" });
      }
    } catch (error) {
      for (const item of created.reverse()) {
        try {
          if (storage.getItem(item.targetKey) === item.expectedValue) storage.removeItem(item.targetKey);
          else {
            if (!error.rollbackSkipped) error.rollbackSkipped = [];
            error.rollbackSkipped.push({ targetKey: item.targetKey, reason: "A célérték időközben megváltozott." });
          }
        } catch (rollbackError) {
          if (!error.rollbackErrors) error.rollbackErrors = [];
          error.rollbackErrors.push({ targetKey: item.targetKey, message: String(rollbackError && rollbackError.message || rollbackError) });
        }
      }
      throw error;
    }
    return { ok: true, copied, legacyKeysPreserved: true, legacyKeysDeleted: 0 };
  }

  function inspectPersonalStorageReadiness(storage) {
    const inspection = inspectLocalStorage(storage, PERSONAL_KEY_MAPPING);
    const rows = inspection.rows.map(row => {
      const value = storage.getItem(row.legacyKey);
      return {
        ...row,
        legacyLength: value === null ? 0 : value.length,
        targetLength: (() => {
          const target = storage.getItem(row.targetKey);
          return target === null ? 0 : target.length;
        })()
      };
    });
    const archives = inspectPrefixedLocalStorage(
      storage, PERSONAL_ARCHIVE_PREFIX.legacy, PERSONAL_ARCHIVE_PREFIX.target
    );
    const nativeKeys = PERSONAL_NATIVE_KEYS.map(key => {
      const value = storage.getItem(key);
      return {
        key,
        exists: value !== null,
        valueLength: value === null ? 0 : value.length,
        status: value === null ? "not-yet-created" : "native-personal-key"
      };
    });
    return {
      ok: inspection.ok && archives.ok,
      readOnly: true,
      contentExposed: false,
      rows,
      nativeKeys,
      archives
    };
  }

  function copyLocalStorage(storage, mapping) {
    const entries = validateMapping(mapping);
    const inspection = inspectLocalStorage(storage, mapping);

    if (!inspection.ok) {
      const conflicts = inspection.rows
        .filter(row => row.status === "target-conflict")
        .map(row => row.targetKey);
      throw new Error(
        "A migráció megszakadt: az új kulcs már eltérő adatot tartalmaz: " +
        conflicts.join(", ")
      );
    }

    const createdTargets = [];
    const copied = [];
    try {
      for (const [legacyKey, targetKey] of entries) {
        const legacyValue = storage.getItem(legacyKey);
        if (legacyValue === null) {
          copied.push({ legacyKey, targetKey, status: "legacy-missing" });
          continue;
        }

        const existingTarget = storage.getItem(targetKey);
        if (existingTarget === legacyValue) {
          copied.push({ legacyKey, targetKey, status: "already-migrated" });
          continue;
        }
        // Re-check immediately before writing: another tab may have populated
        // the destination after the initial full preflight inspection.
        if (existingTarget !== null) {
          throw new Error(
            "A migráció megszakadt: az új kulcs időközben eltérő adatot kapott: " +
            targetKey
          );
        }

        // All destinations are still empty at the last available check.
        storage.setItem(targetKey, legacyValue);
        createdTargets.push({ targetKey, expectedValue: legacyValue });

        if (storage.getItem(targetKey) !== legacyValue) {
          throw new Error("Az új kulcs ellenőrzése sikertelen: " + targetKey);
        }
        copied.push({ legacyKey, targetKey, status: "copied" });
      }
    } catch (error) {
      for (const created of createdTargets.reverse()) {
        const { targetKey, expectedValue } = created;
        try {
          // Never remove a destination that another tab changed after our write.
          if (storage.getItem(targetKey) === expectedValue) {
            storage.removeItem(targetKey);
          } else {
            if (!error.rollbackSkipped) error.rollbackSkipped = [];
            error.rollbackSkipped.push({ targetKey, reason: "A célérték időközben megváltozott; kézi ellenőrzés szükséges." });
          }
        } catch (rollbackError) {
          // Keep the original error; report rollback failures for manual recovery.
          if (!error.rollbackErrors) error.rollbackErrors = [];
          error.rollbackErrors.push({
            targetKey,
            message: String(rollbackError && rollbackError.message || rollbackError)
          });
        }
      }
      throw error;
    }

    return {
      ok: true,
      copied,
      legacyKeysPreserved: true,
      legacyKeysDeleted: 0
    };
  }

  global.MYSHIFT_STORAGE_MIGRATION = Object.freeze({
    inspectLocalStorage,
    inspectPersonalStorageReadiness,
    inspectPrefixedLocalStorage,
    copyPrefixedLocalStorage,
    copyLocalStorage
  });
})(window);
