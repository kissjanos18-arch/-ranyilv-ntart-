"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const test = require("node:test");
const { chromium } = require("playwright");

const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");

function sourceBetween(start, end) {
  const from = html.indexOf(start);
  const to = html.indexOf(end, from);
  assert.ok(from >= 0 && to > from, "GARAGE source boundaries must exist");
  return html.slice(from, to);
}

const garageSource = sourceBetween("function garageCurrentKm(v)", "function renderDriveVehicleOptions()");
const notifySource = sourceBetween("function garageNotifyOnce(id,title,message)", "function renderDriveVehicleOptions()");

async function createBrowserHarness() {
  const server = http.createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end("<!doctype html><html lang='hu'><body><output id='result'></output></body></html>");
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("http://127.0.0.1:" + server.address().port);
  await page.evaluate(({ garageSource, notifySource }) => {
    window.__garageState = {
      today: "2026-12-14",
      garageVehicles: [],
      drives: [],
      personalNotifications: [],
      writes: 0,
      canWrite: true,
      ownerValid: true,
      persistResult: true,
      badgeRenders: 0
    };
    const state = window.__garageState;
    window.today = () => state.today;
    window.garageVehicles = state.garageVehicles;
    window.drives = state.drives;
    window.personalNotifications = state.personalNotifications;
    window.myshiftCloudUser = { id: "owner-1" };
    window.myshiftCloudResolveOwnerRoute = () => ({
      ownerId: "owner-1",
      isCurrent: () => state.ownerValid
    });
    window.myshiftCloudCanWriteLocalState = () => state.canWrite;
    window.persist = () => { state.writes++; return state.persistResult; };
    window.renderPersonalNotificationBadge = () => { state.badgeRenders++; };
    window.__garageRun = new Function(
      "state",
      "const today=()=>state.today;" +
      "let garageVehicles=state.garageVehicles,drives=state.drives,personalNotifications=state.personalNotifications;" +
      "const myshiftCloudUser={id:'owner-1'};" +
      "const myshiftCloudResolveOwnerRoute=()=>({ownerId:'owner-1',isCurrent:()=>state.ownerValid});" +
      "const myshiftCloudCanWriteLocalState=()=>state.canWrite;" +
      "const persist=()=>{state.writes++;return state.persistResult;};" +
      garageSource +
      "return {garageCurrentKm,garageServiceRemainingKm,garageInspectionDaysLeft,garageNotifyOnce,garageRefreshAutomaticNotifications,getNotifications:()=>personalNotifications};"
    )(state);
    window.__garageRefresh = () => window.__garageRun.garageRefreshAutomaticNotifications();
    window.__garageSnapshot = () => ({
      notifications: window.__garageRun.getNotifications().map(n => ({ id: n.id, title: n.title, message: n.message, read: n.read })),
      writes: state.writes
    });
  }, { garageSource, notifySource });
  return {
    page,
    close: async () => { await browser.close(); await new Promise(resolve => server.close(resolve)); }
  };
}

test("GARAGE browser E2E: 2000, 1000 km and due reminders are emitted once at crossed thresholds", async () => {
  const h = await createBrowserHarness();
  try {
    const result = await h.page.evaluate(() => {
      const s = window.__garageState;
      s.garageVehicles.push({ id: "van-1", name: "Teszt furgon", initialKm: 10000, serviceKm: 13000 });
      s.drives.push({ vehicleId: "van-1", km: 1000 });
      window.__garageRefresh();
      const at2000 = window.__garageSnapshot().notifications.map(n => n.id);
      s.drives.push({ vehicleId: "van-1", km: 1000 });
      window.__garageRefresh();
      const at1000 = window.__garageSnapshot().notifications.map(n => n.id);
      s.drives.push({ vehicleId: "van-1", km: 1000 });
      window.__garageRefresh();
      const atDue = window.__garageSnapshot().notifications.map(n => n.id);
      window.__garageRefresh();
      return { at2000, at1000, atDue, final: window.__garageSnapshot() };
    });
    assert.deepEqual(result.at2000, ["service-km-2000:van-1:13000"]);
    assert.ok(result.at1000.includes("service-km-1000:van-1:13000"));
    assert.ok(result.atDue.includes("service-km-due:van-1:13000"));
    assert.equal(result.final.notifications.length, 3, "repeated refresh must not duplicate threshold notifications");
    assert.equal(result.final.writes, 3, "each newly added alert set is persisted once");
  } finally { await h.close(); }
});

