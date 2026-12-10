"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const http = require("node:http");
const test = require("node:test");
const { chromium, webkit } = require("playwright");
const browserLabel = process.env.MYSHIFT_BROWSER === "webkit" ? "WebKit" : "Chromium";
const browserType = browserLabel === "WebKit" ? webkit : chromium;

const migrationScript = path.join(__dirname, "indexeddb-migration.js");

async function startOriginServer() {
  const server = http.createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end("<!doctype html><html><body>MYSHIFT IndexedDB browser integration</body></html>");
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  return { url: "http://127.0.0.1:" + address.port, close: () => new Promise(resolve => server.close(resolve)) };
}

async function createFixture(page, originUrl, options = {}) {
  await page.goto(originUrl);
  await page.addScriptTag({ path: migrationScript });
  const result = await page.evaluate(async ({ conflict, sourceDrift, binaryStorage }) => {
    try {
    const ownerUserId = "chromium-owner";
    const archiveId = "chromium-archive-" + (conflict ? "conflict" : sourceDrift ? "drift" : "success");
    const backupSourceName = "myshift_auto_backups_v1";
    const jobSourceName = "myshift_job_file_v1";
    const backupTargetName = "myshift_sajat_auto_backups_v1:" + encodeURIComponent(ownerUserId);
    const jobTargetName = "myshift_sajat_job_file_v1:" + encodeURIComponent(ownerUserId);

    function openDatabase(name, storeName, records) {
      return new Promise((resolve, reject) => {
        const request = indexedDB.open(name, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath: "id" });
        request.onerror = () => reject(new Error("open " + name + " failed: " + (request.error?.name || "no IndexedDB error") + " " + (request.error?.message || "")));
        request.onblocked = () => reject(new Error("open " + name + " was blocked"));
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction(storeName, "readwrite");
          const store = tx.objectStore(storeName);
          for (const record of records) {
            try {
              const addRequest = store.add(record);
              addRequest.onerror = () => reject(new Error(
                "seed record " + name + "/" + record.id + " failed: " +
                (addRequest.error?.name || "no request error") + " " +
                (addRequest.error?.message || "")
              ));
            } catch (error) {
              reject(new Error("seed record " + name + "/" + record.id + " threw: " + String(error)));
            }
          }
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => reject(new Error("seed transaction " + name + " failed: " + (tx.error?.name || "no transaction error") + " " + (tx.error?.message || "")));
          tx.onabort = () => reject(new Error("seed transaction " + name + " aborted: " + (tx.error?.name || "no transaction error")));
        };
      });
    }

    function readRows(name, storeName) {
      return new Promise((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction(storeName, "readonly");
          const read = tx.objectStore(storeName).getAll();
          read.onsuccess = () => resolve(read.result);
          read.onerror = () => reject(read.error);
          tx.oncomplete = () => db.close();
        };
      });
    }

    function replaceRow(name, storeName, record) {
      return new Promise((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction(storeName, "readwrite");
          tx.objectStore(storeName).put(record);
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
      });
    }

    const backups = [
      { id: "backup-present", ownerId: ownerUserId, createdAt: "2026-01-01", data: { hours: 8 } },
      { id: "backup-new", ownerId: ownerUserId, createdAt: "2026-01-02", data: { hours: 6 } }
    ];
    const jobFiles = [
      { id: "file-present", name: "present.pdf", type: "application/pdf", blob: new Blob(["present"], { type: "application/pdf" }) },
      { id: "file-new", name: "new.pdf", type: "application/pdf", blob: new Blob(["browser-blob-bytes"], { type: "application/pdf" }) }
    ];
    if (binaryStorage) {
      for (const record of jobFiles) record.blob = await record.blob.arrayBuffer();
    }
    const payload = text => binaryStorage
      ? new TextEncoder().encode(text).buffer
      : new Blob([text], { type: "application/pdf" });

    fixtureStage = "seed source and target databases";
    await Promise.all([
      openDatabase(backupSourceName, "snapshots", backups),
      openDatabase(jobSourceName, "files", jobFiles),
      openDatabase(backupTargetName, "snapshots", [backups[0]]),
      openDatabase(jobTargetName, "files", [jobFiles[0]])
    ]);

    fixtureStage = "create archive envelope";
    const api = window.MYSHIFT_INDEXEDDB_MIGRATION;
    const envelopeResult = api.createOwnerArchiveEnvelope({
      ownerUserId, archiveId, createdAt: new Date().toISOString(),
      backups: { databaseName: backupSourceName, storeName: "snapshots", records: backups },
      jobFiles: { databaseName: jobSourceName, storeName: "files", records: jobFiles }
    });
    if (!envelopeResult.ok) throw new Error("Archive envelope: " + envelopeResult.code);
    fixtureStage = "persist owner archive";
    const archived = await api.storeOwnerArchiveEnvelope(indexedDB, envelopeResult.envelope, {
      ownerUserId, archiveId, sources: { backups, jobFiles }
    });
    if (!archived.ok) throw new Error("Archive persistence: " + archived.code);

    fixtureStage = "prepare conflict and source-drift scenario";
    if (conflict) {
      await replaceRow(backupTargetName, "snapshots", {
        id: "backup-present", ownerId: ownerUserId, createdAt: "2026-01-01", data: { hours: 999 }
      });
    }
    if (sourceDrift) {
      await replaceRow(jobSourceName, "files", {
        id: "file-new", name: "new.pdf",
        type: "application/pdf", blob: payload("changed-after-archive")
      });
    }

    const protection = () => ({
      state: "quiesced", status: "quiesced",
      pendingWrites: 0, pendingRetries: 0, pendingPulls: 0, pendingApplies: 0,
      pendingPolls: 0, pendingTimers: 0, quiesceComplete: true,
      migrationAllowed: true, syncAllowed: false, failClosed: true,
      sessionUserId: ownerUserId, ownerUserId, generation: "chromium-generation"
    });
    fixtureStage = "execute existing-target merge";
    const result = await api.executeExistingTargetMerge(indexedDB, {
      ownerUserId, archiveId, jobFileOwnerMarker: ownerUserId,
      getProtectionSnapshot: async () => protection()
    });
    fixtureStage = "read back migrated records";
    const [backupTargetRows, jobTargetRows, sourceJobRows] = await Promise.all([
      readRows(backupTargetName, "snapshots"),
      readRows(jobTargetName, "files"),
      readRows(jobSourceName, "files")
    ]);
    const copied = jobTargetRows.find(row => row.id === "file-new");
    return {
      result: { ok: result.ok, code: result.code, backups: result.backups, jobFiles: result.jobFiles },
      backupTargetIds: backupTargetRows.map(row => row.id).sort(),
      backupTargetExistingHours: backupTargetRows.find(row => row.id === "backup-present").data.hours,
      jobTargetIds: jobTargetRows.map(row => row.id).sort(),
      copiedBlobText: copied ? (copied.blob instanceof Blob
        ? await copied.blob.text()
        : new TextDecoder().decode(copied.blob instanceof ArrayBuffer ? copied.blob : copied.blob.buffer)) : null,
      copiedBlobType: copied ? (copied.blob instanceof Blob ? copied.blob.type : copied.type) : null,
      sourceJobBlobText: await (async () => {
        const value = sourceJobRows.find(row => row.id === "file-new").blob;
        return value instanceof Blob ? value.text() : new TextDecoder().decode(value instanceof ArrayBuffer ? value : value.buffer);
      })()
    };
    } catch (error) {
      return { fixtureError: error == null ? "null rejection" : String(error), fixtureStage, fixtureStack: error?.stack || null };
    }
  }, {
    conflict: options.conflict === true,
    sourceDrift: options.sourceDrift === true,
    binaryStorage: options.binaryStorage === true
  });
  if (result?.fixtureError) throw new Error("Browser IndexedDB fixture failed at " + result.fixtureStage + ": " + result.fixtureError + "\n" + (result.fixtureStack || ""));
  return result;
}

