/**
 * Pure business logic and schema validation for REPTRIBE Phase 2C Live Fitness.
 * Zero Firebase SDK dependencies so every rule is unit-testable in Node.
 *
 * All constants and validation patterns mirror firebase-blueprint.json and firestore.rules verbatim.
 */

import {
  BADGE_DEFINITIONS,
} from '../constants/designTokens.js';
import {
  diffDaysBetweenKeys,
  getKolkataDateKey,
  getWeekDays,
  getWeekStartKey,
  shiftDateKey,
  toMillis,
} from './dateUtils.js';
import {
  ALLOWED_AVATAR_IDS,
  ALLOWED_DURATIONS,
  ALLOWED_ENVIRONMENTS,
  ALLOWED_EXPERIENCE_LEVELS,
  UID_PATTERN,
} from './profileValidation.js';
import {
  MAX_SQUAD_MEMBERS,
  MAX_WEEKLY_TARGET,
  MIN_WEEKLY_TARGET,
  SQUAD_ID_PATTERN,
} from './liveSquadValidation.js';

export const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const PULSE_TTL_MS = 24 * 60 * 60 * 1000;
export const COMEBACK_MISSED_DAYS_THRESHOLD = 2;

export const ALLOWED_BADGE_IDS = BADGE_DEFINITIONS.map((b) => b.id);

export const ALLOWED_ACTIVITY_TYPES = [
  'join',
  'mission',
  'comeback',
  'pulse',
  'trophy',
];

export const PRESET_PULSE_MESSAGES = [
  {
    id: 'small-win',
    text: 'Cheering for your next small win!',
  },
  {
    id: 'two-minutes',
    text: 'Even two quiet minutes counts today.',
  },
  {
    id: 'battery-glow',
    text: 'Keeping our battery glowing together.',
  },
  {
    id: 'steady-pace',
    text: 'Proud of you for showing up at your pace.',
  },
];

export const ALLOWED_PULSE_MESSAGE_IDS = PRESET_PULSE_MESSAGES.map((m) => m.id);
export const ALLOWED_PULSE_MESSAGE_TEXTS = new Set(PRESET_PULSE_MESSAGES.map((m) => m.text));

export function getPulseMessageById(messageId) {
  return PRESET_PULSE_MESSAGES.find((m) => m.id === messageId) || PRESET_PULSE_MESSAGES[0];
}

