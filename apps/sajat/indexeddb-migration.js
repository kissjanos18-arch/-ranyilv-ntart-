/* Read-only IndexedDB inventory and record comparison helpers. No DB is opened here. */
(function (global) {
  "use strict";
  const expected = [
    { name: "myshift_auto_backups_v1", target: "myshift_sajat_auto_backups_v1", store: "snapshots" },
    { name: "myshift_job_file_v1", target: "myshift_sajat_job_file_v1", store: "files" }
  ];

  async function inspectIndexedDB(factory) {
    if (!factory || typeof factory.databases !== "function") {
      return { supported: false, readOnly: true, databases: [], reason: "A böngésző nem támogatja az adatbázislista biztonságos lekérdezését." };
    }
    let list;
    try {
      list = await factory.databases();
    } catch (error) {
      return {
        supported: false,
        readOnly: true,
        databases: [],
        reason: error && error.message
          ? "Az IndexedDB-adatbázislista nem kérdezhető le: " + error.message
          : "Az IndexedDB-adatbázislista nem kérdezhető le."
      };
    }
    const byName = new Map((list || []).filter(item => item && typeof item.name === "string").map(item => [item.name, item]));
    return {
      supported: true,
      readOnly: true,
      databases: expected.map(item => {
        const source = byName.get(item.name);
        const target = byName.get(item.target);
        return {
          sourceName: item.name, targetName: item.target, storeName: item.store,
          sourceExists: Boolean(source), sourceVersion: source ? source.version : null,
          targetExists: Boolean(target), targetVersion: target ? target.version : null,
          status: !source ? "source-missing" : target ? "target-exists-review-required" : "ready-for-inspection"
        };
      })
    };
  }


  async function readDatabaseRecords(factory, databaseName, storeName) {
    if (!factory || typeof factory.databases !== "function" || typeof factory.open !== "function") {
      throw new Error("A böngésző nem támogatja a biztonságos IndexedDB-olvasást.");
    }
    if (typeof databaseName !== "string" || !databaseName || typeof storeName !== "string" || !storeName) {
      throw new TypeError("Érvényes adatbázis- és tárnév szükséges.");
    }

    const knownDatabases = await factory.databases();
    const known = (knownDatabases || []).find(item => item && item.name === databaseName);
    if (!known) throw new Error("A forrás IndexedDB-adatbázis nem létezik; megnyitása létrehozhatná, ezért a művelet leállt.");

    const db = await new Promise((resolve, reject) => {
      let request;
      let settled = false;
      const fail = error => {
        if (settled) return;
        settled = true;
        reject(error);
      };
      try { request = factory.open(databaseName); }
      catch (error) { fail(error); return; }
      request.onupgradeneeded = event => {
        try {
          event.target.transaction.abort();
        } catch (_) {}
        fail(new Error("Az adatbázis megnyitása verziófrissítést igényelne; a művelet biztonsági okból megszakadt."));
      };
      request.onerror = () => fail(request.error || new Error("Az IndexedDB-adatbázis nem nyitható meg."));
      request.onsuccess = () => {
        const openedDatabase = request.result;
        if (settled) {
          // A késői success esemény nem hagyhat nyitva kapcsolatot egy már elutasított kérés után.
          openedDatabase.close();
          return;
        }
        settled = true;
        resolve(openedDatabase);
      };
    });

    db.onversionchange = () => db.close();
    const storeNames = Array.from(db.objectStoreNames || []);
    if (!storeNames.includes(storeName)) {
      db.close();
      throw new Error("A kért object store nem található: " + storeName);
    }

    try {
      return await new Promise((resolve, reject) => {
        let transaction;
        let records;
        let settled = false;
        const fail = error => {
          if (settled) return;
          settled = true;
          reject(error || new Error("Az IndexedDB olvasása sikertelen."));
        };
        try {
          transaction = db.transaction(storeName, "readonly");
          const request = transaction.objectStore(storeName).getAll();
          request.onsuccess = () => { records = request.result || []; };
          request.onerror = () => fail(request.error);
          transaction.oncomplete = () => {
            if (settled) return;
            settled = true;
            resolve({
              databaseName,
              databaseVersion: db.version,
              storeName,
              storeNames,
              readOnly: true,
              records
            });
          };
          transaction.onerror = () => fail(transaction.error);
          transaction.onabort = () => fail(transaction.error || new Error("Az IndexedDB olvasási tranzakció megszakadt."));
        } catch (error) {
          fail(error);
        }
      });
    } finally {
      db.close();
    }
  }

  async function inspectMigrationReadiness(factory) {
    const inventory = await inspectIndexedDB(factory);
    const report = {
      supported: inventory.supported,
      readOnly: true,
      ready: inventory.supported,
      databases: []
    };
    if (!inventory.supported) {
      report.ready = false;
      report.databases = inventory.databases;
      return report;
    }

    for (const item of inventory.databases) {
      const entry = {
        sourceName: item.sourceName,
        targetName: item.targetName,
        storeName: item.storeName,
        sourceExists: item.sourceExists,
        targetExists: item.targetExists,
        sourceVersion: item.sourceVersion,
        targetVersion: item.targetVersion,
        status: item.status,
        recordCount: null,
        uniqueIdCount: null,
        missingIdCount: null,
        duplicateIds: [],
        blobCount: null,
        blobBytes: null
      };
      if (!item.sourceExists || item.targetExists) {
        report.ready = false;
        report.databases.push(entry);
        continue;
      }
      try {
        const result = await readDatabaseRecords(factory, item.sourceName, item.storeName);
        const summary = inspectRecordSet(result.records);
        Object.assign(entry, {
          sourceVersion: result.databaseVersion,
          recordCount: summary.recordCount,
          uniqueIdCount: summary.uniqueIdCount,
          missingIdCount: summary.missingIdCount,
          duplicateIds: summary.duplicateIds,
          blobCount: summary.blobCount,
          blobBytes: summary.blobBytes,
          status: summary.ok ? "inspected-ready" : "record-integrity-review-required"
        });
        if (!summary.ok) report.ready = false;
      } catch (error) {
        entry.status = "inspection-error";
        entry.error = error && error.message ? error.message : String(error);
        report.ready = false;
      }
      report.databases.push(entry);
    }
    return report;
  }

  function equalBytes(left, right) {
    if (left.byteLength !== right.byteLength) return false;
    const a = new Uint8Array(left);
    const b = new Uint8Array(right);
    for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
    return true;
  }

  function clonePairMemo(source) {
    return {
      leftToRight: new Map(source.leftToRight),
      rightToLeft: new Map(source.rightToLeft)
    };
  }

  function commitPairMemo(target, source) {
    target.leftToRight = new Map(source.leftToRight);
    target.rightToLeft = new Map(source.rightToLeft);
  }

  async function equalMapEntries(leftEntries, rightEntries, index, used, pairs) {
    if (index >= leftEntries.length) return pairs;
    const [leftKey, leftValue] = leftEntries[index];
    for (let candidate = 0; candidate < rightEntries.length; candidate += 1) {
      if (used.has(candidate)) continue;
      const candidatePairs = clonePairMemo(pairs);
      if (!(await equalValue(leftKey, rightEntries[candidate][0], candidatePairs))) continue;
      if (!(await equalValue(leftValue, rightEntries[candidate][1], candidatePairs))) continue;
      const nextUsed = new Set(used);
      nextUsed.add(candidate);
      const result = await equalMapEntries(leftEntries, rightEntries, index + 1, nextUsed, candidatePairs);
      if (result) return result;
    }
    return null;
  }

  async function equalSetValues(leftValues, rightValues, index, used, pairs) {
    if (index >= leftValues.length) return pairs;
    for (let candidate = 0; candidate < rightValues.length; candidate += 1) {
      if (used.has(candidate)) continue;
      const candidatePairs = clonePairMemo(pairs);
      if (!(await equalValue(leftValues[index], rightValues[candidate], candidatePairs))) continue;
      const nextUsed = new Set(used);
      nextUsed.add(candidate);
      const result = await equalSetValues(leftValues, rightValues, index + 1, nextUsed, candidatePairs);
      if (result) return result;
    }
    return null;
  }

  async function equalValue(left, right, seenPairs) {
    if (left === right && (left === null || typeof left !== "object")) return true;
    if (left === null || right === null || typeof left !== "object" || typeof right !== "object") return false;

    const pairs = seenPairs || { leftToRight: new Map(), rightToLeft: new Map() };
    if (pairs.leftToRight.has(left)) return pairs.leftToRight.get(left) === right;
    if (pairs.rightToLeft.has(right)) return pairs.rightToLeft.get(right) === left;
    pairs.leftToRight.set(left, right);
    pairs.rightToLeft.set(right, left);

    if (typeof Blob !== "undefined" && (left instanceof Blob || right instanceof Blob)) {
      if (!(left instanceof Blob) || !(right instanceof Blob)) return false;
      if (left.size !== right.size || left.type !== right.type) return false;
      return equalBytes(await left.arrayBuffer(), await right.arrayBuffer());
    }
    if (left instanceof ArrayBuffer || right instanceof ArrayBuffer) {
      return left instanceof ArrayBuffer && right instanceof ArrayBuffer && equalBytes(left, right);
    }
    if (ArrayBuffer.isView(left) || ArrayBuffer.isView(right)) {
      if (!ArrayBuffer.isView(left) || !ArrayBuffer.isView(right) || left.constructor !== right.constructor || left.byteLength !== right.byteLength) return false;
      return equalBytes(left.buffer.slice(left.byteOffset, left.byteOffset + left.byteLength), right.buffer.slice(right.byteOffset, right.byteOffset + right.byteLength));
    }
    if (left instanceof Date || right instanceof Date) {
      return left instanceof Date && right instanceof Date && left.getTime() === right.getTime();
    }
    if (left instanceof RegExp || right instanceof RegExp) {
      return left instanceof RegExp && right instanceof RegExp && left.source === right.source && left.flags === right.flags && left.lastIndex === right.lastIndex;
    }
    if (left instanceof Map || right instanceof Map) {
      if (!(left instanceof Map) || !(right instanceof Map) || left.size !== right.size) return false;
      const result = await equalMapEntries(Array.from(left.entries()), Array.from(right.entries()), 0, new Set(), clonePairMemo(pairs));
      if (!result) return false;
      commitPairMemo(pairs, result);
      return true;
    }
    if (left instanceof Set || right instanceof Set) {
      if (!(left instanceof Set) || !(right instanceof Set) || left.size !== right.size) return false;
      const result = await equalSetValues(Array.from(left.values()), Array.from(right.values()), 0, new Set(), clonePairMemo(pairs));
      if (!result) return false;
      commitPairMemo(pairs, result);
      return true;
    }
    if (Array.isArray(left) || Array.isArray(right)) {
      if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
      for (let i = 0; i < left.length; i += 1) if (!(await equalValue(left[i], right[i], pairs))) return false;
      return true;
    }
    if (Object.getPrototypeOf(left) !== Object.getPrototypeOf(right)) return false;
    const leftKeys = Object.keys(left).sort();
    const rightKeys = Object.keys(right).sort();
    if (leftKeys.length !== rightKeys.length || leftKeys.some((key, index) => key !== rightKeys[index])) return false;
    for (const key of leftKeys) if (!(await equalValue(left[key], right[key], pairs))) return false;
    return true;
  }

  function inspectRecordSet(records) {
    if (!Array.isArray(records)) throw new TypeError("A rekordleltárhoz rekordtömb szükséges.");
    const seen = new Set();
    const missingIds = [];
    const duplicateIds = [];
    let blobCount = 0;
    let blobBytes = 0;
    const visited = new WeakSet();

    function inspectValue(rootValue) {
      const pending = [rootValue];
      while (pending.length) {
        const value = pending.pop();
        if (!value || typeof value !== "object" || visited.has(value)) continue;
        visited.add(value);
        if (typeof Blob !== "undefined" && value instanceof Blob) {
          blobCount += 1;
          blobBytes += value.size;
          continue;
        }
        if (Array.isArray(value)) {
          for (let i = 0; i < value.length; i += 1) pending.push(value[i]);
        } else if (value instanceof Map) {
          value.forEach((entryValue, entryKey) => {
            pending.push(entryKey);
            pending.push(entryValue);
          });
        } else if (value instanceof Set) {
          value.forEach(entryValue => pending.push(entryValue));
        } else {
          const keys = Object.keys(value);
          for (let i = 0; i < keys.length; i += 1) pending.push(value[keys[i]]);
        }
      }
    }

    records.forEach(record => {
      if (!record || record.id === undefined || record.id === null) {
        missingIds.push(null);
      } else if (seen.has(record.id)) {
        duplicateIds.push(record.id);
      } else {
        seen.add(record.id);
      }
      inspectValue(record);
    });

    return {
      ok: missingIds.length === 0 && duplicateIds.length === 0,
      recordCount: records.length,
      uniqueIdCount: seen.size,
      missingIdCount: missingIds.length,
      duplicateIds,
      blobCount,
      blobBytes,
      readOnly: true
    };
  }

  async function compareRecords(sourceRecords, targetRecords) {
    if (!Array.isArray(sourceRecords) || !Array.isArray(targetRecords)) {
      throw new TypeError("A rekord-összehasonlításhoz két rekordtömb szükséges.");
    }
    const sourceById = new Map();
    const targetById = new Map();
    for (const record of sourceRecords) {
      if (!record || record.id === undefined || record.id === null || sourceById.has(record.id)) throw new Error("A forrásrekord hiányzó vagy duplikált id mezőt tartalmaz.");
      sourceById.set(record.id, record);
    }
    for (const record of targetRecords) {
      if (!record || record.id === undefined || record.id === null || targetById.has(record.id)) throw new Error("A célrekord hiányzó vagy duplikált id mezőt tartalmaz.");
      targetById.set(record.id, record);
    }
    const missingIds = [];
    const mismatchedIds = [];
    for (const [id, source] of sourceById) {
      if (!targetById.has(id)) {
        missingIds.push(id);
      } else if (!(await equalValue(source, targetById.get(id)))) {
        mismatchedIds.push(id);
      }
    }
    const extraIds = [...targetById.keys()].filter(id => !sourceById.has(id));
    return {
      ok: missingIds.length === 0 && mismatchedIds.length === 0 && extraIds.length === 0,
      sourceCount: sourceRecords.length,
      targetCount: targetRecords.length,
      missingIds,
      mismatchedIds,
      extraIds
    };
  }

  global.MYSHIFT_INDEXEDDB_MIGRATION = Object.freeze({ inspectIndexedDB, readDatabaseRecords, inspectRecordSet, inspectMigrationReadiness, compareRecords });
})(window);
