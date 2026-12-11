"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "personal-dashboard-utils.js"), "utf8");

function loadModule({ reducedMotion = false } = {}) {
  const frames = [];
  const window = { matchMedia: () => ({ matches: reducedMotion }) };
  const sandbox = {
    window, Number, Math, Object,
    performance: { now: () => 100 },
    requestAnimationFrame: callback => frames.push(callback)
  };
  vm.runInNewContext(source, sandbox, { filename: "personal-dashboard-utils.js" });
  return { window, frames };
}

test("metricHTML preserves the dashboard metric markup contract", () => {
  const { window } = loadModule();
  assert.equal(window.metricHTML("Ledolgozott idő", "8,5 óra"),
    '<div class="metric"><small>Ledolgozott idő</small><strong data-countup>8,5 óra</strong></div>');
  assert.equal(window.metricHTML, window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.metricHTML);
});

test("count-up animation respects reduced-motion preference", () => {
  const { window, frames } = loadModule({ reducedMotion: true });
  const node = { textContent: "12 óra", dataset: {} };
  window.animateCountUps({ querySelectorAll: () => [node] });
  assert.equal(frames.length, 0);
  assert.equal(node.textContent, "12 óra");
  assert.equal(node.dataset.counted, undefined);
});

test("count-up animation preserves labels, decimals, and final value", () => {
  const { window, frames } = loadModule();
  const node = { textContent: "Összesen 1 234,50 óra", dataset: {} };
  window.animateCountUps({ querySelectorAll: () => [node] });
  assert.equal(node.dataset.counted, "true");
  assert.equal(node.textContent, "Összesen 0,00 óra");
  assert.equal(frames.length, 1);
  frames.shift()(720);
  assert.equal(node.textContent, "Összesen " + Number(1234.5).toLocaleString("hu-HU", {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  }) + " óra");
  assert.equal(frames.length, 0);
});

test("count-up animation ignores malformed values and already animated nodes", () => {
  const { window, frames } = loadModule();
  const malformed = { textContent: "nincs adat", dataset: {} };
  const counted = { textContent: "8 óra", dataset: { counted: "true" } };
  window.animateCountUps({ querySelectorAll: () => [malformed, counted] });
  assert.equal(frames.length, 0);
  assert.equal(malformed.dataset.counted, undefined);
  assert.equal(counted.textContent, "8 óra");
});

test("dashboard helper namespace is frozen and exposes legacy globals", () => {
  const { window } = loadModule();
  assert.equal(window.animateCountUps, window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.animateCountUps);
  assert.ok(Object.isFrozen(window.MYSHIFT_PERSONAL_DASHBOARD_UTILS));
});

test("year heatmap renders all months, leap days, and Hungarian weekday layout", () => {
  const { window } = loadModule();
  const html = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.buildYearHeatmap(2024, [], value => value);
  assert.equal((html.match(/class="heat-month"/g) || []).length, 12);
  assert.match(html, /2024-02-29/);
  assert.match(html, /<h4>február<\/h4>/);
  assert.match(html, /<span>H<\/span><span>K<\/span><span>Sze<\/span>/);
});

