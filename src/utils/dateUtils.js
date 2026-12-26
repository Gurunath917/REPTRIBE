import { TIMEZONE } from '../constants/designTokens';

/**
 * Returns YYYY-MM-DD formatted strictly in Asia/Kolkata timezone.
 */
export function getKolkataDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  return `${year}-${month}-${day}`;
}

/**
 * Returns current hour (0-23) strictly in Asia/Kolkata timezone.
 */
export function getKolkataHour(date = new Date()) {
  const formatted = new Intl.DateTimeFormat('en-US', {
    timeZone: TIMEZONE,
    hour: 'numeric',
    hour12: false,
  }).format(date);
  const hour = Number.parseInt(formatted, 10);
  return Number.isNaN(hour) ? 18 : hour % 24;
}

export function getGreetingForKolkata(date = new Date()) {
  const hour = getKolkataHour(date);
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * Parses YYYY-MM-DD into a UTC noon Date so arithmetic never drifts across DST.
 */
export function parseDateKey(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
}

export function formatDateKeyUTC(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftDateKey(dateKey, deltaDays) {
  const dt = parseDateKey(dateKey);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatDateKeyUTC(dt);
}

export function diffDaysBetweenKeys(fromKey, toKey) {
  if (!fromKey || !toKey) return 0;
  const from = parseDateKey(fromKey).getTime();
  const to = parseDateKey(toKey).getTime();
  return Math.round((to - from) / (1000 * 60 * 60 * 24));
}

/**
 * Weeks start on Monday (1=Mon ... 7=Sun).
 */
export function getWeekStartKey(dateKey) {
  const dt = parseDateKey(dateKey);
  const dayOfWeek = dt.getUTCDay(); // 0=Sun, 1=Mon...
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  dt.setUTCDate(dt.getUTCDate() + diffToMonday);
  return formatDateKeyUTC(dt);
}

const WEEKDAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function getWeekDays(weekStartKey) {
  return Array.from({ length: 7 }, (_, i) => {
    const key = shiftDateKey(weekStartKey, i);
    const dt = parseDateKey(key);
    const dayNum = dt.getUTCDate();
    const monthName = MONTH_SHORT[dt.getUTCMonth()];
    return {
      key,
      letter: WEEKDAY_LETTERS[i],
      dayNum,
      shortLabel: `${dayNum} ${monthName}`,
    };
  });
}

export function formatTimer(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

// Asia/Kolkata is fixed UTC+05:30 with no daylight saving transitions.
export const KOLKATA_UTC_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Safely converts Firestore Timestamps, plain { seconds, nanoseconds } objects,
 * Date instances, or finite epoch milliseconds into epoch ms (or null).
 */
export function toMillis(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (value && typeof value.toMillis === 'function') {
    const ms = value.toMillis();
    return typeof ms === 'number' && Number.isFinite(ms) ? ms : null;
  }
  if (value && typeof value === 'object' && typeof value.seconds === 'number') {
    const ns = typeof value.nanoseconds === 'number' ? value.nanoseconds : 0;
    return value.seconds * 1000 + Math.floor(ns / 1e6);
  }
  return null;
}

/**
 * Returns the exact UTC epoch ms for 00:00:00.000+05:30 on the given YYYY-MM-DD key.
 */
export function getKolkataMidnightMs(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Date.UTC(y, m - 1, d, 0, 0, 0, 0) - KOLKATA_UTC_OFFSET_MS;
}

/**
 * Returns the exact UTC epoch ms of the next IST midnight strictly after nowMs.
 */
export function getNextKolkataMidnightMs(nowMs = Date.now()) {
  const todayKey = getKolkataDateKey(new Date(nowMs));
  const nextKey = shiftDateKey(todayKey, 1);
  return getKolkataMidnightMs(nextKey);
}

/**
 * Returns the exact UTC epoch ms of the next Monday 00:00:00.000 IST strictly after nowMs.
 */
export function getNextMondayMidnightMs(nowMs = Date.now()) {
  const todayKey = getKolkataDateKey(new Date(nowMs));
  const currentWeekStart = getWeekStartKey(todayKey);
  const nextMondayKey = shiftDateKey(currentWeekStart, 7);
  return getKolkataMidnightMs(nextMondayKey);
}

export function getMsUntilNextKolkataMidnight(nowMs = Date.now()) {
  return Math.max(1, getNextKolkataMidnightMs(nowMs) - nowMs);
}

/**
 * Pure IST calendar snapshot for deterministic testing and rollover scheduling.
 */
export function getKolkataDateInfo(nowMs = Date.now()) {
  const date = new Date(nowMs);
  const todayKey = getKolkataDateKey(date);
  const weekStartKey = getWeekStartKey(todayKey);
  const nextMidnightMs = getKolkataMidnightMs(shiftDateKey(todayKey, 1));
  const nextMondayMidnightMs = getKolkataMidnightMs(shiftDateKey(weekStartKey, 7));
  return {
    nowMs,
    todayKey,
    weekStartKey,
    nextMidnightMs,
    nextMondayMidnightMs,
    msUntilNextMidnight: Math.max(1, nextMidnightMs - nowMs),
  };
}
