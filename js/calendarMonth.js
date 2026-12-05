// Calendar maths with no page code, so it is easy to test.
// Days are grouped in the person's local time (not UTC), so an evening
// entry stays on the day it was written.

const pad = (n) => String(n).padStart(2, "0");

// "2026-12-05" for a timestamp in milliseconds, in local time
export function localDayKey(ms) {
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// { "2026-12-05": [feeling, ...] } with each day's entries oldest first.
// Entries without a usable createdAtMs (still saving) are skipped.
export function groupByDay(feelings) {
  const days = {};
  for (const feeling of feelings) {
    if (typeof feeling.createdAtMs !== "number") continue;
    const key = localDayKey(feeling.createdAtMs);
    (days[key] ||= []).push(feeling);
  }
  for (const key of Object.keys(days)) {
    days[key].sort((a, b) => a.createdAtMs - b.createdAtMs);
  }
  return days;
}

// The cells of one month, Sunday first. month is 0-11.
// null = a blank cell before the 1st or after the last day.
export function buildMonthCells(year, month) {
  const leading = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = [];

  for (let i = 0; i < leading; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({ day, key: `${year}-${pad(month + 1)}-${pad(day)}` });
  }
  while (cells.length % 7 !== 0) cells.push(null);

  return cells;
}

// Move forward or back by whole months (handles year changes)
export function shiftMonth(year, month, delta) {
  const date = new Date(year, month + delta, 1);
  return { year: date.getFullYear(), month: date.getMonth() };
}

// The different feeling types on one day, in the order they first appear
export function distinctTags(entries) {
  const seen = [];
  for (const entry of entries) {
    const tag = entry.feelingTag || "other";
    if (!seen.includes(tag)) seen.push(tag);
  }
  return seen;
}
