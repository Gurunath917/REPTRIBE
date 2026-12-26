import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  DAY_MS,
  getKolkataDateInfo,
  getKolkataDateKey,
  getKolkataMidnightMs,
  getMsUntilNextKolkataMidnight,
  getNextKolkataMidnightMs,
  getNextMondayMidnightMs,
  getWeekStartKey,
  shiftDateKey,
  toMillis,
} from './dateUtils.js';
import {
  computeMissionCompletionTransition,
  computeStreakWithStoredStats,
  createEmptyFitnessStats,
  formatPulseTimeRemaining,
  getNextPulseExpiryMs,
  getPulseExpiresAtMs,
  isComebackEligibleFromHistory,
  isPulseExpiredDoc,
  PULSE_TTL_MS,
  resolveTargetUpdatePolicy,
  resolveWeeklyTargetState,
} from './liveFitnessLogic.js';
import { syncCalendarBoundaries } from './squadLogic.js';

function buildConsecutiveHistory(endKey: string, count: number, overrides: Record<string, string> = {}) {
  const map: Record<string, string> = {};
  for (let i = 0; i < count; i += 1) {
    map[shiftDateKey(endKey, -i)] = 'completed';
  }
  return { ...map, ...overrides };
}

// ---------- 1. Daily IST Rollover ----------

test('Daily IST rollover: 1s before midnight, exact midnight, and 1s after midnight', () => {
  // 2026-12-26 23:59:59 IST == 2026-12-26T18:29:59.000Z
  const beforeMs = Date.parse('2026-12-26T18:29:59.000Z');
  const exactMs = Date.parse('2026-12-26T18:30:00.000Z');
  const afterMs = Date.parse('2026-12-26T18:30:01.000Z');

  const before = getKolkataDateInfo(beforeMs);
  assert.equal(before.todayKey, '2026-12-26');
  assert.equal(before.msUntilNextMidnight, 1000);
  assert.equal(getNextKolkataMidnightMs(beforeMs), exactMs);

  const exact = getKolkataDateInfo(exactMs);
  assert.equal(exact.todayKey, '2026-12-27');
  assert.equal(exact.nextMidnightMs, exactMs + DAY_MS);
  assert.equal(getMsUntilNextKolkataMidnight(exactMs), DAY_MS);

  const after = getKolkataDateInfo(afterMs);
  assert.equal(after.todayKey, '2026-12-27');
  assert.equal(after.nextMidnightMs, exactMs + DAY_MS);
});

test('Background tab resume across multiple IST days advances cleanly to current date', () => {
  const sleepStartMs = Date.parse('2026-12-25T10:00:00.000Z');
  const wakeMs = Date.parse('2026-12-29T04:00:00.000Z');

  const beforeSleep = getKolkataDateInfo(sleepStartMs);
  const afterWake = getKolkataDateInfo(wakeMs);

  assert.equal(beforeSleep.todayKey, '2026-12-25');
  assert.equal(beforeSleep.weekStartKey, '2026-12-21');
  assert.equal(afterWake.todayKey, '2026-12-29');
  assert.equal(afterWake.weekStartKey, '2026-12-28');
  assert.ok(afterWake.nextMidnightMs > wakeMs);
});

// ---------- 2. Weekly IST Rollover & Month/Year Boundaries ----------

test('Weekly IST rollover: exact Monday midnight boundaries 2026-12-27T18:29:59Z / 18:30:00Z / 18:30:01Z', () => {
  const sunEndMs = Date.parse('2026-12-27T18:29:59.000Z');
  const monExactMs = Date.parse('2026-12-27T18:30:00.000Z');
  const monAfterMs = Date.parse('2026-12-27T18:30:01.000Z');

  const sun = getKolkataDateInfo(sunEndMs);
  assert.equal(sun.todayKey, '2026-12-27');
  assert.equal(sun.weekStartKey, '2026-12-21');
  assert.equal(getNextMondayMidnightMs(sunEndMs), monExactMs);

  const monExact = getKolkataDateInfo(monExactMs);
  assert.equal(monExact.todayKey, '2026-12-28');
  assert.equal(monExact.weekStartKey, '2026-12-28');
  assert.equal(getNextMondayMidnightMs(monExactMs), getKolkataMidnightMs('2027-01-04'));

  const monAfter = getKolkataDateInfo(monAfterMs);
  assert.equal(monAfter.todayKey, '2026-12-28');
  assert.equal(monAfter.weekStartKey, '2026-12-28');
});

