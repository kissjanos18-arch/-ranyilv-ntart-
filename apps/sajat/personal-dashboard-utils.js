/* MYSHIFT SAJÁT – dashboard presentation helpers.
 * These helpers are deliberately isolated from payroll and time calculations.
 */
"use strict";

function metricHTML(t, v) {
  return `<div class="metric"><small>${t}</small><strong data-countup>${v}</strong></div>`;
}

function animateCountUps(root) {
  if (!root || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  root.querySelectorAll("[data-countup]").forEach(node => {
    if (node.dataset.counted === "true") return;
    const original = node.textContent || "";
    const match = original.match(/[-+]?\d[\d\s\u00a0]*(?:[,.]\d+)?/);
    if (!match) return;
    const raw = match[0].replace(/[\s\u00a0]/g, "").replace(",", ".");
    const target = Number(raw);
    if (!Number.isFinite(target)) return;
    const decimals = (raw.split(".")[1] || "").length;
    const before = original.slice(0, match.index);
    const after = original.slice(match.index + match[0].length);
    node.dataset.counted = "true";
    const start = performance.now();
    const duration = 620;
    const tick = now => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const value = target * eased;
      node.textContent = before + value.toLocaleString("hu-HU", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
      }) + after;
      if (progress < 1) requestAnimationFrame(tick);
    };
    node.textContent = before + (0).toLocaleString("hu-HU", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    }) + after;
    requestAnimationFrame(tick);
  });
}

function buildYearHeatmap(year, entries, escapeHtml) {
  const months = [];
  const rows = Array.isArray(entries) ? entries : [];
  const safe = typeof escapeHtml === "function" ? escapeHtml : value => String(value);
  for (let month = 0; month < 12; month += 1) {
    const first = new Date(year, month, 1);
    const count = new Date(year, month + 1, 0).getDate();
    const offset = (first.getDay() + 6) % 7;
    const cells = Array(offset).fill('<span class="heat-empty"></span>');
    for (let day = 1; day <= count; day += 1) {
      const date = year + "-" + String(month + 1).padStart(2, "0") + "-" + String(day).padStart(2, "0");
      const entry = rows.find(item => item && item.date === date);
      let kind = "";
      if (entry?.category === "Munka") kind = "work";
      else if (entry?.category === "Szabadság") kind = "vacation";
      else if (entry?.category === "Betegszabadság") kind = "sick";
      else if (entry?.category === "Nem dolgoztam") kind = "off";
      const title = kind ? date + " · " + entry.category : date + " · nincs bejegyzés";
      cells.push('<span class="heat-day ' + kind + '" title="' + safe(title) + '">' + day + "</span>");
    }
    months.push('<article class="heat-month"><h4>' +
      first.toLocaleDateString("hu-HU", { month: "long" }) +
      '</h4><div class="heat-weekdays"><span>H</span><span>K</span><span>Sze</span><span>Cs</span><span>P</span><span>Szo</span><span>V</span></div><div class="heat-days">' +
      cells.join("") + "</div></article>");
  }
  return months.join("");
}

function achievementPreviewHTML(enabled, works, drives, hours, fmt) {
  if (!enabled) return '<p class="muted">Kikapcsolva – a rekordok nem jelennek meg.</p>';
  const workEntries = Array.isArray(works) ? works : [];
  const driveEntries = Array.isArray(drives) ? drives : [];
  const total = workEntries.filter(entry => entry && entry.category === "Munka")
    .reduce((sum, entry) => sum + hours(entry), 0);
  const bestDay = workEntries.filter(entry => entry && entry.category === "Munka")
    .reduce((best, entry) => Math.max(best, hours(entry)), 0);
  const km = driveEntries.reduce((sum, entry) => sum + Math.max(0, Number(entry && entry.km) || 0), 0);
  const cards = [
    ["Összes munkaóra", fmt(total) + " óra"],
    ["Leghosszabb munkanap", fmt(bestDay) + " óra"],
    ["Összes vezetett út", fmt(km) + " km"]
  ];
  return '<div class="achievement-cards">' + cards.map(([label, value]) =>
    '<div class="achievement-card"><small>' + label + '</small><strong>' + value + '</strong></div>'
  ).join("") + '</div>';
}

