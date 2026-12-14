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
