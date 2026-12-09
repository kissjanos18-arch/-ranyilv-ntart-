function fmt(value) {
  return Number(value || 0).toLocaleString("hu-HU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function money(value) {
  return Math.round(value || 0).toLocaleString("hu-HU") + " Ft";
}

function hours(entry) {
  if (!entry || entry.category !== "Munka") return 0;
  if (!entry.start || !entry.end) return 0;

  const [startHour, startMinute] = entry.start.split(":").map(Number);
  const [endHour, endMinute] = entry.end.split(":").map(Number);

  if (!Number.isFinite(startHour) || !Number.isFinite(startMinute) ||
      !Number.isFinite(endHour) || !Number.isFinite(endMinute)) return 0;

  const start = startHour * 60 + startMinute;
  let end = endHour * 60 + endMinute;
  if (end < start) end += 1440;

  return Math.max(0, (end - start - (Number(entry.breakMinutes) || 0)) / 60);
}

function overtime(entry) {
  return Math.max(0, hours(entry) - (Number(entry?.planned) || 0));
}

function monthEntriesFor(entries, month) {
  return entries.filter(entry => entry.date.startsWith(month));
}

window.fmt = fmt;
window.money = money;
window.hours = hours;
window.overtime = overtime;
window.MYSHIFT_PERSONAL_WORK_UTILS = Object.freeze({ fmt, money, hours, overtime, monthEntriesFor });