function buildHomeDashboardView(now, monthEntries, allWorks, drives, projects, helpers) {
  const tools = helpers || {};
  const hours = typeof tools.hours === "function" ? tools.hours : () => 0;
  const duration = typeof tools.duration === "function" ? tools.duration : () => 0;
  const format = typeof tools.fmt === "function" ? tools.fmt : value => String(value);
  const escape = typeof tools.escapeHtml === "function" ? tools.escapeHtml : value => String(value);
  const entries = Array.isArray(monthEntries) ? monthEntries : [];
  const allWorkEntries = Array.isArray(allWorks) ? allWorks : [];
  const driveEntries = Array.isArray(drives) ? drives : [];
  const projectEntries = Array.isArray(projects) ? projects : [];
  const month = String(now || "").slice(0, 7);
  const year = String(now || "").slice(0, 4);
  const work = entries.filter(entry => entry && entry.category === "Munka");
  const total = work.reduce((sum, entry) => sum + hours(entry), 0);
  const vacation = entries.filter(entry => entry && entry.category === "Szabadság").length;
  const sick = entries.filter(entry => entry && entry.category === "Betegszabadság").length;
  const vacationUsed = allWorkEntries.filter(entry => entry && String(entry.date || "").startsWith(year) && entry.category === "Szabadság").length;
  const drivesThis = driveEntries.filter(entry => entry && String(entry.date || "").startsWith(month));
  const km = drivesThis.reduce((sum, entry) => sum + Number(entry.km || Math.max(0, Number(entry.endKm) - Number(entry.startKm))), 0);
  const places = {};
  work.forEach(entry => {
    const key = entry.workplace || "Nincs megadva";
    places[key] = (places[key] || 0) + hours(entry);
  });
  const placeRows = Object.entries(places).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const placeTotal = Object.values(places).reduce((sum, value) => sum + value, 0);
  const placeHtml = placeRows.length ? placeRows.map(([name, value], index) => {
    const share = placeTotal > 0 ? Math.round(value / placeTotal * 100) : 0;
    const color = ["#ff526f", "#ffad5c", "#8c8dff", "#55d6b0"][index] || "#55d6b0";
    return '<div class="cmd-place-row" style="display:block!important;width:100%;padding:10px 0;border-bottom:1px solid #ffffff12;box-sizing:border-box"><div class="cmd-place-info" style="display:block;width:100%;min-width:0"><div class="cmd-place-top" style="display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%"><span class="cmd-place-name" style="display:flex;align-items:center;gap:9px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#e5e7ee"><i class="cmd-place-dot" style="display:inline-block;width:8px;height:8px;flex:none;border-radius:50%;background:' + color + ';box-shadow:0 0 10px ' + color + '88"></i>' + escape(name) + '</span><strong style="display:flex;align-items:center;gap:8px;white-space:nowrap;color:#fff;font-size:12px">' + format(value) + ' óra <small style="color:' + color + ';font-size:11px;font-weight:850">' + share + '%</small></strong></div><div class="cmd-place-track" role="img" aria-label="' + escape(name) + ': ' + share + ' százalék" style="display:block;width:calc(100% - 17px);height:7px;margin:9px 0 0 17px;border-radius:20px;background:#ffffff16;overflow:hidden;box-shadow:inset 0 1px 3px #0009"><i style="display:block;width:' + share + '%;height:100%;min-width:' + (share > 0 ? 3 : 0) + 'px;border-radius:20px;background:linear-gradient(90deg,' + color + '99,' + color + ');box-shadow:0 0 10px ' + color + '77"></i></div></div></div>';
  }).join("") : '<p class="cmd-empty">Ebben a hónapban még nincs rögzített munkanap.</p>';
  const recent = work.slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).slice(0, 4);
  const recentHtml = recent.length ? recent.map(entry =>
    '<div class="cmd-recent-row"><span class="cmd-recent-date">' +
    escape(new Date(entry.date + "T12:00:00").toLocaleDateString("hu-HU", { month: "short", day: "numeric" })) +
    '</span><span class="cmd-recent-name">' + escape(entry.workplace || "Munka") +
    '</span><strong>' + format(hours(entry)) + ' óra</strong></div>'
  ).join("") : '<p class="cmd-empty">A legutóbbi bejegyzések itt jelennek majd meg.</p>';
  const trend = [];
  for (let offset = 5; offset >= 0; offset--) {
    const date = new Date(now + "T12:00:00");
    date.setDate(1);
    date.setMonth(date.getMonth() - offset);
    const key = date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
    const monthWork = allWorkEntries.filter(entry => entry && entry.date && entry.date.startsWith(key) && entry.category === "Munka");
    trend.push({ label: date.toLocaleDateString("hu-HU", { month: "short" }), hours: monthWork.reduce((sum, entry) => sum + hours(entry), 0) });
  }
  const maxTrend = Math.max(1, ...trend.map(item => item.hours));
  const trendHtml = trend.map(item =>
    '<div class="cmd-trend-col"><strong>' + (item.hours ? format(item.hours) : "–") +
    '</strong><div class="cmd-trend-track"><i style="height:' +
    (item.hours ? Math.max(5, item.hours / maxTrend * 100) : 3) +
    '%"></i></div><span>' + escape(item.label) + '</span></div>'
  ).join("");
  const driveHours = drivesThis.reduce((sum, entry) => sum + duration(entry.departure, entry.arrival), 0);
  return {
    total, vacation, sick, vacationUsed, km, placeHtml, recentHtml, trendHtml,
    avg: work.length ? total / work.length : 0,
    dayCount: work.length,
    projectCount: projectEntries.length,
    driveHours
  };
}