export function isValidDateKey(value) {
  if (typeof value !== 'string' || !DATE_KEY_PATTERN.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

/**
 * Number of remaining calendar days in the Mon–Sun IST week, inclusive of dateKey.
 * Mon -> 7, Tue -> 6, ..., Sun -> 1.
 */
export function getRemainingDaysInWeek(dateKey) {
  if (!isValidDateKey(dateKey)) return 7;
  const weekStart = getWeekStartKey(dateKey);
  const dayOffset = diffDaysBetweenKeys(weekStart, dateKey); // 0..6
  return Math.max(1, Math.min(7, 7 - dayOffset));
}

/**
 * Computes sensible, achievable weekly target bounds taking squad size and remaining days into account.
 * Honors Phase 2B hard limits [2, 30] on squads.weeklyTarget.
 */
export function getWeeklyTargetBoundsForWeek(memberCount = 1, remainingDays = 7, isCurrentWeek = true) {
  const safeMembers = Math.max(1, Math.min(MAX_SQUAD_MEMBERS, Number(memberCount) || 1));
  const safeDays = isCurrentWeek
    ? Math.max(1, Math.min(7, Number(remainingDays) || 7))
    : 7;
  const theoreticalMax = Math.min(MAX_WEEKLY_TARGET, safeMembers * safeDays);
  const min = Math.min(theoreticalMax, Math.max(MIN_WEEKLY_TARGET, safeMembers));
  const ideal = isCurrentWeek
    ? Math.round(safeMembers * Math.min(3, Math.max(1, safeDays * 0.6)))
    : safeMembers * 3;
  const suggested = Math.max(min, Math.min(theoreticalMax, ideal));
  return {
    min: Math.max(MIN_WEEKLY_TARGET, Math.min(min, MAX_WEEKLY_TARGET)),
    max: MAX_WEEKLY_TARGET,
    achievableMax: Math.max(MIN_WEEKLY_TARGET, theoreticalMax),
    suggested,
  };
}

/**
 * Mid-week target edit policy prevents trophy gaming:
 * - If current week has 0 contributions, apply immediately to this week and future weeks.
 * - If current week already has >= 1 contribution, queue the new goal for next Monday.
 */
export function resolveTargetUpdatePolicy({
  currentCompleted = 0,
  requestedTarget,
  memberCount = 1,
}) {
  const targetNum = Number(requestedTarget);
  if (!Number.isInteger(targetNum) || targetNum < MIN_WEEKLY_TARGET || targetNum > MAX_WEEKLY_TARGET) {
    return {
      allowed: false,
      mode: 'invalid',
      error: `Weekly goal must be a whole number between ${MIN_WEEKLY_TARGET} and ${MAX_WEEKLY_TARGET} missions.`,
    };
  }
  const safeMembers = Math.max(1, Math.min(MAX_SQUAD_MEMBERS, Number(memberCount) || 1));
  const maxWeeklyPossible = safeMembers * 7;
  const warning =
    targetNum > maxWeeklyPossible
      ? `Heads up: ${safeMembers} member${safeMembers === 1 ? '' : 's'} can earn at most ${maxWeeklyPossible} credits per week.`
      : null;

  if ((Number(currentCompleted) || 0) <= 0) {
    return {
      allowed: true,
      mode: 'immediate',
      weekTarget: targetNum,
      pendingNextWeekTarget: null,
      warning,
      message: 'Weekly goal updated for this week.',
    };
  }

  return {
    allowed: true,
    mode: 'next-week',
    weekTarget: null,
    pendingNextWeekTarget: targetNum,
    warning,
    message: 'Progress is already underway this week, so your new goal applies starting Monday.',
  };
}

/**
 * Computes effective weekly target for a week doc, falling back safely to squad.weeklyTarget.
 */
export function getEffectiveWeekTarget(weekDoc, squad) {
  const raw = weekDoc?.target ?? squad?.weeklyTarget ?? 6;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 1) return 6;
  return Math.round(num);
}

/**
 * Resolves the active current-week goal vs. any owner-scheduled next-week goal.
 * Ensures UI never shows a queued Monday target as this week's active goal,
 * and never re-displays a scheduled target once a new week activates it.
 */
export function resolveWeeklyTargetState({ squad, weekDoc, currentWeekStartKey }) {
  const hasCurrentWeekDoc = Boolean(
    weekDoc && (!currentWeekStartKey || weekDoc.weekStartKey === currentWeekStartKey)
  );
  const completedContributions = hasCurrentWeekDoc ? Math.max(0, Number(weekDoc.completedContributions) || 0) : 0;
  const hasContributions = completedContributions > 0;
  const currentTarget = getEffectiveWeekTarget(hasCurrentWeekDoc ? weekDoc : null, squad);
  const rawPending = hasCurrentWeekDoc && weekDoc.pendingNextWeekTarget != null
    ? Number(weekDoc.pendingNextWeekTarget)
    : null;
  const squadDefaultTarget = Number.isInteger(Number(squad?.weeklyTarget)) && Number(squad?.weeklyTarget) >= MIN_WEEKLY_TARGET
    ? Number(squad.weeklyTarget)
    : currentTarget;

  let scheduledNextWeekTarget = null;
  if (hasContributions) {
    if (Number.isInteger(rawPending) && rawPending >= MIN_WEEKLY_TARGET && rawPending <= MAX_WEEKLY_TARGET) {
      scheduledNextWeekTarget = rawPending !== currentTarget ? rawPending : null;
    } else if (squadDefaultTarget !== currentTarget) {
      scheduledNextWeekTarget = squadDefaultTarget;
    }
  }

  return {
    currentTarget,
    squadDefaultTarget,
    completedContributions,
    hasContributions,
    isLockedForCurrentWeek: hasContributions,
    scheduledNextWeekTarget,
    hasScheduledChange: scheduledNextWeekTarget !== null,
    activeEditorTarget: scheduledNextWeekTarget ?? squadDefaultTarget,
  };
}

/**
 * Pure IST streak calculation:
 * - 'completed' increments current streak by 1.
 * - 'rest' preserves continuity without incrementing current streak.
 * - Any missed active day breaks the current streak.
 * - Today being empty does NOT break yesterday's active streak yet.
 */
export function computeStreakFromHistory(historyMap = {}, todayKey = getKolkataDateKey()) {
  const entries = historyMap && typeof historyMap === 'object' ? historyMap : {};

  // Current streak (walking backwards from today or yesterday)
  let currentStreak = 0;
  let cursor =
    entries[todayKey] === 'completed' || entries[todayKey] === 'rest'
      ? todayKey
      : shiftDateKey(todayKey, -1);

  for (let i = 0; i < 400; i += 1) {
    const status = entries[cursor];
    if (status === 'completed') {
      currentStreak += 1;
      cursor = shiftDateKey(cursor, -1);
    } else if (status === 'rest') {
      cursor = shiftDateKey(cursor, -1);
    } else {
      break;
    }
  }

  // Longest streak across all recorded dates (oldest -> newest)
  const sortedKeys = Object.keys(entries)
    .filter((k) => isValidDateKey(k) && (entries[k] === 'completed' || entries[k] === 'rest'))
    .sort();

  let longestStreak = 0;
  let running = 0;
  let prevKey = null;

  for (const key of sortedKeys) {
    if (prevKey) {
      const gap = diffDaysBetweenKeys(prevKey, key);
      if (gap > 1) {
        running = 0;
      }
    }
    if (entries[key] === 'completed') {
      running += 1;
      if (running > longestStreak) longestStreak = running;
    }
    prevKey = key;
  }

  return {
    currentStreak,
    longestStreak: Math.max(longestStreak, currentStreak),
  };
}

/**
 * Authoritative long-term streak calculation combining the bounded dailyActivity
 * window (default 35 days) with server-validated stored fitnessStats.summary counters.
 *
 * - Supports streaks well beyond 35 days (40, 100, 365+) with zero unbounded listeners.
 * - Rest days preserve continuity without incrementing currentStreak.
 * - Missed active days immediately break continuity (currentStreak -> 0 on display, 1 on next completion).
 * - Never trusts unverified client counters when a gap is detected inside the loaded window.
 *
 * @param {{
 *   historyMap?: Record<string, string>,
 *   storedStats?: {
 *     currentStreak?: number,
 *     longestStreak?: number,
 *     lastCompletedDateKey?: string | null,
 *     unlockedBadgeIds?: string[],
 *   } | null,
 *   todayKey?: string,
 *   windowDays?: number,
 *   isNewTodayCompletion?: boolean,
 * }} [params]
 */
export function computeStreakWithStoredStats({
  historyMap = {},
  storedStats = null,
  todayKey = getKolkataDateKey(),
  windowDays = 35,
  isNewTodayCompletion = false,
} = {}) {
  const entries = historyMap && typeof historyMap === 'object' ? historyMap : {};
  const safeWindowDays = Math.max(7, Number(windowDays) || 35);
  const windowStartKey = shiftDateKey(todayKey, -(safeWindowDays - 1));

  const storedCurrent = Math.max(0, Number(storedStats?.currentStreak) || 0);
  const storedLongest = Math.max(0, Number(storedStats?.longestStreak) || 0);
  const lastCompletedKey = isValidDateKey(storedStats?.lastCompletedDateKey)
    ? storedStats.lastCompletedDateKey
    : null;

  const historyInfo = computeStreakFromHistory(entries, todayKey);

  // Walk backwards from today (if completed/rest) or yesterday to verify unbroken continuity
  // and check whether the streak reaches the oldest boundary of the bounded window.
  let cursor =
    entries[todayKey] === 'completed' || entries[todayKey] === 'rest'
      ? todayKey
      : shiftDateKey(todayKey, -1);

  let windowStreak = 0;
  let reachedWindowBoundary = false;

  for (let i = 0; i < 400; i += 1) {
    const status = entries[cursor];
    if (status === 'completed') {
      windowStreak += 1;
      cursor = shiftDateKey(cursor, -1);
      if (cursor < windowStartKey) {
        reachedWindowBoundary = true;
        break;
      }
    } else if (status === 'rest') {
      cursor = shiftDateKey(cursor, -1);
      if (cursor < windowStartKey) {
        reachedWindowBoundary = true;
        break;
      }
    } else {
      break;
    }
  }

  let currentStreak = historyInfo.currentStreak;
  let isAuthoritativeFromStored = false;

  // If the contiguous completed/rest chain bridges past the oldest loaded date,
  // storedStats.currentStreak holds the verified length beyond the 35-day window.
  if (reachedWindowBoundary && storedCurrent > 0) {
    const hasCompletedAnchor =
      Boolean(lastCompletedKey) &&
      (lastCompletedKey < windowStartKey ||
        entries[lastCompletedKey] === 'completed' ||
        (isNewTodayCompletion && lastCompletedKey < todayKey));

    if (hasCompletedAnchor) {
      if (isNewTodayCompletion && lastCompletedKey !== todayKey) {
        const expectedFromStored = storedCurrent + 1;
        if (expectedFromStored >= historyInfo.currentStreak) {
          currentStreak = expectedFromStored;
          isAuthoritativeFromStored = true;
        }
      } else if (storedCurrent > historyInfo.currentStreak) {
        currentStreak = storedCurrent;
        isAuthoritativeFromStored = true;
      }
    }
  }

  return {
    currentStreak,
    longestStreak: Math.max(storedLongest, historyInfo.longestStreak, currentStreak),
    windowStreak: historyInfo.currentStreak,
    reachedWindowBoundary,
    isAuthoritativeFromStored,
  };
}

/**
 * Counts missed active days strictly between lastCompletedDateKey and todayKey.
 * Rest-protected days do NOT count as missed days.
 */
export function countMissedActiveDays(historyMap = {}, lastCompletedDateKey, todayKey) {
  if (!lastCompletedDateKey || !isValidDateKey(lastCompletedDateKey) || !isValidDateKey(todayKey)) {
    return 0;
  }
  const totalGap = diffDaysBetweenKeys(lastCompletedDateKey, todayKey);
  if (totalGap <= 1) return 0;

  let missed = 0;
  for (let i = 1; i < totalGap; i += 1) {
    const dayKey = shiftDateKey(lastCompletedDateKey, i);
    const status = historyMap?.[dayKey];
    if (status !== 'completed' && status !== 'rest') {
      missed += 1;
    }
  }
  return missed;
}

/**
 * Live Comeback Spark eligibility:
 * Strictly derived from genuine missed active days (>= 2) after at least 1 prior completed mission.
 * Demo toggles are NEVER consulted here.
 */
export function isComebackEligibleFromHistory(historyMap = {}, lastCompletedDateKey, todayKey) {
  if (!todayKey || !isValidDateKey(todayKey)) return false;
  if (historyMap?.[todayKey] === 'completed') return false;
  if (!lastCompletedDateKey || !isValidDateKey(lastCompletedDateKey)) return false;
  return countMissedActiveDays(historyMap, lastCompletedDateKey, todayKey) >= COMEBACK_MISSED_DAYS_THRESHOLD;
}

export function isPulseExpired(createdAtMs, nowMs = Date.now()) {
  if (typeof createdAtMs !== 'number' || !Number.isFinite(createdAtMs)) return false;
  return nowMs - createdAtMs >= PULSE_TTL_MS;
}

/**
 * Returns the authoritative expiration timestamp (epoch ms) for a Pulse document.
 * Prefers the stored `expiresAt` field (matching firestore.rules `request.time < existing().expiresAt`),
 * falling back to `createdAt + 24h` only when `expiresAt` is absent.
 */
export function getPulseExpiresAtMs(pulse) {
  if (!pulse || typeof pulse !== 'object') return null;
  const explicit = toMillis(pulse.expiresAt);
  if (explicit !== null) return explicit;
  const created = toMillis(pulse.createdAt);
  if (created !== null) return created + PULSE_TTL_MS;
  return null;
}

/**
 * Exact expiration check matching Firestore rule `request.time < existing().expiresAt`:
 * At or after `expiresAt` (`nowMs >= expiresAtMs`), the Pulse is expired.
 */
export function isPulseExpiredDoc(pulse, nowMs = Date.now()) {
  const expiresAtMs = getPulseExpiresAtMs(pulse);
  if (expiresAtMs === null) return false;
  return nowMs >= expiresAtMs;
}

/**
 * Returns the earliest upcoming expiration epoch ms among active incoming pulses
 * for the signed-in user so the UI can schedule one exact timeout with zero polling.
 */
export function getNextPulseExpiryMs(pulses = [], uid, nowMs = Date.now()) {
  if (!uid || !Array.isArray(pulses)) return null;
  let earliest = null;
  for (const p of pulses) {
    if (!p || p.recipientUid !== uid || p.status !== 'sent') continue;
    const expiresAtMs = getPulseExpiresAtMs(p);
    if (expiresAtMs === null || expiresAtMs <= nowMs) continue;
    if (earliest === null || expiresAtMs < earliest) {
      earliest = expiresAtMs;
    }
  }
  return earliest;
}

export function formatPulseTimeRemaining(pulse, nowMs = Date.now()) {
  const expiresAtMs = getPulseExpiresAtMs(pulse);
  if (expiresAtMs === null) return '24h';
  const remainingMs = expiresAtMs - nowMs;
  if (remainingMs <= 0) return 'Expired';
  const totalMins = Math.floor(remainingMs / 60_000);
  if (totalMins < 1) return '<1m left';
  if (totalMins < 60) return `${totalMins}m left`;
  const hours = Math.floor(totalMins / 60);
  return `${hours}h left`;
}

export function evaluateLiveBadges(stats = {}, weekHitTrophy = false) {
  const existing = Array.isArray(stats.unlockedBadgeIds) ? stats.unlockedBadgeIds : [];
  const unlocked = new Set(existing.filter((id) => ALLOWED_BADGE_IDS.includes(id)));

  if ((Number(stats.totalCompletedMissions) || 0) >= 1) {
    unlocked.add('first-step');
  }
  if ((Number(stats.pulsesSent) || 0) >= 1) {
    unlocked.add('first-pulse');
  }
  if ((Number(stats.currentStreak) || 0) >= 7 || (Number(stats.longestStreak) || 0) >= 7) {
    unlocked.add('seven-day-consistency');
  }
  if ((Number(stats.comebacks) || 0) >= 1) {
    unlocked.add('comeback-champion');
  }
  if (weekHitTrophy || (Number(stats.historicalWeeksWon) || 0) >= 1) {
    unlocked.add('squad-champion');
  }

  return Array.from(unlocked);
}

/**
 * Maps a Live Mode UserProfile into the exact preference shape expected by missionEngine.js.
 */
export function buildLiveMissionPrefs(profile = {}, overrides = {}) {
  const env = ALLOWED_ENVIRONMENTS.includes(overrides.location)
    ? overrides.location
    : ALLOWED_ENVIRONMENTS.includes(profile?.preferredEnvironment)
      ? profile.preferredEnvironment
      : 'hostel';

  const durationMinutes = ALLOWED_DURATIONS.includes(Number(overrides.durationMinutes))
    ? Number(overrides.durationMinutes)
    : ALLOWED_DURATIONS.includes(Number(profile?.preferredDuration))
      ? Number(profile.preferredDuration)
      : 5;

  const experience = ALLOWED_EXPERIENCE_LEVELS.includes(overrides.experience)
    ? overrides.experience
    : ALLOWED_EXPERIENCE_LEVELS.includes(profile?.experienceLevel)
      ? profile.experienceLevel
      : 'beginner';

  const energy = ['low', 'normal', 'high'].includes(overrides.energy)
    ? overrides.energy
    : 'normal';

  const hostelMode =
    typeof overrides.hostelMode === 'boolean'
      ? overrides.hostelMode
      : env === 'hostel';

  return {
    durationMinutes,
    energy,
    location: env,
    experience,
    hostelMode,
  };
}

export function createEmptyFitnessStats(uid) {
  return {
    uid,
    currentStreak: 0,
    longestStreak: 0,
    lastActiveDateKey: null,
    lastCompletedDateKey: null,
    totalCompletedMissions: 0,
    totalSquadContributions: 0,
    pulsesSent: 0,
    pulsesReceived: 0,
    comebacks: 0,
    historicalWeeksWon: 0,
    unlockedBadgeIds: [],
  };
}

/**
 * Pure simulation helper for what completing a mission today produces.
 * Guarantees idempotency, equal +1 contribution regardless of duration, and rest->completed conversion.
 */
export function computeMissionCompletionTransition({
  uid,
  todayKey,
  weekStartKey,
  existingDaily,
  existingStats,
  historyMap,
  squad,
  existingWeek,
  mission,
  isComeback = false,
  alreadyClaimedThisWeek = false,
}) {
  if (existingDaily?.status === 'completed') {
    return {
      credited: false,
      reason: 'Today’s equal +1 contribution is already recorded.',
      daily: null,
      nextStats: null,
      nextWeek: null,
      trophyUnlockedNow: false,
    };
  }

  const wasRest = existingDaily?.status === 'rest';
  const hasActiveSquad = Boolean(squad && squad.id && squad.status === 'active');
  const nextHistory = { ...(historyMap || {}), [todayKey]: 'completed' };
  const baseStats = existingStats || createEmptyFitnessStats(uid);
  const streakInfo = computeStreakWithStoredStats({
    historyMap: nextHistory,
    storedStats: baseStats,
    todayKey,
    isNewTodayCompletion: true,
  });

  const durationSec = isComeback
    ? 90
    : Math.max(60, Math.min(1800, Number(mission?.totalSeconds) || (Number(mission?.durationMinutes) || 5) * 60));
  const durationMinutes = isComeback
    ? 2
    : ALLOWED_DURATIONS.includes(Number(mission?.durationMinutes))
      ? Number(mission.durationMinutes)
      : 5;

  const daily = {
    uid,
    dateKey: todayKey,
    weekStartKey,
    status: 'completed',
    missionId: String(mission?.id || (isComeback ? 'comeback-spark-90' : 'custom-mission')).slice(0, 64),
    missionTitle: String(mission?.title || (isComeback ? 'Comeback Spark' : 'Daily Mission')).slice(0, 60),
    durationMinutes,
    durationSec,
    isComeback: Boolean(isComeback),
    squadId: hasActiveSquad ? squad.id : null,
    squadCreditGranted: hasActiveSquad,
    pulseSent: false,
    pulseId: null,
  };

  let nextWeek = null;
  let trophyUnlockedNow = false;
  if (hasActiveSquad) {
    const prevCompleted = Number(existingWeek?.completedContributions) || 0;
    const target = getEffectiveWeekTarget(existingWeek, squad);
    const completedContributions = prevCompleted + 1;
    const alreadyWon = Boolean(existingWeek?.trophyUnlocked);
    const hitTrophy = completedContributions >= target;
    trophyUnlockedNow = !alreadyWon && hitTrophy;

    nextWeek = {
      squadId: squad.id,
      weekStartKey,
      completedContributions,
      target,
      pendingNextWeekTarget: existingWeek?.pendingNextWeekTarget ?? null,
      trophyUnlocked: alreadyWon || hitTrophy,
    };
  }

  const claimableTrophyNow = Boolean(trophyUnlockedNow && !alreadyClaimedThisWeek);

  const intermediateStats = {
    uid,
    currentStreak: streakInfo.currentStreak,
    longestStreak: Math.max(Number(baseStats.longestStreak) || 0, streakInfo.longestStreak),
    lastActiveDateKey: todayKey,
    lastCompletedDateKey: todayKey,
    totalCompletedMissions: (Number(baseStats.totalCompletedMissions) || 0) + 1,
    totalSquadContributions: (Number(baseStats.totalSquadContributions) || 0) + (hasActiveSquad ? 1 : 0),
    pulsesSent: Number(baseStats.pulsesSent) || 0,
    pulsesReceived: Number(baseStats.pulsesReceived) || 0,
    comebacks: (Number(baseStats.comebacks) || 0) + (isComeback ? 1 : 0),
    historicalWeeksWon: (Number(baseStats.historicalWeeksWon) || 0) + (claimableTrophyNow ? 1 : 0),
    unlockedBadgeIds: Array.isArray(baseStats.unlockedBadgeIds) ? baseStats.unlockedBadgeIds : [],
  };

  const unlockedBadgeIds = evaluateLiveBadges(intermediateStats, claimableTrophyNow);
  const previousBadgeSet = new Set(baseStats.unlockedBadgeIds || []);
  const newlyUnlockedBadgeIds = unlockedBadgeIds.filter((id) => !previousBadgeSet.has(id));

  return {
    credited: true,
    convertedFromRest: wasRest,
    squadCredited: hasActiveSquad,
    reason: null,
    daily,
    nextStats: {
      ...intermediateStats,
      unlockedBadgeIds,
    },
    newlyUnlockedBadgeIds,
    nextWeek,
    trophyUnlockedNow,
    claimableTrophyNow,
  };
}

/**
 * @param {{ senderUid: string, squadId: string, dailyDoc: any, recipientUid: string, members?: Array<{ uid: string, nickname?: string, role?: string }> }} params
 */
export function canSendLivePulse({
  senderUid,
  squadId,
  dailyDoc,
  recipientUid,
  members = [],
}) {
  if (!senderUid || !squadId) {
    return { allowed: false, reason: 'Join a live squad to pass a pulse to a friend.' };
  }
  if (!dailyDoc || dailyDoc.status !== 'completed') {
    return { allowed: false, reason: 'Complete today’s mission first to unlock Pass the Pulse.' };
  }
  if (!dailyDoc.squadCreditGranted || dailyDoc.squadId !== squadId) {
    return {
      allowed: false,
      reason: 'Pulses unlock after completing a mission credited to your current squad.',
    };
  }
  if (dailyDoc.pulseSent) {
    return { allowed: false, reason: 'You already sent today’s pulse. One outgoing pulse per credited day.' };
  }
  if (!recipientUid) {
    return { allowed: false, reason: 'Choose a squad friend to cheer on.' };
  }
  if (recipientUid === senderUid) {
    return { allowed: false, reason: 'Choose another squad member instead of yourself.' };
  }
  const senderMember = members.find((m) => m.uid === senderUid);
  if (!senderMember) {
    return { allowed: false, reason: 'Only current squad members can send a pulse.' };
  }
  const recipientMember = members.find((m) => m.uid === recipientUid);
  if (!recipientMember) {
    return { allowed: false, reason: 'That friend is no longer in your squad.' };
  }
  return { allowed: true, reason: null };
}

export function formatLiveWeekLabel(weekStartKey) {
  if (!isValidDateKey(weekStartKey)) return 'This Week';
  const days = getWeekDays(weekStartKey);
  const first = days[0];
  const last = days[6];
  if (!first || !last) return 'This Week';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const [, fm, fd] = first.key.split('-').map(Number);
  const [, lm, ld] = last.key.split('-').map(Number);
  if (fm === lm) {
    return `${months[fm - 1]} ${fd} – ${ld}`;
  }
  return `${months[fm - 1]} ${fd} – ${months[lm - 1]} ${ld}`;
}

export function buildLiveWeeklyRecap({ stats, weekDoc, squad, weekDays = [], historyMap = {} }) {
  const completedThisWeek = weekDays.filter((d) => historyMap?.[d.key] === 'completed').length;
  const restThisWeek = weekDays.filter((d) => historyMap?.[d.key] === 'rest').length;
  const squadCompleted = Number(weekDoc?.completedContributions) || 0;
  const squadTarget = getEffectiveWeekTarget(weekDoc, squad);

  if (squad && squad.status === 'active') {
    if (weekDoc?.trophyUnlocked) {
      return {
        highlightText: `${squad.name} unlocked this week’s trophy with ${squadCompleted}/${squadTarget} missions!`,
        topMoment: `You logged ${completedThisWeek} active day${completedThisWeek === 1 ? '' : 's'} and ${restThisWeek} protected rest day${restThisWeek === 1 ? '' : 's'}.`,
      };
    }
    return {
      highlightText: `${squad.name} is at ${squadCompleted}/${squadTarget} missions this week. Every rep counts equally.`,
      topMoment:
        completedThisWeek > 0
          ? `You showed up ${completedThisWeek} time${completedThisWeek === 1 ? '' : 's'} this week with ${stats?.currentStreak || 0}-day streak continuity.`
          : 'Complete one short mission to start this week’s charge.',
    };
  }

  return {
    highlightText:
      completedThisWeek > 0
        ? `You completed ${completedThisWeek} personal mission${completedThisWeek === 1 ? '' : 's'} this week.`
        : 'Start small today—one 2-minute reset builds momentum.',
    topMoment:
      restThisWeek > 0
        ? `${restThisWeek} protected rest day${restThisWeek === 1 ? '' : 's'} kept your rhythm guilt-free.`
        : 'Create or join a squad anytime to turn solo steps into shared trophies.',
  };
}

export function formatRelativeTimestamp(ts, nowMs = Date.now()) {
  const ms = toMillis(ts);
  if (!ms) return 'Just now';
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

// ---------- Strict Payload Validators (unit-testable mirror of firestore.rules) ----------

export function isValidDailyActivityPayload(doc, expectedUid, expectedDateKey) {
  if (!doc || typeof doc !== 'object') return false;
  if (typeof doc.uid !== 'string' || !UID_PATTERN.test(doc.uid)) return false;
  if (expectedUid && doc.uid !== expectedUid) return false;
  if (!isValidDateKey(doc.dateKey)) return false;
  if (expectedDateKey && doc.dateKey !== expectedDateKey) return false;
  if (!isValidDateKey(doc.weekStartKey)) return false;
  if (doc.status !== 'completed' && doc.status !== 'rest') return false;
  if (typeof doc.isComeback !== 'boolean') return false;
  if (typeof doc.squadCreditGranted !== 'boolean') return false;
  if (typeof doc.pulseSent !== 'boolean') return false;
  if (doc.squadId !== null && (typeof doc.squadId !== 'string' || !SQUAD_ID_PATTERN.test(doc.squadId))) {
    return false;
  }
  if (doc.status === 'rest' && (doc.squadCreditGranted !== false || doc.pulseSent !== false || doc.durationSec !== 0)) {
    return false;
  }
  if (doc.status === 'completed' && doc.squadCreditGranted && !doc.squadId) {
    return false;
  }
  if (!Number.isInteger(doc.durationSec) || doc.durationSec < 0 || doc.durationSec > 1800) {
    return false;
  }
  return true;
}

export function isValidPulsePayload(doc, expectedSquadId) {
  if (!doc || typeof doc !== 'object') return false;
  if (typeof doc.squadId !== 'string' || !SQUAD_ID_PATTERN.test(doc.squadId)) return false;
  if (expectedSquadId && doc.squadId !== expectedSquadId) return false;
  if (typeof doc.senderUid !== 'string' || !UID_PATTERN.test(doc.senderUid)) return false;
  if (typeof doc.recipientUid !== 'string' || !UID_PATTERN.test(doc.recipientUid)) return false;
  if (doc.senderUid === doc.recipientUid) return false;
  if (!isValidDateKey(doc.dateKey)) return false;
  if (doc.id !== `${doc.senderUid}_${doc.dateKey}`) return false;
  if (!ALLOWED_AVATAR_IDS.includes(doc.senderAvatarId)) return false;
  if (!ALLOWED_AVATAR_IDS.includes(doc.recipientAvatarId)) return false;
  if (!ALLOWED_PULSE_MESSAGE_IDS.includes(doc.messageId)) return false;
  if (!ALLOWED_PULSE_MESSAGE_TEXTS.has(doc.messageText)) return false;
  if (doc.status !== 'sent' && doc.status !== 'acknowledged') return false;
  return true;
}

export function isValidActivityEventPayload(doc, expectedSquadId) {
  if (!doc || typeof doc !== 'object') return false;
  if (typeof doc.squadId !== 'string' || !SQUAD_ID_PATTERN.test(doc.squadId)) return false;
  if (expectedSquadId && doc.squadId !== expectedSquadId) return false;
  if (!ALLOWED_ACTIVITY_TYPES.includes(doc.type)) return false;
  if (typeof doc.actorUid !== 'string' || !UID_PATTERN.test(doc.actorUid)) return false;
  if (typeof doc.summary !== 'string' || doc.summary.length < 3 || doc.summary.length > 140) return false;
  return true;
}

// ---------- Phase 2C.2A: Deterministic Squad Champion Trophy Claims ----------

export function buildTrophyClaimId(squadId, weekStartKey) {
  if (!squadId || !weekStartKey) return '';
  return `${squadId}_${weekStartKey}`;
}

export function isDateInWeek(dateKey, weekStartKey) {
  if (!isValidDateKey(dateKey) || !isValidDateKey(weekStartKey)) return false;
  const diff = diffDaysBetweenKeys(weekStartKey, dateKey);
  return diff >= 0 && diff <= 6;
}

export function isValidClaimedTrophyPayload(doc, expectedUid, expectedClaimId) {
  if (!doc || typeof doc !== 'object') return false;
  if (typeof doc.uid !== 'string' || !UID_PATTERN.test(doc.uid)) return false;
  if (expectedUid && doc.uid !== expectedUid) return false;
  if (typeof doc.squadId !== 'string' || !SQUAD_ID_PATTERN.test(doc.squadId)) return false;
  if (!isValidDateKey(doc.weekStartKey)) return false;
  if (!isValidDateKey(doc.proofDateKey)) return false;
  if (!isDateInWeek(doc.proofDateKey, doc.weekStartKey)) return false;
  if (doc.reconciledLegacy !== undefined && typeof doc.reconciledLegacy !== 'boolean') return false;
  const derivedClaimId = buildTrophyClaimId(doc.squadId, doc.weekStartKey);
  if (doc.claimId !== derivedClaimId || doc.claimId.length > 80) return false;
  if (expectedClaimId && doc.claimId !== expectedClaimId) return false;
  return true;
}

/**
 * Pure finder returning unclaimed won weeks where this user has a matching
 * dailyActivity credit proof for the exact same squadId and weekStartKey.
 * Never falls back to lifetime totalSquadContributions.
 */
export function findEligibleTrophyClaims({
  uid,
  squad,
  weekDoc,
  extraWonWeeks = [],
  historyDocs = {},
  claimedMap = {},
  activityFeed = [],
}) {
  if (!uid || !squad?.id || squad.status !== 'active') return [];

  const candidateWeeks = new Map();
  if (weekDoc && weekDoc.squadId === squad.id && weekDoc.trophyUnlocked === true && isValidDateKey(weekDoc.weekStartKey)) {
    candidateWeeks.set(weekDoc.weekStartKey, weekDoc);
  }
  if (Array.isArray(extraWonWeeks)) {
    for (const wk of extraWonWeeks) {
      if (wk && wk.squadId === squad.id && wk.trophyUnlocked === true && isValidDateKey(wk.weekStartKey)) {
        candidateWeeks.set(wk.weekStartKey, wk);
      }
    }
  }

  if (candidateWeeks.size === 0) return [];

  const legacyCrosserWeeks = new Set();
  if (Array.isArray(activityFeed)) {
    for (const ev of activityFeed) {
      if (ev && ev.squadId === squad.id && ev.type === 'trophy' && ev.actorUid === uid && typeof ev.id === 'string' && ev.id.startsWith('trophy_')) {
        legacyCrosserWeeks.add(ev.id.slice('trophy_'.length));
      }
    }
  }

  const proofsByWeek = new Map();
  const docs = historyDocs && typeof historyDocs === 'object' ? Object.values(historyDocs) : [];
  for (const d of docs) {
    if (
      d &&
      d.uid === uid &&
      d.status === 'completed' &&
      d.squadCreditGranted === true &&
      d.squadId === squad.id &&
      isValidDateKey(d.weekStartKey) &&
      isValidDateKey(d.dateKey) &&
      isDateInWeek(d.dateKey, d.weekStartKey)
    ) {
      const existing = proofsByWeek.get(d.weekStartKey);
      if (!existing || d.dateKey < existing) {
        proofsByWeek.set(d.weekStartKey, d.dateKey);
      }
    }
  }

  const eligible = [];
  for (const [weekStartKey, wk] of candidateWeeks.entries()) {
    const claimId = buildTrophyClaimId(squad.id, weekStartKey);
    if (claimedMap && claimedMap[claimId]) continue;
    const proofDateKey = proofsByWeek.get(weekStartKey);
    if (!proofDateKey) continue;
    eligible.push({
      claimId,
      squadId: squad.id,
      squadName: squad.name || 'Your squad',
      weekStartKey,
      proofDateKey,
      completedContributions: Number(wk.completedContributions) || 0,
      target: Number(wk.target) || 0,
      isLegacyReconcileHint: legacyCrosserWeeks.has(weekStartKey),
    });
  }

  return eligible.sort((a, b) => (a.weekStartKey < b.weekStartKey ? 1 : -1));
}

/**
 * Pure transition helper for claiming Squad Champion for a specific won squad-week.
 * - Normal claim (fresh threshold-crosser or non-crossing contributor): increments historicalWeeksWon by +1.
 * - Legacy Phase 2C threshold-crosser (immutable activity/trophy_{weekStartKey}.actorUid === uid):
 *   reconciles marker with reconciledLegacy=true and +0 increment so historicalWeeksWon is NEVER double-counted.
 */
export function computeTrophyClaimTransition({
  uid,
  squadId,
  weekStartKey,
  proofDateKey,
  existingClaim,
  existingStats,
  weekDoc,
  creditDoc,
  trophyEventDoc = null,
}) {
  if (!uid || !squadId || !weekStartKey || !proofDateKey) {
    return { eligible: false, reason: 'Missing trophy claim details.' };
  }
  const claimId = buildTrophyClaimId(squadId, weekStartKey);
  if (existingClaim) {
    return { eligible: false, alreadyClaimed: true, claimId, reason: 'You already claimed this week’s trophy.' };
  }
  if (!weekDoc || weekDoc.squadId !== squadId || weekDoc.weekStartKey !== weekStartKey || weekDoc.trophyUnlocked !== true) {
    return { eligible: false, reason: 'This squad week has not unlocked its trophy yet.' };
  }
  if (
    !creditDoc ||
    creditDoc.uid !== uid ||
    creditDoc.squadId !== squadId ||
    creditDoc.weekStartKey !== weekStartKey ||
    creditDoc.dateKey !== proofDateKey
  ) {
    return { eligible: false, reason: 'No matching contribution from you was found for this squad week.' };
  }

  const baseStats = existingStats || createEmptyFitnessStats(uid);
  const currentWins = Number(baseStats.historicalWeeksWon) || 0;
  const isLegacyCrosser = Boolean(
    trophyEventDoc &&
    trophyEventDoc.type === 'trophy' &&
    trophyEventDoc.squadId === squadId &&
    trophyEventDoc.actorUid === uid
  );

  if (isLegacyCrosser) {
    if (currentWins < 1) {
      return {
        eligible: false,
        reason: 'This earlier trophy record cannot be reconciled automatically without a prior win count.',
      };
    }
    const nextBadges = Array.from(new Set([...(baseStats.unlockedBadgeIds || []), 'squad-champion']))
      .filter((id) => ALLOWED_BADGE_IDS.includes(id));
    return {
      eligible: true,
      alreadyClaimed: false,
      reconciledLegacy: true,
      claimId,
      claim: {
        claimId,
        uid,
        squadId,
        weekStartKey,
        proofDateKey,
        reconciledLegacy: true,
      },
      nextStats: {
        ...baseStats,
        uid,
        historicalWeeksWon: currentWins, // +0: prevents double counting legacy Phase 2C award
        unlockedBadgeIds: nextBadges,
        lastClaimId: claimId,
      },
    };
  }

  const nextHistoricalWeeksWon = currentWins + 1;
  const nextBadges = Array.from(new Set([...(baseStats.unlockedBadgeIds || []), 'squad-champion']))
    .filter((id) => ALLOWED_BADGE_IDS.includes(id));

  return {
    eligible: true,
    alreadyClaimed: false,
    reconciledLegacy: false,
    claimId,
    claim: {
      claimId,
      uid,
      squadId,
      weekStartKey,
      proofDateKey,
      reconciledLegacy: false,
    },
    nextStats: {
      ...baseStats,
      uid,
      historicalWeeksWon: nextHistoricalWeeksWon,
      unlockedBadgeIds: nextBadges,
      lastClaimId: claimId,
    },
  };
}