test('Month-end and year-end IST transitions compute accurate dateKey and weekStartKey', () => {
  // Nov -> Dec 2026
  assert.equal(getKolkataDateKey(new Date('2026-11-30T18:29:59.000Z')), '2026-11-30');
  assert.equal(getKolkataDateKey(new Date('2026-11-30T18:30:00.000Z')), '2026-12-01');
  assert.equal(getWeekStartKey('2026-12-01'), '2026-11-30');

  // Dec 2026 -> Jan 2027
  assert.equal(getKolkataDateKey(new Date('2026-12-31T18:29:59.000Z')), '2026-12-31');
  assert.equal(getKolkataDateKey(new Date('2026-12-31T18:30:00.000Z')), '2027-01-01');
  assert.equal(getWeekStartKey('2026-12-31'), '2026-12-28');
  assert.equal(getWeekStartKey('2027-01-01'), '2026-12-28');
});

// ---------- 3. Next-Week Target Activation & Skipped-Week Handling ----------

test('Weekly target policy: immediate when 0 contributions, locked + queued when >= 1 contribution', () => {
  const zeroPolicy = resolveTargetUpdatePolicy({
    currentCompleted: 0,
    requestedTarget: 10,
    memberCount: 3,
  });
  assert.equal(zeroPolicy.allowed, true);
  assert.equal(zeroPolicy.mode, 'immediate');
  assert.equal(zeroPolicy.weekTarget, 10);
  assert.equal(zeroPolicy.pendingNextWeekTarget, null);

  const activePolicy = resolveTargetUpdatePolicy({
    currentCompleted: 2,
    requestedTarget: 10,
    memberCount: 3,
  });
  assert.equal(activePolicy.allowed, true);
  assert.equal(activePolicy.mode, 'next-week');
  assert.equal(activePolicy.weekTarget, null);
  assert.equal(activePolicy.pendingNextWeekTarget, 10);
});

test('resolveWeeklyTargetState keeps current week locked, displays queued Monday target, and activates cleanly once on rollover & after skipped weeks', () => {
  // Week 1 has contributions at target=6, owner schedules 10 for Monday (updates squad.weeklyTarget=10 and week1.pendingNextWeekTarget=10)
  const squadAfterSchedule = { id: 'sq_test1234', status: 'active', weeklyTarget: 10 };
  const week1 = {
    squadId: 'sq_test1234',
    weekStartKey: '2026-12-21',
    completedContributions: 3,
    target: 6,
    pendingNextWeekTarget: 10,
    trophyUnlocked: false,
  };

  const w1State = resolveWeeklyTargetState({
    squad: squadAfterSchedule,
    weekDoc: week1,
    currentWeekStartKey: '2026-12-21',
  });
  assert.equal(w1State.currentTarget, 6);
  assert.equal(w1State.scheduledNextWeekTarget, 10);
  assert.equal(w1State.isLockedForCurrentWeek, true);
  assert.equal(w1State.activeEditorTarget, 10);

  // Monday rollover (Week 2, no weekDoc yet) -> target is 10, NO repeated pendingNextWeekTarget
  const w2Pending = resolveWeeklyTargetState({
    squad: squadAfterSchedule,
    weekDoc: null,
    currentWeekStartKey: '2026-12-28',
  });
  assert.equal(w2Pending.currentTarget, 10);
  assert.equal(w2Pending.scheduledNextWeekTarget, null);
  assert.equal(w2Pending.isLockedForCurrentWeek, false);

  // Skipped Week 2: first contribution occurs in Week 3 (2027-01-04)
  const txW3 = computeMissionCompletionTransition({
    uid: 'user_alice',
    todayKey: '2027-01-04',
    weekStartKey: '2027-01-04',
    existingDaily: null,
    existingStats: createEmptyFitnessStats('user_alice'),
    historyMap: {},
    squad: squadAfterSchedule,
    existingWeek: null,
    mission: { id: 'm1', title: 'Reset', durationMinutes: 5, totalSeconds: 300 },
  });
  assert.equal(txW3.credited, true);
  assert.equal(txW3.nextWeek?.target, 10);
  assert.equal(txW3.nextWeek?.pendingNextWeekTarget, null);
  // Historical Week 1 remains completely untouched
  assert.equal(week1.target, 6);
  assert.equal(week1.completedContributions, 3);

  // Concurrent Week 3 init: second member reads existingWeek (target=10, pendingNextWeekTarget=null)
  const txW3SecondMember = computeMissionCompletionTransition({
    uid: 'user_bob',
    todayKey: '2027-01-04',
    weekStartKey: '2027-01-04',
    existingDaily: null,
    existingStats: createEmptyFitnessStats('user_bob'),
    historyMap: {},
    squad: squadAfterSchedule,
    existingWeek: txW3.nextWeek,
    mission: { id: 'm1', title: 'Reset', durationMinutes: 5, totalSeconds: 300 },
  });
  assert.equal(txW3SecondMember.nextWeek?.target, 10);
  assert.equal(txW3SecondMember.nextWeek?.completedContributions, 2);
  assert.equal(txW3SecondMember.nextWeek?.pendingNextWeekTarget, null);
});