function buildDailyTimelineView(date, works, drives, helpers) {
  const tools = helpers || {};
  const format = typeof tools.fmt === "function" ? tools.fmt : value => String(value);
  const escape = typeof tools.escapeHtml === "function" ? tools.escapeHtml : value => String(value);
  const rows = Array.isArray(works) ? works : [];
  const tripsSource = Array.isArray(drives) ? drives : [];
  const entry = rows.find(item => item && item.date === date) || null;
  const isAbsence = !!entry && ["Szabadság", "Betegszabadság"].includes(entry.category);
  // Távolléti napon a GPS-utak rejtve maradnak, az eredeti rekordok érintetlenek.
  const trips = isAbsence ? [] : tripsSource.filter(item => item && item.date === date)
    .slice().sort((a, b) => (a.departure || "").localeCompare(b.departure || ""));
  const hours = typeof tools.hours === "function" ? tools.hours : () => 0;
  const duration = typeof tools.duration === "function" ? tools.duration : () => 0;
  const overtime = typeof tools.overtime === "function" ? tools.overtime : () => 0;
  const timeMinutes = typeof tools.timeMinutes === "function" ? tools.timeMinutes : () => 0;
  const minutesTime = typeof tools.minutesTime === "function" ? tools.minutesTime : value => String(value);
  const dateLabel = new Date(date + "T12:00:00").toLocaleDateString("hu-HU", {
    weekday: "long", year: "numeric", month: "long", day: "numeric"
  });
  const workHours = entry ? hours(entry) : 0;
  const driveHours = trips.reduce((sum, trip) => sum + duration(trip.departure, trip.arrival), 0);
  const km = trips.reduce((sum, trip) => sum + Number(trip.km || 0), 0);
  const breakHours = entry ? Math.max(0, Number(entry.breakMinutes) || 0) / 60 : 0;
  const overtimeHours = entry ? overtime(entry) : 0;
  const summaryHtml = [
    ["Ledolgozott idő", format(workHours) + " óra", "◷"],
    ["Szünet", format(breakHours) + " óra", "Ⅱ"],
    ["Vezetés", format(driveHours) + " óra", "↗"],
    ["Túlóra", format(overtimeHours) + " óra", "+"],
    ["Megtett út", format(km) + " km", "⌁"]
  ].map(([label, value, icon]) =>
    '<article class="timeline-stat"><span class="timeline-stat-icon">' + icon +
    '</span><small>' + label + '</small><strong>' + value + '</strong></article>'
  ).join("");
  const events = [];
  if (entry && entry.category === "Munka") {
    const start = entry.start || "08:00", end = entry.end || "16:00";
    events.push({ time: start, title: "Munkakezdés", detail: entry.workplace || "Munkavégzés", kind: "work", order: timeMinutes(start) });
    if (Number(entry.breakMinutes) > 0) {
      const startMin = timeMinutes(start), endMin = timeMinutes(end);
      const midpoint = startMin + ((endMin < startMin ? endMin + 1440 : endMin) - startMin) / 2;
      const breakStart = (Math.round(midpoint - Number(entry.breakMinutes) / 2) + 1440) % 1440;
      events.push({ time: minutesTime(breakStart), title: "Szünet", detail: format(Number(entry.breakMinutes) / 60) + " óra", kind: "break", order: breakStart });
    }
    events.push({ time: end, title: "Munka vége", detail: format(workHours) + " ledolgozott óra", kind: "finish", order: timeMinutes(end) });
  }
  trips.forEach(trip => {
    events.push({ time: trip.departure || "—", title: "Indulás", detail: (trip.note || "Vezetési napló") + (trip.km != null ? " · " + format(trip.km) + " km" : ""), kind: "drive", order: timeMinutes(trip.departure) });
    events.push({ time: trip.arrival || "—", title: "Érkezés", detail: "Vezetés vége", kind: "arrival", order: timeMinutes(trip.arrival) });
  });
  events.sort((a, b) => a.order - b.order);
  let contentHtml = "";
  if (!entry && !trips.length) {
    contentHtml = '<div class="timeline-empty"><span>◷</span><strong>Erre a napra még nincs adat</strong><p>Rögzíts munkaidőt a Naptárban vagy utat a Vezetés menüben, és itt automatikusan megjelenik.</p><button class="primary" type="button" onclick="showPage(\'calendar\')">Megnyitom a naptárat</button></div>';
  } else {
    const categoryText = entry && entry.category !== "Munka"
      ? '<div class="timeline-category-note">' + escape(entry.category) + (entry.leaveHours ? " · " + format(entry.leaveHours) + " óra" : "") + "</div>"
      : "";
    const eventsHtml = events.length
      ? '<div class="timeline-events">' + events.map((event, index) =>
        '<div class="timeline-event"><div class="timeline-event-time">' + escape(event.time) +
        '</div><div class="timeline-event-rail"><i class="timeline-dot dot-' + event.kind + '"></i>' +
        (index < events.length - 1 ? "<span></span>" : "") +
        '</div><div class="timeline-event-card"><strong>' + escape(event.title) +
        '</strong><small>' + escape(event.detail) + "</small></div></div>"
      ).join("") + "</div>"
      : (isAbsence ? '<div class="timeline-absence-state"><span>✓</span><strong>Rögzített távollét</strong><small>Erre a napra nincs megjelenítendő munkavégzési vagy utazási esemény.</small></div>' : "");
    contentHtml = categoryText + eventsHtml;
  }
  return { dateLabel, summaryHtml, contentHtml, eventCount: events.length, tripCount: trips.length, isAbsence };
}