test(`${browserLabel} native IndexedDB executes add-only merge and preserves Blob bytes`, async () => {
  const browser = await browserType.launch({ headless: process.env.MYSHIFT_BROWSER === "webkit" ? false : true });
  const origin = await startOriginServer();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const result = await createFixture(page, origin.url, { binaryStorage: browserLabel === "WebKit" });
    assert.equal(result.result.ok, true, result.result.code);
    assert.equal(result.result.code, "existing-target-merge-verified");
    assert.deepEqual(result.backupTargetIds, ["backup-new", "backup-present"]);
    assert.deepEqual(result.jobTargetIds, ["file-new", "file-present"]);
    assert.equal(result.copiedBlobText, "browser-blob-bytes");
    assert.equal(result.copiedBlobType, "application/pdf");
    assert.equal(result.sourceJobBlobText, "browser-blob-bytes");
    await context.close();
  } finally {
    await browser.close();
    await origin.close();
  }
});

test(`${browserLabel} native IndexedDB blocks conflicting target content before either target write`, async () => {
  const browser = await browserType.launch({ headless: process.env.MYSHIFT_BROWSER === "webkit" ? false : true });
  const origin = await startOriginServer();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const result = await createFixture(page, origin.url, { conflict: true, binaryStorage: browserLabel === "WebKit" });
    assert.equal(result.result.ok, false);
    assert.equal(result.result.code, "existing-target-merge-conflict-or-incomplete-comparison");
    assert.equal(result.backupTargetExistingHours, 999);
    assert.deepEqual(result.backupTargetIds, ["backup-present"]);
    assert.deepEqual(result.jobTargetIds, ["file-present"]);
    await context.close();
  } finally {
    await browser.close();
    await origin.close();
  }
});