test("GARAGE browser E2E: a jump across multiple thresholds creates all missed reminders", async () => {
  const h = await createBrowserHarness();
  try {
    const result = await h.page.evaluate(() => {
      const s = window.__garageState;
      s.garageVehicles.push({ id: "truck-1", name: "Teszt teherautó", initialKm: 5000, serviceKm: 10000 });
      s.drives.push({ vehicleId: "truck-1", km: 5000 });
      window.__garageRefresh();
      return window.__garageSnapshot().notifications.map(n => n.id).sort();
    });
    assert.deepEqual(result, [
      "service-km-1000:truck-1:10000",
      "service-km-2000:truck-1:10000",
      "service-km-due:truck-1:10000"
    ]);
  } finally { await h.close(); }
});

test("GARAGE browser E2E: inspection reminders cover 7 days, 1 day, today and overdue", async () => {
  const h = await createBrowserHarness();
  try {
    const result = await h.page.evaluate(() => {
      const s = window.__garageState;
      const addVehicle = (id, offset) => {
        const d = new Date(s.today + "T12:00:00");
        d.setDate(d.getDate() + offset);
        s.garageVehicles.push({ id, name: id, inspectionDate: d.toISOString().slice(0, 10) });
      };
      addVehicle("week", 7);
      addVehicle("tomorrow", 1);
      addVehicle("today", 0);
      addVehicle("overdue", -2);
      window.__garageRefresh();
      return window.__garageSnapshot().notifications.map(n => n.id).sort();
    });
    assert.deepEqual(result, [
      "inspection-1day:tomorrow:2026-12-15",
      "inspection-7day:week:2026-12-21",
      "inspection-overdue:overdue:2026-12-12",
      "inspection-today:today:2026-12-14"
    ]);
  } finally { await h.close(); }
});

test("GARAGE browser E2E: owner guard blocks writes and failed persistence rolls back notifications", async () => {
  const h = await createBrowserHarness();
  try {
    const result = await h.page.evaluate(() => {
      const s = window.__garageState;
      s.garageVehicles.push({ id: "guarded", name: "Védett jármű", initialKm: 0, serviceKm: 1000 });
      s.ownerValid = false;
      window.__garageRefresh();
      const blocked = window.__garageSnapshot();
      s.ownerValid = true;
      s.persistResult = false;
      window.__garageRefresh();
      const rolledBack = window.__garageSnapshot();
      return { blocked, rolledBack };
    });
    assert.equal(result.blocked.notifications.length, 0, "invalid owner route must not create notifications");
    assert.equal(result.blocked.writes, 0);
    assert.equal(result.rolledBack.notifications.length, 0, "failed persistence must roll back in-memory notifications");
    assert.equal(result.rolledBack.writes, 1);
  } finally { await h.close(); }
});


const sharedVehicleSource = sourceBetween("// --- SAJÁT GARAGE közös járműkezelés ---", "\nfunction resetGarageForm()");