function getWatchdogIssues(works, drives, hours, duration) {
  const issues = [];
  const seen = new Set();
  (Array.isArray(works) ? works : []).forEach(entry => {
    if (!entry || !entry.date) return;
    if (seen.has(entry.date)) issues.push(entry.date + ": több munkabejegyzés ugyanarra a napra.");
    seen.add(entry.date);
    if (entry.category === "Munka") {
      if (!entry.start || !entry.end) {
        issues.push(entry.date + ": hiányzik a kezdés vagy a befejezés.");
      } else if (Number(entry.breakMinutes || 0) > (hours(entry) * 60 + Number(entry.breakMinutes || 0))) {
        issues.push(entry.date + ": a szünet hosszabb a teljes időtartamnál.");
      }
    }
  });
  (Array.isArray(drives) ? drives : []).forEach(entry => {
    if (!entry) return;
    if (Number(entry.km) < 0) issues.push((entry.date || "Vezetési napló") + ": negatív kilométerérték.");
    if (entry.departure && entry.arrival && duration(entry.departure, entry.arrival) < 0) {
      issues.push((entry.date || "Vezetési napló") + ": ellenőrizendő vezetési idő.");
    }
  });
  return [...new Set(issues)];
}

function watchdogHTML(issues) {
  const rows = Array.isArray(issues) ? issues : [];
  if (!rows.length) {
    return '<div class="watchdog-quiet"><span class="watchdog-dot"></span><span>Adatok ellenőrizve</span></div>';
  }
  const escape = value => String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
  return '<details class="watchdog-quiet watchdog-has-issues"><summary><span class="watchdog-dot"></span><span>' +
    rows.length + ' ellenőrizendő adat</span><span class="watchdog-open">Részletek</span></summary><ul>' +
    rows.slice(0, 8).map(item => '<li>' + escape(item) + '</li>').join("") + '</ul></details>';
}


