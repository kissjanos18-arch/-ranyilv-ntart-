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
    myshift_cloud_baseline_v1: "myshift_sajat_cloud_baseline_v1"
  });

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
    return {
      ok: inspection.ok,
      readOnly: true,
      contentExposed: false,
      rows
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
    copyLocalStorage
  });
})(window);
