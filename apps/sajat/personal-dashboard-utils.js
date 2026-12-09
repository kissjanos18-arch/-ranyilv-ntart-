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

window.metricHTML = metricHTML;
window.animateCountUps = animateCountUps;
window.MYSHIFT_PERSONAL_DASHBOARD_UTILS = Object.freeze({ metricHTML, animateCountUps });
