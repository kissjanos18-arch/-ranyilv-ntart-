/* Read-only SAJÁT IndexedDB migration preflight panel. */
(() => {
  "use strict";
  const button = document.getElementById("personalMigrationInspect");
  const output = document.getElementById("personalMigrationReport");
  const prepareButton = document.getElementById("personalMigrationPrepare");
  const executeButton = document.getElementById("personalMigrationExecute");
  const cancelButton = document.getElementById("personalMigrationCancel");
  if (!button || !output) return;

  const labels = {
    "inspected-ready": "Forrás ellenőrizve",
    "source-missing": "Régi forrás nem található",
    "target-exists-review-required": "Céladatbázis már létezik – kézi ellenőrzés",
    "record-integrity-review-required": "Rekordhiba – kézi ellenőrzés",
    "inspection-error": "Olvasási hiba"
  };

  let preparedStrategy = "unknown";
  let preparedReady = false;
  let recoveryLocked = false;
  let migrationCompleted = false;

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
      const report = await api.inspectMigrationReadiness(
        window.indexedDB,
        window.MYSHIFT_RUNTIME && window.MYSHIFT_RUNTIME.user && window.MYSHIFT_RUNTIME.user.id
      );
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

  if (prepareButton) prepareButton.addEventListener("click", async () => {
    const preparation = window.MYSHIFT_PERSONAL_MIGRATION_PREPARATION;
    if (!preparation || typeof preparation.createArchiveAndReadOnlyPlan !== "function") {
      line("Az előkészítő szolgáltatás nem érhető el. Semmilyen adatváltozás nem történt.", "migration-report-warning");
      return;
    }
    if (typeof window.confirm !== "function" || !window.confirm("A felhőszinkron ideiglenesen leáll. Biztonsági archívum készül, majd csak olvasási másolási terv. Adatmásolás és törlés nem történik. Folytatod?")) return;
    prepareButton.disabled = true;
    prepareButton.textContent = "Biztonságos előkészítés folyamatban…";
    try {
      const result = await preparation.createArchiveAndReadOnlyPlan();
      preparedStrategy = result.plan && result.plan.mergePlan ? "merge-existing-targets" : "create-new-targets";
      preparedReady = true;
      output.replaceChildren();
      if (executeButton) { executeButton.hidden = false; executeButton.disabled = false; }
      if (cancelButton) { cancelButton.hidden = false; cancelButton.disabled = false; }
      line("Tulajdonos ellenőrizve: " + result.ownerUserId, "migration-report-success");
      line("Archívum: " + result.archive.archiveId + " · tartósan mentve és visszaellenőrizve.", "migration-report-success");
      line("Másolási terv: " + result.plan.code + " · csak olvasás, céladatbázis nem jött létre.", "migration-report-success");
      for (const entry of result.plan.databases) {
        line(entry.sourceName + " → " + entry.targetName + " · " + entry.recordCount + " rekord · " + entry.blobCount + " Blob · " + entry.blobBytes + " bájt");
      }
      line("A régi adatbázisok érintetlenek maradtak. A tényleges másoláshoz az alábbi külön gomb és újabb jóváhagyás szükséges.", "migration-report-success");
    } catch (error) {
      line("Az előkészítés blokkolva: " + String(error && error.message || error), "migration-report-warning");
    } finally {
      prepareButton.disabled = preparedReady || recoveryLocked || migrationCompleted;
      prepareButton.textContent = "Biztonsági archívum és másolási terv készítése";
    }
  });

  if (executeButton) executeButton.addEventListener("click", async () => {
    const preparation = window.MYSHIFT_PERSONAL_MIGRATION_PREPARATION;
    if (!preparation || typeof preparation.executePreparedCopy !== "function") {
      line("A másolómotor nem érhető el. Nem történt adatmásolás.", "migration-report-warning");
      return;
    }
    const confirmation = preparedStrategy === "merge-existing-targets"
      ? "FIGYELEM: a már létező SAJÁT IndexedDB-adatbázisokba csak a hiányzó rekordok kerülnek be. A meglévő rekordokat nem írjuk felül, a régi adatbázisok megmaradnak. Folytatod?"
      : "FIGYELEM: létrejön a két SAJÁT IndexedDB-céladatbázis, és átmásolódnak a rekordok. A régi adatbázisok megmaradnak. Folytatod?";
    if (typeof window.confirm !== "function" || !window.confirm(confirmation)) return;
    executeButton.disabled = true;
    executeButton.textContent = "Adatok másolása és ellenőrzése…";
    try {
      const result = await preparation.executePreparedCopy();
      preparedReady = false;
      migrationCompleted = true;
      output.replaceChildren();
      if (cancelButton) cancelButton.hidden = true;
      line(result.strategy === "merge-existing-targets"
        ? "A két már létező SAJÁT adatbázis összevezetése befejeződött és teljes tartalmában visszaellenőrzött."
        : "A két SAJÁT céladatbázis létrejött és teljes tartalmában visszaellenőrzött.", "migration-report-success");
      for (const entry of result.databases) {
        const added = Number.isSafeInteger(entry.addedCount) ? " · újonnan hozzáadva: " + entry.addedCount : "";
        line(entry.sourceName + " → " + entry.targetName + " · " + entry.recordCount + " rekord" + added + " · " + (entry.blobCount ?? 0) + " Blob · " + (entry.blobBytes ?? 0) + " bájt · ellenőrizve");
      }
      const syncLabels = {
        synchronized: "Felhőszinkron: sikeresen elindult az új, tulajdonoshoz kötött adattérben.",
        "conflict-review-required": "Felhőszinkron: az új adattér aktív, de felhőadat-ütközés felhasználói döntést igényel.",
        "retry-required": "Felhőszinkron: az új adattér aktív, a felhőkapcsolat ellenőrzése vagy újrapróbálása szükséges."
      };
      const syncMessage = syncLabels[result.cloudSyncStatus] ||
        "Felhőszinkron: az átállás eredménye nem érkezett vissza; ellenőrzés szükséges.";
      line("A régi adatbázisok változatlanul megmaradtak. " + syncMessage,
        result.cloudSyncStatus === "synchronized" ? "migration-report-success" : "migration-report-warning");
      executeButton.hidden = true;
      prepareButton.disabled = true;
    } catch (error) {
      const syncDiagnostics = window.MYSHIFT_PERSONAL_CLOUD_SYNC_DIAGNOSTICS;
      const lifecycleState = syncDiagnostics && typeof syncDiagnostics.getSnapshot === "function"
        ? syncDiagnostics.getSnapshot()?.state : "unknown";
      preparedReady = false;
      if (executeButton) executeButton.hidden = true;
      if (["copying", "verification-required", "recovery-required"].includes(lifecycleState) ||
          !["legacy-active", "new-namespace-active", "quiesced"].includes(lifecycleState)) {
        recoveryLocked = true;
        if (cancelButton) cancelButton.hidden = true;
        prepareButton.disabled = true;
        button.disabled = true;
      } else if (lifecycleState === "quiesced") {
        // A pre-copy gate may reject the plan while sync is safely quiesced.
        // Keep only the explicit cancel/recovery path available.
        if (cancelButton) { cancelButton.hidden = false; cancelButton.disabled = false; }
        prepareButton.disabled = true;
        button.disabled = true;
      } else {
        if (cancelButton) cancelButton.hidden = true;
        prepareButton.disabled = migrationCompleted;
        button.disabled = false;
      }
      if(error&&error.code==="owner-data-paths-not-ready"){
        line("A másolás még nincs engedélyezve: a SAJÁT alkalmazás minden adatútvonala nem használja igazoltan az új tulajdonosi tárhelyet. A régi adatok és a felhőszinkron változatlanok; másolás nem történt.", "migration-report-warning");
      }else{
        line("A másolás megállt, helyreállítási ellenőrzés szükséges: " + String(error && error.message || error), "migration-report-warning");
      }
    } finally {
      executeButton.disabled = recoveryLocked;
      executeButton.textContent = "Másolás indítása – külön jóváhagyással";
    }
  });

  if (cancelButton) cancelButton.addEventListener("click", async () => {
    if (recoveryLocked || migrationCompleted) return;
    cancelButton.disabled = true;
    try {
      const cancel = window.MYSHIFT_PERSONAL_MIGRATION_CANCEL;
      if (typeof cancel !== "function") throw new Error("A biztonságos megszakítás nem érhető el.");
      const result = await cancel();
      if (!result || result.ok !== true) throw new Error(result && result.code || "A megszakítás nem igazolható.");
      preparedReady = false;
      if (executeButton) { executeButton.hidden = true; executeButton.disabled = false; }
      cancelButton.hidden = true;
      prepareButton.disabled = false;
      button.disabled = false;
      output.replaceChildren();
      line("Az előkészítés megszakítva. A régi adattár aktív maradt; a biztonsági archívum érintetlenül megmaradt.", "migration-report-success");
    } catch (error) {
      line("A megszakítás nem sikerült: " + String(error && error.message || error) + ". A szinkron állapotát ellenőrizni kell.", "migration-report-warning");
      cancelButton.disabled = false;
    }
  });
})();