// ---------- 4. Long-Term Streak Accuracy (> 35 days) ----------

test('Streaks: first mission, consecutive days, rest continuity, missed day, comeback, and badge persistence', () => {
  // 1st mission
  const first = computeMissionCompletionTransition({
    uid: 'u1',
    todayKey: '2026-12-26',
    weekStartKey: '2026-12-21',
    existingDaily: null,
    existingStats: createEmptyFitnessStats('u1'),
    historyMap: {},
    squad: null,
    existingWeek: null,
    mission: { id: 'm1', title: 'Start', durationMinutes: 2, totalSeconds: 120 },
  });
  assert.equal(first.nextStats?.currentStreak, 1);
  assert.equal(first.nextStats?.longestStreak, 1);
  assert.ok(first.nextStats?.unlockedBadgeIds.includes('first-step'));

  // Rest day preserves continuity without incrementing
  const restHistory = buildConsecutiveHistory('2026-12-25', 6, { '2026-12-26': 'rest' });
  const duringRest = computeStreakWithStoredStats({
    historyMap: restHistory,
    storedStats: { currentStreak: 6, longestStreak: 6, lastCompletedDateKey: '2026-12-25' },
    todayKey: '2026-12-26',
  });
  assert.equal(duringRest.currentStreak, 6);

  // Day 7 completion after rest day unlocks seven-day-consistency
  const day7 = computeMissionCompletionTransition({
    uid: 'u1',
    todayKey: '2026-12-27',
    weekStartKey: '2026-12-21',
    existingDaily: null,
    existingStats: {
      ...createEmptyFitnessStats('u1'),
      currentStreak: 6,
      longestStreak: 6,
      totalCompletedMissions: 6,
      lastCompletedDateKey: '2026-12-25',
      unlockedBadgeIds: ['first-step'],
    },
    historyMap: restHistory,
    squad: null,
    existingWeek: null,
    mission: { id: 'm7', title: 'Steady', durationMinutes: 5, totalSeconds: 300 },
  });
  assert.equal(day7.nextStats?.currentStreak, 7);
  assert.ok(day7.nextStats?.unlockedBadgeIds.includes('seven-day-consistency'));

  // Missed active day breaks continuity while preserving longestStreak and earned badges
  const missedHistory = { '2026-12-24': 'completed', '2026-12-25': 'completed' };
  const brokenDisplay = computeStreakWithStoredStats({
    historyMap: missedHistory,
    storedStats: {
      currentStreak: 12,
      longestStreak: 12,
      lastCompletedDateKey: '2026-12-25',
      unlockedBadgeIds: ['first-step', 'seven-day-consistency'],
    },
    todayKey: '2026-12-28',
  });
  assert.equal(brokenDisplay.currentStreak, 0);
  assert.equal(brokenDisplay.longestStreak, 12);
  assert.equal(isComebackEligibleFromHistory(missedHistory, '2026-12-25', '2026-12-28'), true);

  const afterMissed = computeMissionCompletionTransition({
    uid: 'u1',
    todayKey: '2026-12-28',
    weekStartKey: '2026-12-28',
    existingDaily: null,
    existingStats: {
      ...createEmptyFitnessStats('u1'),
      currentStreak: 12,
      longestStreak: 12,
      totalCompletedMissions: 12,
      lastCompletedDateKey: '2026-12-25',
      unlockedBadgeIds: ['first-step', 'seven-day-consistency'],
    },
    historyMap: missedHistory,
    squad: null,
    existingWeek: null,
    isComeback: true,
    mission: { id: 'cb', title: 'Comeback Spark', durationMinutes: 2, totalSeconds: 90, isComeback: true },
  });
  assert.equal(afterMissed.nextStats?.currentStreak, 1);
  assert.equal(afterMissed.nextStats?.longestStreak, 12);
  assert.equal(afterMissed.nextStats?.comebacks, 1);
  assert.ok(afterMissed.nextStats?.unlockedBadgeIds.includes('seven-day-consistency'));
  assert.ok(afterMissed.nextStats?.unlockedBadgeIds.includes('comeback-champion'));
});

