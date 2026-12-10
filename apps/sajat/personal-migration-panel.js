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
      const ready = report.supported === true && report.ready === true &&
        report.databases.length === 2 &&
        report.databases.every(entry => entry.status === "inspected-ready");
      line(ready
        ? "Előellenőrzés: a két forrás szerkezetileg és rekordleltár szerint vizsgálható. Ez még nem migrációs engedély."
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
