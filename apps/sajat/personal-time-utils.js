function timeMinutes(value) {
  if (!value || !value.includes(":")) return 0;
  const [hours, minutes] = value.split(":").map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

function minutesTime(value) {
  const normalized = ((value % 1440) + 1440) % 1440;
  return String(Math.floor(normalized / 60)).padStart(2, "0") + ":" +
    String(normalized % 60).padStart(2, "0");
}

window.timeMinutes = timeMinutes;
window.minutesTime = minutesTime;
window.MYSHIFT_PERSONAL_TIME_UTILS = Object.freeze({ timeMinutes, minutesTime });
