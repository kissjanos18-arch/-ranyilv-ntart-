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

window.metricHTML = metricHTML;
window.animateCountUps = animateCountUps;
window.MYSHIFT_PERSONAL_DASHBOARD_UTILS = Object.freeze({ metricHTML, animateCountUps, buildYearHeatmap, achievementPreviewHTML, watchdogHTML, getWatchdogIssues });