async function createSharedVehicleBrowserHarness() {
  const server = http.createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end("<!doctype html><html lang='hu'><body></body></html>");
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:" + server.address().port);
  await page.evaluate((source) => {
    const state = {
      remoteKm: 10000,
      rpcCalls: [],
      rpcError: false,
      writes: 0,
      persistResult: true,
      badgeRenders: 0,
      garageVehicles: [{ id: "local-vehicle-1", sharedVehicleId: "shared-vehicle-1", initialKm: 12000 }],
      drives: [{ vehicleId: "local-vehicle-1", km: 200, sharedOdometerIdempotencyKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", sharedOdometerSyncStatus: "pending" }]
    };
    state.supabase = {
      from() {
        const builder = {
          select() { return this; },
          eq() { return this; },
          async maybeSingle() { return { data: { current_odometer_km: state.remoteKm }, error: null }; }
        };
        return builder;
      },
      async rpc(name, args) {
        state.rpcCalls.push({ name, args });
        if (state.rpcError) return { data: null, error: { message: "mock network error" } };
        state.remoteKm = Number((state.remoteKm + Number(args.p_distance_km)).toFixed(1));
        return { data: [{ event_id: "event-1", current_odometer_km: state.remoteKm, duplicate: false }], error: null };
      }
    };
    const run = new Function(
      "state",
      "const window=globalThis; const $=()=>null; " +
      "let garageVehicles=state.garageVehicles,drives=state.drives; " +
      "const myshiftSupabase=state.supabase,myshiftCloudUser={id:'owner-1'}; " +
      "const persist=()=>{state.writes++;return state.persistResult;}; let personalNotifications=[]; " +
      "const myshiftCloudCanWriteLocalState=()=>true,renderPersonalNotificationBadge=()=>{state.badgeRenders++;}; " +
      "const garageCurrentKm=v=>Math.max(0,Number(v.initialKm)||0)+drives.filter(d=>d.vehicleId===v.id).reduce((sum,d)=>sum+Math.max(0,Number(d.km)||0),0); " +
      "const garageSafe=v=>String(v); " +
      source +
      "return {garageSyncDriveToSharedVehicle,garageRetrySharedVehicleOdometerSync,sharedGarageNotifyRequests,getNotifications:()=>personalNotifications};"
    )(state);
    window.__sharedGarageState = state;
    window.__sharedGarageRun = run;
  }, sharedVehicleSource);
  return {
    page,
    close: async () => { await browser.close(); await new Promise(resolve => server.close(resolve)); }
  };
}

test("SAJÁT shared GARAGE browser E2E: vezetési mentés csak kumulált kilométert szinkronizál idempotensen", async () => {
  const h = await createSharedVehicleBrowserHarness();
  try {
    const result = await h.page.evaluate(async () => {
      const state = window.__sharedGarageState;
      const drive = state.drives[0];
      await window.__sharedGarageRun.garageSyncDriveToSharedVehicle(drive);
      const first = {
        status: drive.sharedOdometerSyncStatus,
        remoteKm: state.remoteKm,
        calls: state.rpcCalls.length,
        args: state.rpcCalls[0]?.args
      };
      await window.__sharedGarageRun.garageSyncDriveToSharedVehicle(drive);
      return { first, afterRetryCalls: state.rpcCalls.length };
    });
    assert.equal(result.first.status, "synced");
    assert.equal(result.first.remoteKm, 10200);
    assert.equal(result.first.calls, 1);
    assert.equal(result.first.args.p_distance_km, 200);
    assert.equal(result.first.args.p_vehicle_id, "shared-vehicle-1");
    assert.equal(result.first.args.p_idempotency_key, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    assert.deepEqual(Object.keys(result.first.args).sort(), ["p_distance_km","p_idempotency_key","p_note","p_vehicle_id"].sort());
    assert.equal(result.afterRetryCalls, 1, "a már szinkronizált vezetési bejegyzés nem küldhető el újra");
  } finally { await h.close(); }
});

test("SAJÁT shared GARAGE browser E2E: hálózati hiba után ugyanazzal az idempotenciakulccsal újrapróbálható", async () => {
  const h = await createSharedVehicleBrowserHarness();
  try {
    const result = await h.page.evaluate(async () => {
      const state = window.__sharedGarageState;
      const drive = state.drives[0];
      state.rpcError = true;
      await window.__sharedGarageRun.garageSyncDriveToSharedVehicle(drive);
      const failedStatus = drive.sharedOdometerSyncStatus;
      const firstKey = drive.sharedOdometerIdempotencyKey;
      state.rpcError = false;
      await window.__sharedGarageRun.garageSyncDriveToSharedVehicle(drive);
      return {
        failedStatus,
        finalStatus: drive.sharedOdometerSyncStatus,
        firstKey,
        retryKey: state.rpcCalls[2]?.args.p_idempotency_key,
        calls: state.rpcCalls.length,
        remoteKm: state.remoteKm
      };
    });
    assert.equal(result.failedStatus, "error");
    assert.equal(result.finalStatus, "synced");
    assert.equal(result.firstKey, result.retryKey, "újrapróbáláskor ugyanaz az idempotenciakulcs szükséges");
    assert.equal(result.calls, 3);
    assert.equal(result.remoteKm, 10200);
  } finally { await h.close(); }
});

test("SAJÁT shared GARAGE browser E2E: másik felhasználó által növelt közös óraállásra is ráadja az új utat", async () => {
  const h = await createSharedVehicleBrowserHarness();
  try {
    const result = await h.page.evaluate(async () => {
      const state = window.__sharedGarageState;
      state.remoteKm = 10500;
      const drive = {
        vehicleId: "shared:shared-vehicle-1",
        sharedVehicleId: "shared-vehicle-1",
        km: 300,
        sharedOdometerIdempotencyKey: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        sharedOdometerSyncStatus: "pending"
      };
      state.drives.push(drive);
      await window.__sharedGarageRun.garageSyncDriveToSharedVehicle(drive);
      return {
        status: drive.sharedOdometerSyncStatus,
        remoteKm: state.remoteKm,
        distance: state.rpcCalls[0]?.args.p_distance_km,
        vehicleId: state.rpcCalls[0]?.args.p_vehicle_id
      };
    });
    assert.equal(result.status, "synced");
    assert.equal(result.remoteKm, 10800);
    assert.equal(result.distance, 300);
    assert.equal(result.vehicleId, "shared-vehicle-1");
  } finally { await h.close(); }
});

test("SAJÁT shared GARAGE browser E2E: új kérelem, jóváhagyás, elutasítás és visszavonás értesítése duplikációmentes", async () => {
  const h = await createSharedVehicleBrowserHarness();
  try {
    const result = await h.page.evaluate(() => {
      const state = window.__sharedGarageState;
      const run = window.__sharedGarageRun;
      const requests = [
        { id: "request-pending", status: "pending", owner_user_id: "owner-1", created_at: "2026-12-14T10:00:00Z" },
        { id: "request-approved", status: "approved", requester_user_id: "owner-1", decided_at: "2026-12-14T10:01:00Z" },
        { id: "request-rejected", status: "rejected", requester_user_id: "owner-1", decided_at: "2026-12-14T10:02:00Z" },
        { id: "request-revoked", status: "cancelled", requester_user_id: "owner-1", decided_at: "2026-12-14T10:03:00Z" }
      ];
      run.sharedGarageNotifyRequests(requests, "owner-1");
      const firstCount = run.getNotifications().length;
      run.sharedGarageNotifyRequests(requests, "owner-1");
      return {
        firstCount,
        finalCount: run.getNotifications().length,
        titles: run.getNotifications().map(item => item.title),
        badgeRenders: state.badgeRenders
      };
    });
    assert.equal(result.firstCount, 4);
    assert.equal(result.finalCount, 4, "ugyanaz a kérelemállapot nem hozhat létre ismételt értesítést");
    assert.ok(result.titles.some(title => title.includes("visszavonva")));
    assert.equal(result.badgeRenders, 1);
  } finally { await h.close(); }
});

async function createSharedVehiclePanelHarness() {
  const server = http.createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end("<!doctype html><html lang='hu'><body><div id='sharedGarageOwnList'></div><div id='sharedGarageIncomingRequests'></div><div id='sharedGarageOutgoingRequests'></div><div id='sharedGarageAccessibleList'></div></body></html>");
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:" + server.address().port);
  await page.evaluate((source) => {
    const state = {
      garageVehicles: [{ id: "local-own", sharedVehicleId: "own-shared" }],
      cache: {
        vehicles: [
          { id: "own-shared", owner_user_id: "owner-1", plate: "ABC-123", make: "Toyota", current_odometer_km: 123000 },
          { id: "other-shared", owner_user_id: "owner-2", plate: "DEF-456", make: "Ford", current_odometer_km: 45600 }
        ],
        requests: [
          { id: "incoming-1", vehicle_id: "own-shared", owner_user_id: "owner-1", requester_user_id: "user-2", status: "pending" },
          { id: "outgoing-1", vehicle_id: "other-shared", requester_user_id: "owner-1", status: "approved" }
        ],
        access: [
          { id: "grant-own", vehicle_id: "own-shared", user_id: "user-2", status: "active" },
          { id: "grant-other", vehicle_id: "other-shared", user_id: "owner-1", status: "active" }
        ]
      }
    };
    const run = new Function(
      "state",
      "const window=globalThis; const $=id=>document.getElementById(id); " +
      "let garageVehicles=state.garageVehicles,drives=[]; " +
      "const myshiftCloudUser={id:'owner-1'},garageSafe=value=>String(value); " +
      "const myshiftSupabase={}; const persist=()=>true,personalNotifications=[]; " +
      "const myshiftCloudCanWriteLocalState=()=>true,renderPersonalNotificationBadge=()=>{}; " +
      source +
      "return {renderSharedGaragePanel,setCache:value=>{sharedGarageCache=value;}};"
    )(state);
    run.setCache(state.cache);
    run.renderSharedGaragePanel();
  }, sharedVehicleSource);
  return {
    page,
    close: async () => { await browser.close(); await new Promise(resolve => server.close(resolve)); }
  };
}

test("SAJÁT shared GARAGE browser E2E: tulajdonosi kérelem, megosztott jármű és hozzáférés-kezelés megjelenik", async () => {
  const h = await createSharedVehiclePanelHarness();
  try {
    const result = await h.page.evaluate(() => ({
      own: document.getElementById("sharedGarageOwnList").innerHTML,
      incoming: document.getElementById("sharedGarageIncomingRequests").innerHTML,
      outgoing: document.getElementById("sharedGarageOutgoingRequests").innerHTML,
      accessible: document.getElementById("sharedGarageAccessibleList").innerHTML
    }));
    assert.match(result.own, /ABC-123/);
    assert.match(result.own, /Kilométer-szinkron újrapróbálása/);
    assert.match(result.own, /Visszavonás/);
    assert.match(result.incoming, /Jóváhagyás/);
    assert.match(result.incoming, /Elutasítás/);
    assert.match(result.outgoing, /Jóváhagyva/);
    assert.match(result.accessible, /DEF-456/);
    assert.match(result.accessible, /Kilépés a megosztásból/);
  } finally { await h.close(); }
});