function buildYearlyDashboardView(year, entries, helpers) {
  const tools = helpers || {};
  const calculate = typeof tools.calculate === "function" ? tools.calculate : () => ({ normal: 0, extra: 0, total: 0 });
  const format = typeof tools.fmt === "function" ? tools.fmt : value => String(value);
  const money = typeof tools.money === "function" ? tools.money : value => String(value);
  const allowance = Math.max(0, Number(tools.vacationAllowance ?? 25) || 0);
  const rows = (Array.isArray(entries) ? entries : []).filter(entry => entry && String(entry.date || "").startsWith(String(year)));
  const summary = calculate(rows);
  const vacation = rows.filter(entry => entry.category === "Szabadság").length;
  const sick = rows.filter(entry => entry.category === "Betegszabadság").length;
  const totalHours = Number(summary.normal || 0) + Number(summary.extra || 0);
  const workDays = rows.filter(entry => !["Szabadság", "Betegszabadság", "Nem dolgoztam"].includes(entry.category)).length;
  const monthlyData = Array.from({ length: 12 }, (_, index) => {
    const name = ["Jan", "Feb", "Már", "Ápr", "Máj", "Jún", "Júl", "Aug", "Szep", "Okt", "Nov", "Dec"][index];
    const monthNumber = String(index + 1).padStart(2, "0");
    const monthRows = rows.filter(entry => String(entry.date || "").startsWith(String(year) + "-" + monthNumber));
    const result = calculate(monthRows);
    return { name, hours: Number(result.normal || 0) + Number(result.extra || 0), pay: Number(result.total || 0) };
  });
  const quarters = [0, 1, 2, 3].map(index => {
    const quarterRows = monthlyData.slice(index * 3, index * 3 + 3);
    return { name: ["I. negyedév", "II. negyedév", "III. negyedév", "IV. negyedév"][index],
      hours: quarterRows.reduce((sum, month) => sum + month.hours, 0),
      pay: quarterRows.reduce((sum, month) => sum + month.pay, 0) };
  });
  const bestMonth = monthlyData.reduce((best, month) => month.hours > best.hours ? month : best, monthlyData[0]);
  const maxHours = Math.max(1, ...monthlyData.map(month => month.hours));
  const maxPay = Math.max(1, ...monthlyData.map(month => month.pay));
  const compactPay = value => value >= 1000000
    ? (value / 1000000).toLocaleString("hu-HU", { maximumFractionDigits: 1 }) + " M"
    : value >= 1000 ? (value / 1000).toLocaleString("hu-HU", { maximumFractionDigits: 0 }) + " e"
    : Math.round(value).toLocaleString("hu-HU");
  const bars = (key, max, extraClass = "") => monthlyData.map(month => {
    const value = month[key], height = value > 0 ? Math.max(4, value / max * 100) : 2;
    const label = value > 0 ? (key === "hours" ? format(value) + " ó" : compactPay(value) + " Ft") : "—";
    const fullValue = value > 0 ? (key === "hours" ? format(value) + " óra" : money(value)) : "Nincs adat";
    return '<div class="yearly-month" title="' + month.name + ': ' + fullValue + '"><div class="yearly-month-track"><div class="yearly-month-bar ' + extraClass + '" style="height:' + height + '%">' +
      (value > 0 ? '<span class="yearly-bar-value">' + label + '</span>' : "") +
      '</div></div><span class="yearly-month-label">' + month.name + '</span></div>';
  }).join("");
  const quarterHtml = quarters.map(quarter => '<article class="yearly-quarter"><span>' + quarter.name +
    '</span><strong>' + format(quarter.hours) + ' óra</strong><small>' + money(quarter.pay) + ' nettó</small></article>').join("");
  const insights = rows.length
    ? '<div class="yearly-insight"><div class="yearly-insight-icon">✦</div><div><strong>' +
      (bestMonth.hours > 0 ? bestMonth.name + " volt a legerősebb hónapod" : "Még nincs rögzített munkaidő ebben az évben") +
      '</strong><span>' + (bestMonth.hours > 0 ? format(bestMonth.hours) + " ledolgozott órával. Az éves átlag havi " +
      format(totalHours / 12) + " óra." : "Rögzíts munkanapokat, és itt megjelenik az éves teljesítményed.") +
      '</span></div></div>'
    : '<div class="yearly-empty">Ehhez az évhez még nincs rögzített adat. Amint felviszel munkanapokat, itt életre kel az éves áttekintés.</div>';
  const html = '<div class="yearly-hero"><div class="yearly-kicker">MYSHIFT · YEAR IN REVIEW</div><div class="yearly-hero-main"><strong>' +
    money(summary.total || 0) + '</strong><span>' + year + ' éves nettó munkabér</span></div></div><div class="yearly-kpis">' +
    '<article class="yearly-kpi"><span>LEDOLGOZOTT IDŐ</span><strong>' + format(totalHours) + ' óra</strong><small>Normál + túlóra</small></article>' +
    '<article class="yearly-kpi"><span>TÚLÓRA</span><strong>' + format(summary.extra || 0) + ' óra</strong><small>Éves többletmunka</small></article>' +
    '<article class="yearly-kpi"><span>SZABADSÁG</span><strong>' + vacation + ' nap</strong><small>' + Math.max(0, allowance - vacation) + ' nap maradt a keretből</small></article>' +
    '<article class="yearly-kpi"><span>BETEGSZABADSÁG</span><strong>' + sick + ' nap</strong><small>' + workDays + ' rögzített munkanap</small></article></div>' +
    '<section class="yearly-section"><div class="yearly-section-head"><h3>Az év négy fejezete</h3><p>Negyedéves összesítés</p></div><div class="yearly-quarter-grid">' + quarterHtml + '</div></section>' +
    '<section class="yearly-section"><div class="yearly-section-head"><h3>Munkaórák hónapról hónapra</h3><p>Ledolgozott órák</p></div><div class="yearly-month-chart">' + bars("hours", maxHours) + '</div></section>' +
    '<section class="yearly-section"><div class="yearly-section-head"><h3>Nettó bér alakulása</h3><p>Havi munkabér</p></div><div class="yearly-month-chart">' + bars("pay", maxPay, "yearly-pay-bar") + '</div></section>' + insights;
  return { year: Number(year), total: Number(summary.total || 0), totalHours, vacation, sick, workDays, monthlyData, quarters, bestMonth, html };
}