test('Streaks > 35 days: 35-day, 40-day display, 40 -> 41 transition, and multi-rest-day bridge within bounded 35-day window', () => {
  // Exact 35-day window ending yesterday (2026-12-25)
  const bounded35 = buildConsecutiveHistory('2026-12-25', 35);
  const s35 = computeStreakWithStoredStats({
    historyMap: bounded35,
    storedStats: { currentStreak: 35, longestStreak: 35, lastCompletedDateKey: '2026-12-25' },
    todayKey: '2026-12-26',
    windowDays: 35,
  });
  assert.equal(s35.currentStreak, 35);
  assert.equal(s35.longestStreak, 35);

  // 40-day streak stays 40 even though subscription only carries 35 docs
  const s40Display = computeStreakWithStoredStats({
    historyMap: bounded35,
    storedStats: { currentStreak: 40, longestStreak: 42, lastCompletedDateKey: '2026-12-25' },
    todayKey: '2026-12-26',
    windowDays: 35,
  });
  assert.equal(s40Display.currentStreak, 40);
  assert.equal(s40Display.longestStreak, 42);
  assert.equal(s40Display.reachedWindowBoundary, true);
  assert.equal(s40Display.isAuthoritativeFromStored, true);

  // Completing day 41 increments 40 -> 41 accurately without truncating to 36
  const to41 = computeMissionCompletionTransition({
    uid: 'u_long',
    todayKey: '2026-12-26',
    weekStartKey: '2026-12-21',
    existingDaily: null,
    existingStats: {
      ...createEmptyFitnessStats('u_long'),
      currentStreak: 40,
      longestStreak: 40,
      totalCompletedMissions: 40,
      lastCompletedDateKey: '2026-12-25',
      unlockedBadgeIds: ['first-step', 'seven-day-consistency'],
    },
    historyMap: bounded35,
    squad: null,
    existingWeek: null,
    mission: { id: 'm41', title: 'Day 41', durationMinutes: 5, totalSeconds: 300 },
  });
  assert.equal(to41.nextStats?.currentStreak, 41);
  assert.equal(to41.nextStats?.longestStreak, 41);

  // Already-completed today display does NOT double increment 41 -> 42
  const boundedWithToday = buildConsecutiveHistory('2026-12-26', 35);
  const after41Display = computeStreakWithStoredStats({
    historyMap: boundedWithToday,
    storedStats: { currentStreak: 41, longestStreak: 41, lastCompletedDateKey: '2026-12-26' },
    todayKey: '2026-12-26',
    windowDays: 35,
  });
  assert.equal(after41Display.currentStreak, 41);

  // Multiple consecutive rest days inside the 35-day window preserve 40-day streak
  const withRests = buildConsecutiveHistory('2026-12-25', 35, {
    '2026-12-25': 'rest',
    '2026-12-24': 'rest',
    '2026-12-23': 'rest',
  });
  const restDisplay = computeStreakWithStoredStats({
    historyMap: withRests,
    storedStats: { currentStreak: 40, longestStreak: 40, lastCompletedDateKey: '2026-12-22' },
    todayKey: '2026-12-26',
    windowDays: 35,
  });
  assert.equal(restDisplay.currentStreak, 40);
});

// ---------- 5. Pulse Expiration Reliability ----------

