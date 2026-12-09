/* Read-only inventory: deliberately never calls indexedDB.open(). */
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
  global.MYSHIFT_INDEXEDDB_MIGRATION = Object.freeze({ inspectIndexedDB });
})(window);