test("year heatmap preserves work, leave, sick leave, and non-work categories", () => {
  const { window } = loadModule();
  const entries = [
    { date: "2026-01-01", category: "Munka" },
    { date: "2026-01-02", category: "Szabadság" },
    { date: "2026-01-03", category: "Betegszabadság" },
    { date: "2026-01-04", category: "Nem dolgoztam" }
  ];
  const html = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.buildYearHeatmap(2026, entries, value => value);
  assert.match(html, /heat-day work" title="2026-01-01 · Munka"/);
  assert.match(html, /heat-day vacation" title="2026-01-02 · Szabadság"/);
  assert.match(html, /heat-day sick" title="2026-01-03 · Betegszabadság"/);
  assert.match(html, /heat-day off" title="2026-01-04 · Nem dolgoztam"/);
});

test("year heatmap applies the supplied escaping helper and handles missing entry arrays", () => {
  const { window } = loadModule();
  const escapeHtml = value => "ESCAPED:" + String(value);
  const html = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.buildYearHeatmap(2026, [
    { date: "2026-01-01", category: "Munka" }
  ], escapeHtml);
  assert.match(html, /title="ESCAPED:2026-01-01 · Munka"/);
  assert.equal(typeof window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.buildYearHeatmap(2026, null, escapeHtml), "string");
});

test("achievement preview hides records when the feature is disabled", () => {
  const { window } = loadModule();
  const html = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.achievementPreviewHTML(
    false, [], [], value => value, value => String(value)
  );
  assert.equal(html, '<p class="muted">Kikapcsolva – a rekordok nem jelennek meg.</p>');
});

test("achievement preview totals only work entries and preserves driving summaries", () => {
  const { window } = loadModule();
  const html = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.achievementPreviewHTML(
    true,
    [
      { category: "Munka", hours: 8 },
      { category: "Munka", hours: 10 },
      { category: "Szabadság", hours: 8 },
      { category: "Nem dolgoztam", hours: 0 }
    ],
    [{ km: 12.5 }, { km: -4 }, { km: "7" }],
    entry => entry.hours,
    value => String(value).replace(".", ",")
  );
  assert.match(html, /Összes munkaóra<\/small><strong>18 óra/);
  assert.match(html, /Leghosszabb munkanap<\/small><strong>10 óra/);
  assert.match(html, /Összes vezetett út<\/small><strong>19,5 km/);
  assert.doesNotMatch(html, /Szabadság|Nem dolgoztam/);
});

test("achievement preview safely handles missing collections", () => {
  const { window } = loadModule();
  const html = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.achievementPreviewHTML(
    true, null, null, () => 0, String
  );
  assert.match(html, /Összes munkaóra<\/small><strong>0 óra/);
  assert.match(html, /Összes vezetett út<\/small><strong>0 km/);
});

test("watchdog renderer presents the quiet state when there are no issues", () => {
  const { window } = loadModule();
  assert.equal(
    window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.watchdogHTML([]),
    '<div class="watchdog-quiet"><span class="watchdog-dot"></span><span>Adatok ellenőrizve</span></div>'
  );
});

test("watchdog renderer escapes issue text and limits visible details to eight", () => {
  const { window } = loadModule();
  const issues = ['<script>alert("x")</script>', ...Array.from({ length: 9 }, (_, i) => "Ellenőrzés " + i)];
  const html = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.watchdogHTML(issues);
  assert.match(html, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);
  assert.equal((html.match(/<li>/g) || []).length, 8);
  assert.match(html, /10 ellenőrizendő adat/);
  assert.doesNotMatch(html, /Ellenőrzés 8/);
});

test("watchdog renderer treats missing issue collections as an empty state", () => {
  const { window } = loadModule();
  assert.match(window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.watchdogHTML(null), /Adatok ellenőrizve/);
});

test("watchdog issue analysis detects duplicate work dates and incomplete work entries", () => {
  const { window } = loadModule();
  const works = [
    { date: "2026-12-01", category: "Munka", start: "08:00", end: "16:00", breakMinutes: 30 },
    { date: "2026-12-01", category: "Szabadság" },
    { date: "2026-12-02", category: "Munka", start: "", end: "16:00" }
  ];
  const issues = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.getWatchdogIssues(
    works, [], () => 7.5, () => 0
  );
  assert.equal(issues.length, 2);
  assert.match(issues[0], /2026-12-01: több munkabejegyzés/);
  assert.match(issues[1], /2026-12-02: hiányzik a kezdés/);
});

test("watchdog issue analysis detects invalid driving values and deduplicates messages", () => {
  const { window } = loadModule();
  const drives = [
    { date: "2026-12-03", km: -2, departure: "08:00", arrival: "07:00" },
    { date: "2026-12-03", km: -2, departure: "08:00", arrival: "07:00" }
  ];
  const issues = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.getWatchdogIssues(
    [], drives, () => 0, () => -1
  );
  assert.equal(issues.length, 2);
  assert.match(issues[0], /negatív kilométerérték/);
  assert.match(issues[1], /ellenőrizendő vezetési idő/);
});

test("watchdog issue analysis safely accepts missing data collections", () => {
  const { window } = loadModule();
  const issues = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.getWatchdogIssues(null, null, () => 0, () => 0);
  assert.equal(issues.length, 0);
});

test("daily timeline view sorts work and driving events chronologically", () => {
  const { window } = loadModule();
  const view = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.buildDailyTimelineView(
    "2026-12-01",
    [{ date: "2026-12-01", category: "Munka", start: "08:00", end: "16:00", breakMinutes: 30, workplace: "Műhely" }],
    [
      { date: "2026-12-01", departure: "17:00", arrival: "17:30", km: 12, note: "Hazafelé" },
      { date: "2026-12-01", departure: "07:00", arrival: "07:30", km: 10, note: "Munkába" }
    ],
    {
      hours: () => 7.5, duration: () => 0.5, overtime: () => 0,
      fmt: value => String(value).replace(".", ","), timeMinutes: value => {
        const [h, m] = String(value || "00:00").split(":").map(Number); return h * 60 + m;
      },
      minutesTime: value => String(value), escapeHtml: value => String(value)
    }
  );
  assert.equal(view.tripCount, 2);
  assert.equal(view.eventCount, 7);
  assert.ok(view.contentHtml.indexOf("Munkába") < view.contentHtml.indexOf("Munkakezdés"));
  assert.ok(view.contentHtml.indexOf("Munka vége") < view.contentHtml.indexOf("Hazafelé"));
  assert.match(view.summaryHtml, /Megtett út/);
});

test("daily timeline hides absence-day trips without mutating original driving records", () => {
  const { window } = loadModule();
  const drives = [{ date: "2026-12-02", departure: "08:00", arrival: "08:30", km: 8 }];
  const view = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.buildDailyTimelineView(
    "2026-12-02",
    [{ date: "2026-12-02", category: "Szabadság", leaveHours: 8 }],
    drives,
    { hours: () => 0, duration: () => 0, overtime: () => 0, fmt: String, timeMinutes: () => 0, minutesTime: String, escapeHtml: String }
  );
  assert.equal(view.isAbsence, true);
  assert.equal(view.tripCount, 0);
  assert.match(view.contentHtml, /Rögzített távollét/);
  assert.equal(drives.length, 1);
});

test("daily timeline shows an empty state when no work or trip exists", () => {
  const { window } = loadModule();
  const view = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.buildDailyTimelineView(
    "2026-12-03", [], [],
    { hours: () => 0, duration: () => 0, overtime: () => 0, fmt: String, timeMinutes: () => 0, minutesTime: String, escapeHtml: String }
  );
  assert.equal(view.eventCount, 0);
  assert.match(view.contentHtml, /Erre a napra még nincs adat/);
});

test("home dashboard aggregates monthly work, absences, workplace share and driving totals", () => {
  const { window } = loadModule();
  const view = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.buildHomeDashboardView(
    "2026-12-09",
    [
      { date: "2026-12-01", category: "Munka", workplace: "Műhely" },
      { date: "2026-12-02", category: "Munka", workplace: "Projekt <A>" },
      { date: "2026-12-03", category: "Szabadság" },
      { date: "2026-12-04", category: "Betegszabadság" },
      { date: "2026-12-05", category: "Nem dolgoztam" }
    ],
    [
      { date: "2026-12-01", category: "Munka", workplace: "Műhely" },
      { date: "2026-12-02", category: "Munka", workplace: "Projekt <A>" },
      { date: "2026-12-03", category: "Szabadság" },
      { date: "2026-01-03", category: "Szabadság" }
    ],
    [
      { date: "2026-12-01", km: 12, departure: "07:00", arrival: "07:30" },
      { date: "2026-12-02", km: 8, departure: "16:00", arrival: "16:45" },
      { date: "2026-11-30", km: 100, departure: "08:00", arrival: "09:00" }
    ],
    [{ name: "Projekt A" }, { name: "Projekt B" }],
    {
      hours: entry => entry.workplace === "Műhely" ? 8 : 6,
      duration: () => 0.5,
      fmt: value => String(value).replace(".", ","),
      escapeHtml: value => String(value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch])
    }
  );
  assert.equal(view.total, 14);
  assert.equal(view.vacation, 1);
  assert.equal(view.sick, 1);
  assert.equal(view.vacationUsed, 2);
  assert.equal(view.km, 20);
  assert.equal(view.driveHours, 1);
  assert.equal(view.avg, 7);
  assert.equal(view.dayCount, 2);
  assert.equal(view.projectCount, 2);
  assert.match(view.placeHtml, /Projekt &lt;A&gt;/);
  assert.match(view.recentHtml, /Projekt &lt;A&gt;/);
  assert.equal((view.trendHtml.match(/cmd-trend-col/g) || []).length, 6);
});

test("home dashboard handles empty collections without fabricating activity", () => {
  const { window } = loadModule();
  const view = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.buildHomeDashboardView(
    "2026-12-09", [], [], [], [],
    { hours: () => 0, duration: () => 0, fmt: String, escapeHtml: String }
  );
  assert.equal(view.total, 0);
  assert.equal(view.vacationUsed, 0);
  assert.equal(view.km, 0);
  assert.equal(view.driveHours, 0);
  assert.equal(view.dayCount, 0);
  assert.equal(view.projectCount, 0);
  assert.match(view.placeHtml, /még nincs rögzített munkanap/);
  assert.match(view.recentHtml, /legutóbbi bejegyzések/);
});

test("yearly dashboard builds monthly and quarterly totals without mixing other years", () => {
  const { window } = loadModule();
  const calculate = rows => {
    const work = rows.filter(row => row.category === "Munka");
    const extra = work.reduce((sum, row) => sum + (row.extra || 0), 0);
    return { normal: work.length * 8, extra, total: work.length * 24000 + extra * 4500 };
  };
  const rows = [
    { date: "2026-01-05", category: "Munka" },
    { date: "2026-02-05", category: "Munka", extra: 2 },
    { date: "2026-04-05", category: "Szabadság" },
    { date: "2026-05-05", category: "Betegszabadság" },
    { date: "2026-06-05", category: "Nem dolgoztam" },
    { date: "2025-12-31", category: "Munka" }
  ];
  const view = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.buildYearlyDashboardView(2026, rows, {
    calculate, fmt: String, money: value => value + " Ft", vacationAllowance: 25
  });
  assert.equal(view.monthlyData.length, 12);
  assert.equal(view.quarters.length, 4);
  assert.equal(view.totalHours, 18);
  assert.equal(view.vacation, 1);
  assert.equal(view.sick, 1);
  assert.equal(view.workDays, 2);
  assert.equal(view.quarters[0].hours, 18);
  assert.equal(view.quarters[1].hours, 0);
  assert.match(view.html, /24 nap maradt a keretből/);
  assert.equal((view.html.match(/class="yearly-month"/g) || []).length, 24);
  assert.match(view.html, /Feb volt a legerősebb hónapod/);
});
test("yearly dashboard renders an honest empty state", () => {
  const { window } = loadModule();
  const view = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.buildYearlyDashboardView(2026, [], {
    calculate: () => ({ normal: 0, extra: 0, total: 0 }), fmt: String, money: String
  });
  assert.equal(view.totalHours, 0);
  assert.equal(view.monthlyData.length, 12);
  assert.match(view.html, /Ehhez az évhez még nincs rögzített adat/);
});

test("statistics dashboard aggregates monthly trends, weekdays, absences and driving separately", () => {
  const { window } = loadModule();
  const byMonth = {
    "2026-07": [{ date: "2026-07-06", category: "Munka", workplace: "Műhely", hours: 8 }],
    "2026-08": [{ date: "2026-08-03", category: "Munka", workplace: "Projekt <A>", hours: 6 }],
    "2026-09": [{ date: "2026-09-02", category: "Munka", workplace: "Projekt <A>", hours: 7 }],
    "2026-10": [{ date: "2026-10-05", category: "Munka", workplace: "Műhely", hours: 8 }],
    "2026-11": [{ date: "2026-11-02", category: "Munka", workplace: "Műhely", hours: 8 }],
    "2026-12": [
      { date: "2026-12-01", category: "Munka", workplace: "Projekt <A>", hours: 8 },
      { date: "2026-12-02", category: "Szabadság" },
      { date: "2026-12-03", category: "Betegszabadság" }
    ]
  };
  const getMonth = key => byMonth[key] || [];
  const allWorks = Object.values(byMonth).flat();
  const view = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.buildStatisticsDashboardView(
    "2026-12", getMonth, allWorks,
    [{ date: "2026-12-01", km: 22, departure: "07:00", arrival: "08:00" }],
    { calculate: rows => ({ normal: rows.filter(row => row.category === "Munka").length * 8, extra: 2, total: 24000 }),
      hours: row => row.hours || 0, duration: () => 1, fmt: String, money: value => value + " Ft",
      escapeHtml: value => String(value).replace(/[&<>]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch]) }
  );
  assert.equal(view.total, 8);
  assert.equal(view.days, 1);
  assert.equal(view.average, 8);
  assert.equal(view.km, 22);
  assert.equal(view.driveHours, 1);
  assert.equal(view.vacations, 1);
  assert.equal(view.sick, 1);
  assert.equal(view.delta, 0);
  assert.equal(view.trend.length, 6);
  assert.equal(view.weekData.reduce((sum, value) => sum + value, 0), 8);
  assert.match(view.html, /Projekt &lt;A&gt;/);
  assert.match(view.html, /22 km/);
  assert.match(view.html, /Munkaév hőtérképe/);
  assert.equal((view.html.match(/insight-trend-col/g) || []).length, 6);
  assert.equal((view.html.match(/insight-week-col/g) || []).length, 7);
});
test("statistics dashboard supports empty months without fabricated activity", () => {
  const { window } = loadModule();
  const view = window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.buildStatisticsDashboardView(
    "2026-12", () => [], [], [],
    { calculate: () => ({ normal: 0, extra: 0, total: 0 }), hours: () => 0, duration: () => 0,
      fmt: String, money: String, escapeHtml: String }
  );
  assert.equal(view.total, 0);
  assert.equal(view.days, 0);
  assert.equal(view.km, 0);
  assert.equal(view.trend.length, 6);
  assert.match(view.html, /Nincs rögzített munkanap/);
});

test("monthly report keeps driving totals outside net pay and escapes user fields",()=>{
 const {window}=loadModule();
 const report=window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.buildMonthlyReportView("2026-12","Teszt <név>",[
  {date:"2026-12-02",category:"Munka",workplace:"Műhely <A>",hours:8},
  {date:"2026-12-01",category:"Szabadság"}
 ],[{date:"2026-12-02",km:15},{date:"2026-11-30",km:90}],{
  calculate:()=>({normal:8,extra:2,total:27000}),hours:e=>e.hours||0,fmt:String,money:v=>v+" Ft",
  escapeHtml:v=>String(v).replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]))
 });
 assert.equal(report.totalHours,8);assert.equal(report.workDays,1);assert.equal(report.overtime,2);
 assert.equal(report.netPay,27000);assert.equal(report.drivingKm,15);assert.equal(report.drivingTrips,1);
 assert.match(report.markup,/Teszt &lt;név&gt;/);assert.match(report.markup,/Műhely &lt;A&gt;/);
 assert.match(report.markup,/15 km/);assert.doesNotMatch(report.markup,/105 km/);
 assert.match(report.css,/@media\(max-width:600px\)/);
});
test("monthly report supports an empty month",()=>{
 const {window}=loadModule();
 const report=window.MYSHIFT_PERSONAL_DASHBOARD_UTILS.buildMonthlyReportView("2026-12","",[],[],{
  calculate:()=>({normal:0,extra:0,total:0}),hours:()=>0,fmt:String,money:String,escapeHtml:String
 });
 assert.equal(report.totalHours,0);assert.equal(report.workDays,0);assert.equal(report.drivingKm,0);
 assert.match(report.markup,/Nincs rögzített adat/);
});