test(`${browserLabel} native IndexedDB blocks a binary payload changed after archive verification`, async () => {
  const browser = await browserType.launch({ headless: process.env.MYSHIFT_BROWSER === "webkit" ? false : true });
  const origin = await startOriginServer();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const result = await createFixture(page, origin.url, { sourceDrift: true, binaryStorage: browserLabel === "WebKit" });
    assert.equal(result.result.ok, false);
    assert.equal(result.result.code, "existing-target-merge-live-source-differs-from-archive");
    assert.deepEqual(result.backupTargetIds, ["backup-present"]);
    assert.deepEqual(result.jobTargetIds, ["file-present"]);
    assert.equal(result.sourceJobBlobText, "changed-after-archive");
    await context.close();
  } finally {
    await browser.close();
    await origin.close();
  }
});

test(`${browserLabel} ephemeral IndexedDB stores JOB FILE as ArrayBuffer and restores a Blob for use`, async () => {
  const browser = await browserType.launch({ headless: process.env.MYSHIFT_BROWSER === "webkit" ? false : true });
  const origin = await startOriginServer();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(origin.url);
    await page.addScriptTag({ path: path.join(__dirname, "personal-file-utils.js") });
    const result = await page.evaluate(async () => {
      const databaseName = "myshift-job-file-arraybuffer-smoke";
      const request = indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("files", { keyPath: "id" });
      const db = await new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const source = new Blob(["private-context-job-file"], { type: "application/pdf" });
      const bytes = await window.MYSHIFT_PERSONAL_FILE_UTILS.myshiftJobFileToStoredBytes(source);
      const write = db.transaction("files", "readwrite");
      write.objectStore("files").add({
        id: "file-1", name: "private.pdf", type: source.type, size: source.size,
        blob: bytes, blobStorageFormat: "arraybuffer-v1"
      });
      await new Promise((resolve, reject) => {
        write.oncomplete = resolve;
        write.onerror = () => reject(write.error);
        write.onabort = () => reject(write.error || new Error("JOB FILE write aborted"));
      });
      const read = db.transaction("files", "readonly");
      const record = await new Promise((resolve, reject) => {
        const get = read.objectStore("files").get("file-1");
        get.onsuccess = () => resolve(get.result);
        get.onerror = () => reject(get.error);
      });
      await new Promise((resolve, reject) => {
        read.oncomplete = resolve;
        read.onerror = () => reject(read.error);
      });
      db.close();
      const restored = window.MYSHIFT_PERSONAL_FILE_UTILS.myshiftJobFileToBlob(record.blob, record.type);
      return {
        storedAsArrayBuffer: record.blob instanceof ArrayBuffer,
        storedBytes: record.blob.byteLength,
        restoredType: restored && restored.type,
        restoredText: restored ? await restored.text() : null
      };
    });
    assert.equal(result.storedAsArrayBuffer, true);
    assert.equal(result.storedBytes, "private-context-job-file".length);
    assert.equal(result.restoredType, "application/pdf");
    assert.equal(result.restoredText, "private-context-job-file");
    await context.close();
  } finally {
    await browser.close();
    await origin.close();
  }
});
