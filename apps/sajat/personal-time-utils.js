function timeMinutes(value) {
  if (!value || !value.includes(":")) return 0;
  const [hours, minutes] = value.split(":").map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

function isValidMyshiftDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function isValidMyshiftTime(value) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || ""));
}

function myshiftDurationMinutes(start, end) {
  if (!isValidMyshiftTime(start) || !isValidMyshiftTime(end)) return NaN;
  const [startHour, startMinute] = start.split(":").map(Number);
  const [endHour, endMinute] = end.split(":").map(Number);
  let minutes = endHour * 60 + endMinute - (startHour * 60 + startMinute);
  if (minutes < 0) minutes += 1440;
  return minutes;
}

function minutesTime(value) {
  const normalized = ((value % 1440) + 1440) % 1440;
  return String(Math.floor(normalized / 60)).padStart(2, "0") + ":" +
    String(normalized % 60).padStart(2, "0");
}

function timeText(date) {
  return String(date.getHours()).padStart(2, "0") + ":" +
    String(date.getMinutes()).padStart(2, "0");
}

window.timeText = timeText;
window.timeMinutes = timeMinutes;
window.minutesTime = minutesTime;
window.isValidMyshiftDate = isValidMyshiftDate;
window.isValidMyshiftTime = isValidMyshiftTime;
window.myshiftDurationMinutes = myshiftDurationMinutes;
window.MYSHIFT_PERSONAL_TIME_UTILS = Object.freeze({ timeMinutes, minutesTime, isValidMyshiftDate, isValidMyshiftTime, myshiftDurationMinutes, timeText });