function buildStatisticsDashboardView(month, getMonthEntries, allWorks, drives, helpers) {
  const tools = helpers || {};
  const calculate = typeof tools.calculate === "function" ? tools.calculate : () => ({ normal: 0, extra: 0, total: 0 });
  const hours = typeof tools.hours === "function" ? tools.hours : () => 0;
  const duration = typeof tools.duration === "function" ? tools.duration : () => 0;
  const format = typeof tools.fmt === "function" ? tools.fmt : value => String(value);
  const money = typeof tools.money === "function" ? tools.money : value => String(value);
  const escape = typeof tools.escapeHtml === "function" ? tools.escapeHtml : value => String(value);
  const monthEntries = typeof getMonthEntries === "function" ? getMonthEntries : () => [];
  const entries = monthEntries(month) || [];
  const summary = calculate(entries);
  const work = entries.filter(entry => entry && entry.category === "Munka");
  const total = work.reduce((sum, entry) => sum + hours(entry), 0);
  const days = work.length, average = days ? total / days : 0;
  const byPlace = {};
  work.forEach(entry => {
    const name = entry.workplace || "Nincs megadva";
    byPlace[name] = (byPlace[name] || 0) + hours(entry);
  });
  const placeRows = Object.entries(byPlace).sort((a, b) => b[1] - a[1]);
  const placeHtml = placeRows.slice(0, 5).map(([name, value], index) =>
    '<div class="insight-rank-row"><span class="insight-rank">' + String(index + 1).padStart(2, "0") +
    '</span><span class="insight-rank-name">' + escape(name) + '</span><strong>' + format(value) +
    ' óra</strong><div class="insight-rank-track"><i style="width:' +
    (total ? Math.max(2, value / total * 100) : 0) + '%"></i></div></div>'
  ).join("") || '<p class="insight-empty">Nincs rögzített munkanap.</p>';
  const driveRows = (Array.isArray(drives) ? drives : []).filter(entry => entry && String(entry.date || "").startsWith(month));
  const km = driveRows.reduce((sum, entry) => sum + Number(entry.km || 0), 0);
  const driveHours = driveRows.reduce((sum, entry) => sum + duration(entry.departure, entry.arrival), 0);
  const previousDate = new Date(month + "-01T12:00:00");
  previousDate.setMonth(previousDate.getMonth() - 1);
  const previousKey = previousDate.getFullYear() + "-" + String(previousDate.getMonth() + 1).padStart(2, "0");
  const previousWork = monthEntries(previousKey).filter(entry => entry && entry.category === "Munka");
  const previousTotal = previousWork.reduce((sum, entry) => sum + hours(entry), 0);
  const delta = total - previousTotal;
  const deltaLabel = delta > 0 ? "+" + format(delta) : format(delta);
  const monthDate = new Date(month + "-01T12:00:00");
  const trend = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const date = new Date(monthDate);
    date.setMonth(date.getMonth() - offset);
    const key = date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
    const rows = monthEntries(key).filter(entry => entry && entry.category === "Munka");
    trend.push({ label: date.toLocaleDateString("hu-HU", { month: "short" }), hours: rows.reduce((sum, entry) => sum + hours(entry), 0) });
  }
  const maxTrend = Math.max(1, ...trend.map(item => item.hours));
  const trendHtml = trend.map(item =>
    '<div class="insight-trend-col"><strong>' + (item.hours ? format(item.hours) : "–") +
    '</strong><div class="insight-trend-track"><i style="height:' +
    (item.hours ? Math.max(4, item.hours / maxTrend * 100) : 2) + '%"></i></div><span>' +
    escape(item.label) + '</span></div>'
  ).join("");
  const weekdays = ["H", "K", "Sze", "Cs", "P", "Szo", "V"], weekData = Array(7).fill(0);
  work.forEach(entry => {
    const date = new Date(entry.date + "T12:00:00");
    weekData[(date.getDay() + 6) % 7] += hours(entry);
  });
  const maxWeek = Math.max(1, ...weekData);
  const weekHtml = weekData.map((value, index) =>
    '<div class="insight-week-col"><div class="insight-week-track"><i style="height:' +
    (value ? Math.max(4, value / maxWeek * 100) : 2) + '%"></i></div><strong>' +
    (value ? format(value) : "–") + '</strong><span>' + weekdays[index] + '</span></div>'
  ).join("");
  const vacations = entries.filter(entry => entry && entry.category === "Szabadság").length;
  const sick = entries.filter(entry => entry && entry.category === "Betegszabadság").length;
  const statCards = [
    ["Ledolgozott idő", format(total) + " óra"], ["Túlóra", format(summary.extra || 0) + " óra"],
    ["Munkanapok", days + " nap"], ["Napi átlag", format(average) + " óra"],
    ["Nettó bér", money(summary.total || 0)], ["Vezetett út", format(km) + " km"]
  ];
  const heatmap = buildYearHeatmap(Number(String(month).slice(0, 4)), allWorks, escape);
  const html = '<div class="insight-kpis">' + statCards.map((card, index) =>
    '<article class="insight-kpi"><span>' + card[0] + '</span><strong>' + card[1] +
    '</strong><i class="insight-kpi-line line-' + index + '"></i></article>'
  ).join("") + '</div><div class="insight-grid">' +
  '<article class="insight-panel insight-wide"><div class="insight-heading"><div><span class="insight-eyebrow">TELJESÍTMÉNY / 6 HÓNAP</span><h3>Munkaórák trendje</h3></div><span class="insight-symbol">↗</span></div><div class="insight-trend-chart">' +
  trendHtml + '</div><div class="insight-compare"><span>Előző hónaphoz képest</span><strong class="' +
  (delta >= 0 ? "insight-up" : "insight-down") + '">' + deltaLabel + ' óra</strong></div></article>' +
  '<article class="insight-panel"><div class="insight-heading"><div><span class="insight-eyebrow">MUNKARITMUS</span><h3>Heti eloszlás</h3></div><span class="insight-symbol">◷</span></div><div class="insight-week-chart">' +
  weekHtml + '</div><p class="insight-footnote">Ledolgozott órák a hét napjai szerint.</p></article>' +
  '<article class="insight-panel"><div class="insight-heading"><div><span class="insight-eyebrow">MUNKAVÉGZÉS</span><h3>Helyszínek rangsora</h3></div><span class="insight-symbol">⌖</span></div><div class="insight-rank-list">' +
  placeHtml + '</div></article>' +
  '<article class="insight-panel"><div class="insight-heading"><div><span class="insight-eyebrow">HAVI EGYENSÚLY</span><h3>Munka és távollét</h3></div><span class="insight-symbol">◈</span></div>' +
  '<div class="insight-balance-row"><span>Munka</span><strong>' + days + ' nap</strong></div><div class="insight-balance-bar"><i style="width:' +
  Math.min(100, days / Math.max(1, days + vacations + sick) * 100) + '%"></i></div><div class="insight-balance-row"><span>Szabadság</span><strong>' +
  vacations + ' nap</strong></div><div class="insight-balance-bar vacation"><i style="width:' +
  Math.min(100, vacations / Math.max(1, days + vacations + sick) * 100) + '%"></i></div><div class="insight-balance-row"><span>Betegszabadság</span><strong>' +
  sick + ' nap</strong></div><div class="insight-balance-bar sick"><i style="width:' +
  Math.min(100, sick / Math.max(1, days + vacations + sick) * 100) + '%"></i></div><div class="insight-side-note">Vezetési idő: <strong>' +
  format(driveHours) + ' óra</strong> · Rögzített utak: <strong>' + driveRows.length + '</strong></div></article></div>' +
  '<section class="heatmap-section"><div class="heatmap-heading"><div><span class="insight-eyebrow">ÉVES ÁTTEKINTÉS</span><h3>Munkaév hőtérképe</h3><p class="insight-footnote">A színek a ténylegesen rögzített napokat mutatják.</p></div><strong>' +
  String(month).slice(0, 4) + '</strong></div><div class="heatmap-legend"><span><i class="heat-dot work"></i> Munka</span><span><i class="heat-dot vacation"></i> Szabadság</span><span><i class="heat-dot sick"></i> Betegszabadság</span><span><i class="heat-dot off"></i> Pihenő</span></div><div class="year-heatmap">' +
  heatmap + '</div></section><p class="insight-disclaimer">Az elemzések a kiválasztott hónapban rögzített adatokból készülnek. Az üres napok nem számítanak ledolgozott időnek.</p>';
  return { month, total, days, average, km, driveHours, vacations, sick, delta, trend, weekData, html };
}


