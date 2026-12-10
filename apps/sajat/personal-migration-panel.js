/* Read-only SAJÁT IndexedDB migration preflight panel. */
(() => {
  "use strict";
  const button = document.getElementById("personalMigrationInspect");
  const output = document.getElementById("personalMigrationReport");
  if (!button || !output) return;

  const labels = {
    "inspected-ready": "Forrás ellenőrizve",
    "source-missing": "Régi forrás nem található",
    "target-exists-review-required": "Céladatbázis már létezik – kézi ellenőrzés",
    "record-integrity-review-required": "Rekordhiba – kézi ellenőrzés",
    "inspection-error": "Olvasási hiba"
  };

  function line(text, className) {
    const node = document.createElement("p");
    node.textContent = text;
    if (className) node.className = className;
    output.appendChild(node);
  }

  button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = "Ellenőrzés folyamatban…";
    output.replaceChildren();
    line("Csak olvasási ellenőrzés. Adatmásolás, adatbázis-létrehozás és törlés nem történik.");
    try {
      const api = window.MYSHIFT_INDEXEDDB_MIGRATION;
      if (!api || typeof api.inspectMigrationReadiness !== "function") {
        throw new Error("Az IndexedDB ellenőrző modul nem töltődött be.");
      }
      const report = await api.inspectMigrationReadiness(window.indexedDB);
      if (!report || report.readOnly !== true || !Array.isArray(report.databases)) {
        throw new Error("Az ellenőrzés nem adott vissza biztonságos, csak olvasási jelentést.");
      }
      for (const entry of report.databases) {
        const status = labels[entry.status] || entry.status || "Ismeretlen állapot";
        const counts = Number.isSafeInteger(entry.recordCount)
          ? " · " + entry.recordCount + " rekord · " + entry.blobCount + " Blob · " + entry.blobBytes + " bájt"
          : "";
        line(entry.sourceName + " → " + entry.targetName + ": " + status + counts);
        if (entry.error) line("Részlet: " + entry.error);
      }
      const ownerSession = window.MYSHIFT_SAJAT_OWNER_SESSION;
      const runtime = window.MYSHIFT_RUNTIME;
      let ownerVerified = false;
      if (ownerSession && typeof ownerSession.getState === "function" && runtime) {
        const state = ownerSession.getState();
        const runtimeUserId = runtime.user && runtime.user.id;
        ownerVerified = state && state.ready === true &&
          typeof state.ownerId === "string" && state.ownerId.trim() &&
          runtime.ready === true && runtimeUserId === state.ownerId;
        line(ownerVerified
          ? "Tulajdonosi munkamenet: ellenőrizve (" + state.ownerId + ")."
          : "Tulajdonosi munkamenet: nem igazolható – a migráció előkészítése blokkolva.",
          ownerVerified ? "migration-report-success" : "migration-report-warning");
      } else {
        line("Tulajdonosi munkamenet: az Auth/owner ellenőrző modul nem érhető el – blokkolva.", "migration-report-warning");
      }
      const syncDiagnostics = window.MYSHIFT_PERSONAL_CLOUD_SYNC_DIAGNOSTICS;
      let syncVerified = false;
      if (syncDiagnostics && typeof syncDiagnostics.getSnapshot === "function") {
        const sync = syncDiagnostics.getSnapshot();
        syncVerified = !!sync && sync.state === "quiesced" && sync.status === "quiesced" &&
          sync.activeOperations === 0 && sync.pendingWrites === 0 &&
          sync.pendingRetries === 0 && sync.pendingPulls === 0 &&
          sync.pendingApplies === 0 && sync.pendingPolls === 0 &&
          sync.pendingTimers === 0 && sync.quiesceComplete === true &&
          sync.migrationAllowed === true && sync.syncAllowed === false &&
          sync.failClosed === true && sync.sessionUserId === (ownerSession?.getState()?.ownerId || "") &&
          sync.ownerUserId === sync.sessionUserId &&
          typeof sync.generation === "string" && sync.generation.trim();
        line(syncVerified
          ? "Felhőszinkron-védelem: leállított, üres műveleti sorral és egyező tulajdonossal ellenőrizve."
          : "Felhőszinkron-védelem: jelenleg aktív vagy nem teljesen ellenőrizhető. A migráció blokkolva; a normál szinkron működését ez az ellenőrzés nem állítja le.",
          syncVerified ? "migration-report-success" : "migration-report-warning");
      } else {
        line("Felhőszinkron-védelem: diagnosztikai kapcsolat nem érhető el – migráció blokkolva.", "migration-report-warning");
      }
      const ready = ownerVerified && syncVerified && report.supported === true && report.ready === true &&
        report.databases.length === 2 &&
        report.databases.every(entry => entry.status === "inspected-ready");
      line(ready
        ? "Előellenőrzés: a források, tulajdonos és szinkronvédelem ellenőrizve. Ez még nem migrációs engedély; archiválás, tulajdonosi alapállapot és másolási terv továbbra is szükséges."
        : "Előellenőrzés: a migráció jelenleg nem engedélyezhető. A hiányzó vagy eltérő feltételeket előbb rendezni kell.",
        ready ? "migration-report-success" : "migration-report-warning");
    } catch (error) {
      line("Az ellenőrzés megszakadt: " + String(error && error.message || error), "migration-report-warning");
    } finally {
      button.disabled = false;
      button.textContent = "IndexedDB-források ellenőrzése";
    }
  });
})();
