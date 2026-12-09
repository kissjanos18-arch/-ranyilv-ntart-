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
    const list = await factory.databases();
    const byName = new Map((list || []).map(item => [item.name, item]));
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

  function equalBytes(left, right) {
    if (left.byteLength !== right.byteLength) return false;
    const a = new Uint8Array(left);
    const b = new Uint8Array(right);
    for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
    return true;
  }

  async function equalValue(left, right) {
    if (left === right) return true;
    if (left instanceof Blob || right instanceof Blob) {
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
    if (Array.isArray(left) || Array.isArray(right)) {
      if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
      for (let i = 0; i < left.length; i += 1) if (!(await equalValue(left[i], right[i]))) return false;
      return true;
    }
    if (left && right && typeof left === "object" && typeof right === "object") {
      const leftKeys = Object.keys(left).sort();
      const rightKeys = Object.keys(right).sort();
      if (leftKeys.length !== rightKeys.length || leftKeys.some((key, index) => key !== rightKeys[index])) return false;
      for (const key of leftKeys) if (!(await equalValue(left[key], right[key]))) return false;
      return true;
    }
    return false;
  }

  async function compareRecords(sourceRecords, targetRecords) {
    if (!Array.isArray(sourceRecords) || !Array.isArray(targetRecords)) {
      throw new TypeError("A rekord-összehasonlításhoz két rekordtömb szükséges.");
    }
    const sourceById = new Map();
    const targetById = new Map();
    for (const record of sourceRecords) {
      if (!record || record.id === undefined || sourceById.has(record.id)) throw new Error("A forrásrekord hiányzó vagy duplikált id mezőt tartalmaz.");
      sourceById.set(record.id, record);
    }
    for (const record of targetRecords) {
      if (!record || record.id === undefined || targetById.has(record.id)) throw new Error("A célrekord hiányzó vagy duplikált id mezőt tartalmaz.");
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

  global.MYSHIFT_INDEXEDDB_MIGRATION = Object.freeze({ inspectIndexedDB, compareRecords });
})(window);