test('Pulse expiration uses stored expiresAt as authority at 1s before, exact, and 1s after expiry', () => {
  const createdMs = Date.parse('2026-12-26T00:00:00.000Z');
  const explicitExpiresMs = createdMs + 12 * 60 * 60 * 1000; // intentionally differs from createdAt+24h
  const pulse = {
    id: 'sender_2026-12-26',
    recipientUid: 'user_bob',
    status: 'sent',
    createdAt: { toMillis: () => createdMs },
    expiresAt: { toMillis: () => explicitExpiresMs },
  };

  assert.equal(getPulseExpiresAtMs(pulse), explicitExpiresMs);
  assert.equal(isPulseExpiredDoc(pulse, explicitExpiresMs - 1000), false);
  assert.equal(isPulseExpiredDoc(pulse, explicitExpiresMs), true);
  assert.equal(isPulseExpiredDoc(pulse, explicitExpiresMs + 1000), true);
  assert.equal(formatPulseTimeRemaining(pulse, explicitExpiresMs - 30_000), '<1m left');
  assert.equal(formatPulseTimeRemaining(pulse, explicitExpiresMs), 'Expired');

  // Fallback to createdAt + 24h only when expiresAt is absent
  const legacyPulse = { createdAt: { toMillis: () => createdMs } };
  assert.equal(getPulseExpiresAtMs(legacyPulse), createdMs + PULSE_TTL_MS);
  assert.equal(isPulseExpiredDoc(legacyPulse, createdMs + PULSE_TTL_MS - 1), false);
  assert.equal(isPulseExpiredDoc(legacyPulse, createdMs + PULSE_TTL_MS), true);

  // Earliest expiry scheduler picks soonest active pulse & returns null after background sleep past expiry
  const laterPulse = {
    id: 'sender2_2026-12-26',
    recipientUid: 'user_bob',
    status: 'sent',
    expiresAt: explicitExpiresMs + 60_000,
  };
  const ackedPulse = {
    id: 'sender3_2026-12-26',
    recipientUid: 'user_bob',
    status: 'acknowledged',
    expiresAt: explicitExpiresMs - 10_000,
  };
  assert.equal(
    getNextPulseExpiryMs([laterPulse, ackedPulse, pulse], 'user_bob', explicitExpiresMs - 5_000),
    explicitExpiresMs
  );
  assert.equal(
    getNextPulseExpiryMs([laterPulse, ackedPulse, pulse], 'user_bob', explicitExpiresMs + 120_000),
    null
  );
  assert.equal(toMillis({ seconds: 1700000000, nanoseconds: 500_000_000 }), 1700000000500);
});

// ---------- 6. Demo Mode Rollover Isolation ----------

test('Demo Mode syncCalendarBoundaries rolls over on IST Monday midnight while preserving history & badges', () => {
  const demoState = {
    user: {
      id: 'demo-user',
      personalStreak: 9,
      totalCompletedMissions: 12,
      totalSquadContributions: 12,
      pulsesSent: 3,
      pulsesReceived: 2,
      comebacks: 1,
      historicalWeeksWon: 1,
      unlockedBadgeIds: ['first-step', 'seven-day-consistency', 'squad-champion'],
    },
    squad: {
      id: 'demo-squad',
      name: 'Demo Crew',
      weekStartKey: '2026-12-21',
      trophyUnlockedWeekKey: null,
      weeklyContributions: 12,
      weeklyTarget: 12,
      members: [{ id: 'demo-user', isCurrentUser: true, weeklyDone: 5 }],
    },
    dailyLog: {
      dateKey: '2026-12-27',
      missionCredited: true,
      restDayTaken: false,
      pulseSentToday: true,
      pulseRecipientId: 'friend-1',
      creditedMissionTitle: 'Desk Reset',
    },
    personalHistory: { '2026-12-27': 'completed' },
    activityFeed: [],
    notifications: [],
  };

  const rolled = syncCalendarBoundaries(demoState, new Date('2026-12-27T18:30:01.000Z'));
  assert.equal(rolled.dailyLog.dateKey, '2026-12-28');
  assert.equal(rolled.dailyLog.missionCredited, false);
  assert.equal(rolled.dailyLog.pulseSentToday, false);
  assert.equal(rolled.squad.weekStartKey, '2026-12-28');
  assert.equal(rolled.squad.weeklyContributions, 0);
  assert.equal(rolled.squad.members[0].weeklyDone, 0);
  assert.equal(rolled.user.historicalWeeksWon, 2);
  assert.ok(rolled.user.unlockedBadgeIds.includes('squad-champion'));
});

// ---------- 7. Candidate Rules Integrity ----------

test('Active firestore.rules matches activated Phase 2C.2B checksum and backup preserves Phase 2C.2A.2', () => {
  const activeRules = readFileSync('firestore.rules', 'utf8');
  const activeHash = createHash('sha256').update(activeRules).digest('hex');
  assert.equal(activeHash, 'dd8c4ef2badddfc69695d1e540e070eed76b615b5e6f558acefb76a77bffdc57');

  const backupRules = readFileSync('firestore.rules.phase2c2a2.backup', 'utf8');
  const backupHash = createHash('sha256').update(backupRules).digest('hex');
  assert.equal(backupHash, '72f82e9d9939da1fbe0713c98cb3d27f61d590e0bab578ab71e2e12b03c92d15');

  assert.match(activeRules, /incoming\(\)\.target == get\(squadPath\(squadId\)\)\.data\.weeklyTarget\s+&& incoming\(\)\.pendingNextWeekTarget == null/);
});