function buildMonthlyReportView(month, employeeName, entries, drives, helpers) {
 const h=helpers||{}, calculate=typeof h.calculate==="function"?h.calculate:()=>({normal:0,extra:0,total:0});
 const hours=typeof h.hours==="function"?h.hours:()=>0, fmt=typeof h.fmt==="function"?h.fmt:String;
 const money=typeof h.money==="function"?h.money:String, esc=typeof h.escapeHtml==="function"?h.escapeHtml:v=>String(v??"");
 const rows=Array.isArray(entries)?entries.filter(Boolean):[], work=rows.filter(e=>e.category==="Munka"), summary=calculate(rows);
 const trips=(Array.isArray(drives)?drives:[]).filter(e=>e&&String(e.date||"").startsWith(String(month)));
 const km=trips.reduce((sum,e)=>sum+Math.max(0,Number(e.km)||0),0);
 const totalHours=work.reduce((sum,e)=>sum+hours(e),0);
 const tableRows=rows.slice().sort((a,b)=>String(a.date||"").localeCompare(String(b.date||""))).map(e=>
  '<tr><td>'+esc(e.date||"")+'</td><td>'+esc(e.category||"")+'</td><td>'+esc(e.workplace||"—")+'</td><td>'+(e.category==="Munka"?fmt(hours(e))+" óra":"—")+'</td></tr>'
 ).join("");
 const css=[
  "#myshiftReportContent{box-sizing:border-box;width:100%;max-width:1100px;margin:0 auto;padding:24px;font:14px/1.4 Arial,sans-serif;color:#20242b;background:#fff}",
  "#myshiftReportContent h1{color:#b51e39;margin:0 0 4px;font-size:26px}",
  "#myshiftReportContent h2{margin:22px 0 8px;font-size:16px;border-bottom:1px solid #ddd;padding-bottom:5px}",
  "#myshiftReportContent .muted{color:#687080;margin:0 0 18px;font-size:11px}",
  "#myshiftReportContent .cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:18px 0}",
  "#myshiftReportContent .card{border:1px solid #d9dce2;border-radius:8px;padding:12px;background:#fff;min-width:0}",
  "#myshiftReportContent .card b{display:block;font-size:19px;margin-top:7px;overflow-wrap:anywhere}",
  "#myshiftReportContent table{width:100%;border-collapse:collapse;margin:8px 0 12px}",
  "#myshiftReportContent th,#myshiftReportContent td{text-align:left;padding:7px 8px;border:1px solid #ddd;font-size:11px}",
  "#myshiftReportContent th{background:#f1f2f4}",
  "@media(max-width:600px){#myshiftReportContent{padding:14px}#myshiftReportContent .cards{grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}#myshiftReportContent .card{padding:9px}#myshiftReportContent .card b{font-size:16px}#myshiftReportContent th,#myshiftReportContent td{padding:6px 4px;font-size:10px}}"
 ].join("\n");
 const markup='<h1>MYSHIFT · Havi jelentés</h1><p class="muted">'+esc(month)+' · '+esc(employeeName||"")+'</p><div class="cards">'+
  '<div class="card">Ledolgozott idő<b>'+fmt(totalHours)+' óra</b></div><div class="card">Túlóra<b>'+fmt(summary.extra||0)+' óra</b></div>'+
  '<div class="card">Becsült nettó bér<b>'+money(summary.total||0)+'</b></div><div class="card">Munkanapok<b>'+work.length+'</b></div>'+
  '<div class="card">Vezetett utak<b>'+trips.length+'</b></div><div class="card">Vezetett kilométer<b>'+fmt(km)+' km</b></div></div>'+
  '<h2>Napi bejegyzések</h2><table><thead><tr><th>Dátum</th><th>Típus</th><th>Helyszín</th><th>Munkaidő</th></tr></thead><tbody>'+
  (tableRows||'<tr><td colspan="4">Nincs rögzített adat.</td></tr>')+
  '</tbody></table><p class="muted">A jelentés a MYSHIFT-ben rögzített adatokból készült. A nettó bér becslés a beállított díjazás alapján.</p>';
 return {month,totalHours,workDays:work.length,overtime:Number(summary.extra||0),netPay:Number(summary.total||0),drivingKm:km,drivingTrips:trips.length,markup,css};
}

window.metricHTML = metricHTML;
window.animateCountUps = animateCountUps;
window.MYSHIFT_PERSONAL_DASHBOARD_UTILS = Object.freeze({ metricHTML, animateCountUps, buildYearHeatmap, achievementPreviewHTML, watchdogHTML, getWatchdogIssues, buildDailyTimelineView, buildHomeDashboardView, buildYearlyDashboardView, buildStatisticsDashboardView, buildMonthlyReportView });
