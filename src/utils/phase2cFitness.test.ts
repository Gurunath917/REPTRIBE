import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildLiveMissionPrefs,
  canSendLivePulse,
  computeMissionCompletionTransition,
  computeStreakFromHistory,
  countMissedActiveDays,
  createEmptyFitnessStats,
  evaluateLiveBadges,
  formatLiveWeekLabel,
  getRemainingDaysInWeek,
  getWeeklyTargetBoundsForWeek,
  isComebackEligibleFromHistory,
  isPulseExpired,
  isValidActivityEventPayload,
  isValidDailyActivityPayload,
  isValidDateKey,
  isValidPulsePayload,
  PRESET_PULSE_MESSAGES,
  PULSE_TTL_MS,
  resolveTargetUpdatePolicy,
} from './liveFitnessLogic.js';
import { getWeekStartKey } from './dateUtils.js';
import { buildPersonalizedMission } from './missionEngine.js';

const UID_A = 'guestUserAlpha123';
const UID_B = 'guestUserBeta456';
const SQUAD_ID = 'sq_livePhase2cTest01';

test('Phase 2C: live mission generation reuses missionEngine cleanly', () => {
  const prefs = buildLiveMissionPrefs(
    {
      experienceLevel: 'beginner',
      preferredEnvironment: 'hostel',
      preferredDuration: 2,
    },
    { energy: 'low' }
  );
  const mission = buildPersonalizedMission(prefs);
  assert.equal(prefs.hostelMode, true);
  assert.equal(prefs.durationMinutes, 2);
  assert.ok(mission.steps.length >= 2);
  assert.ok(mission.explanation.length > 10);
});

test('Phase 2C: daily credit uniqueness, equal 2m vs 20m value, and duplicate block', () => {
  const squad = { id: SQUAD_ID, status: 'active', weeklyTarget: 6 };
  const todayKey = '2026-12-24';
  const weekStartKey = getWeekStartKey(todayKey);

  // User completes a 2-minute mission -> +1 equal contribution
  const first = computeMissionCompletionTransition({
    uid: UID_A,
    todayKey,
    weekStartKey,
    existingDaily: null,
    existingStats: createEmptyFitnessStats(UID_A),
    historyMap: {},
    squad,
    existingWeek: null,
    mission: { id: 'quick-2', title: '2-Min Reset', durationMinutes: 2, totalSeconds: 120 },
  });

  assert.equal(first.credited, true);
  assert.equal(first.squadCredited, true);
  assert.equal(first.nextWeek?.completedContributions, 1);
  assert.equal(first.nextStats?.totalSquadContributions, 1);
  assert.equal(first.nextStats?.currentStreak, 1);
  assert.ok(first.nextStats?.unlockedBadgeIds.includes('first-step'));
  assert.equal(isValidDailyActivityPayload(first.daily, UID_A, todayKey), true);

  // Second 20-minute mission on the SAME IST day -> blocked (no double credit)
  const dup = computeMissionCompletionTransition({
    uid: UID_A,
    todayKey,
    weekStartKey,
    existingDaily: first.daily,
    existingStats: first.nextStats,
    historyMap: { [todayKey]: 'completed' },
    squad,
    existingWeek: first.nextWeek,
    mission: { id: 'full-20', title: '20-Min Flow', durationMinutes: 20, totalSeconds: 1200 },
  });

  assert.equal(dup.credited, false);
  assert.equal(dup.nextWeek, null);

  // Switching to a brand-new squad on the same day STILL cannot grant a second credit
  const otherSquad = { id: 'sq_otherSquad99999', status: 'active', weeklyTarget: 6 };
  const switched = computeMissionCompletionTransition({
    uid: UID_A,
    todayKey,
    weekStartKey,
    existingDaily: first.daily,
    existingStats: first.nextStats,
    historyMap: { [todayKey]: 'completed' },
    squad: otherSquad,
    existingWeek: null,
    mission: { id: 'full-20', title: '20-Min Flow', durationMinutes: 20, totalSeconds: 1200 },
  });
  assert.equal(switched.credited, false);

  // Standalone 20-min mission also gives exact +1 equal value
  const twentyMin = computeMissionCompletionTransition({
    uid: UID_B,
    todayKey,
    weekStartKey,
    existingDaily: null,
    existingStats: createEmptyFitnessStats(UID_B),
    historyMap: {},
    squad,
    existingWeek: first.nextWeek,
    mission: { id: 'full-20', title: '20-Min Flow', durationMinutes: 20, totalSeconds: 1200 },
  });
  assert.equal(twentyMin.credited, true);
  assert.equal(twentyMin.nextWeek?.completedContributions, 2);
});

test('Phase 2C: rest day preserves streak, converts cleanly to completed, never double counts', () => {
  const history = {
    '2026-12-20': 'completed',
    '2026-12-21': 'completed',
    '2026-12-22': 'rest',
    '2026-12-23': 'completed',
  };
  const streak = computeStreakFromHistory(history, '2026-12-24');
  assert.equal(streak.currentStreak, 3); // rest day preserves continuity without incrementing
  assert.equal(streak.longestStreak, 3);

  // Missed 1 active day resets current streak while preserving longestStreak
  const broken = computeStreakFromHistory(
    {
      '2026-12-18': 'completed',
      '2026-12-19': 'completed',
      '2026-12-20': 'completed',
      '2026-12-21': 'completed',
    },
    '2026-12-24'
  );
  assert.equal(broken.currentStreak, 0);
  assert.equal(broken.longestStreak, 4);

  // Rest day converted later same day -> completed (+1 credit)
  const squad = { id: SQUAD_ID, status: 'active', weeklyTarget: 6 };
  const restDoc = {
    uid: UID_A,
    dateKey: '2026-12-24',
    weekStartKey: getWeekStartKey('2026-12-24'),
    status: 'rest',
    missionId: null,
    missionTitle: null,
    durationMinutes: 0,
    durationSec: 0,
    isComeback: false,
    squadId: null,
    squadCreditGranted: false,
    pulseSent: false,
    pulseId: null,
  };
  assert.equal(isValidDailyActivityPayload(restDoc, UID_A, '2026-12-24'), true);

  const converted = computeMissionCompletionTransition({
    uid: UID_A,
    todayKey: '2026-12-24',
    weekStartKey: restDoc.weekStartKey,
    existingDaily: restDoc,
    existingStats: { ...createEmptyFitnessStats(UID_A), currentStreak: 3, longestStreak: 3 },
    historyMap: { ...history, '2026-12-24': 'rest' },
    squad,
    existingWeek: null,
    mission: { id: 'q-5', title: 'Gentle Flow', durationMinutes: 5, totalSeconds: 300 },
  });
  assert.equal(converted.credited, true);
  assert.equal(converted.convertedFromRest, true);
  assert.equal(converted.nextStats?.currentStreak, 4);
  assert.equal(converted.nextWeek?.completedContributions, 1);
});

test('Phase 2C: comeback eligibility requires 2+ missed active days and ignores rest days', () => {
  // Brand new user with zero completions is not a comeback
  assert.equal(isComebackEligibleFromHistory({}, null, '2026-12-24'), false);

  // Only 1 missed active day -> not yet comeback
  assert.equal(
    isComebackEligibleFromHistory({ '2026-12-22': 'completed' }, '2026-12-22', '2026-12-24'),
    false
  );

  // 2 missed active days -> comeback eligible!
  assert.equal(
    countMissedActiveDays({ '2026-12-21': 'completed' }, '2026-12-21', '2026-12-24'),
    2
  );
  assert.equal(
    isComebackEligibleFromHistory({ '2026-12-21': 'completed' }, '2026-12-21', '2026-12-24'),
    true
  );

  // 2 gap days protected by rest -> NOT missed, NOT comeback
  assert.equal(
    isComebackEligibleFromHistory(
      { '2026-12-21': 'completed', '2026-12-22': 'rest', '2026-12-23': 'rest' },
      '2026-12-21',
      '2026-12-24'
    ),
    false
  );

  // Already completed today -> comeback banner hidden
  assert.equal(
    isComebackEligibleFromHistory(
      { '2026-12-20': 'completed', '2026-12-24': 'completed' },
      '2026-12-20',
      '2026-12-24'
    ),
    false
  );
});

test('Phase 2C: Monday IST rollover, month-end, year-end, and mid-week target policy', () => {
  assert.equal(isValidDateKey('2026-12-31'), true);
  assert.equal(isValidDateKey('2026-02-30'), false);

  // 2026-12-28 is Monday -> new week starts 2026-12-28 across year boundary
  assert.equal(getWeekStartKey('2026-12-27'), '2026-12-21'); // Sunday
  assert.equal(getWeekStartKey('2026-12-28'), '2026-12-28'); // Monday
  assert.equal(getWeekStartKey('2027-01-01'), '2026-12-28'); // Friday across year end
  assert.equal(formatLiveWeekLabel('2026-12-28'), 'Dec 28 – Jan 3');

  // Remaining days in week (Mon = 7, Sun = 1)
  assert.equal(getRemainingDaysInWeek('2026-12-28'), 7);
  assert.equal(getRemainingDaysInWeek('2026-12-31'), 4);
  assert.equal(getRemainingDaysInWeek('2027-01-03'), 1);

  // Achievable bounds for partial mid-week start
  const sunBounds = getWeeklyTargetBoundsForWeek(2, 1, true);
  assert.equal(sunBounds.achievableMax, 2);

  // Mid-week target change policy: 0 progress -> immediate, >0 progress -> next week
  const immediate = resolveTargetUpdatePolicy({ currentCompleted: 0, requestedTarget: 8, memberCount: 2 });
  assert.equal(immediate.mode, 'immediate');
  assert.equal(immediate.weekTarget, 8);

  const deferred = resolveTargetUpdatePolicy({ currentCompleted: 2, requestedTarget: 4, memberCount: 2 });
  assert.equal(deferred.mode, 'next-week');
  assert.equal(deferred.pendingNextWeekTarget, 4);
  assert.equal(deferred.weekTarget, null);
});

test('Phase 2C: single trophy unlock and persistent badge evaluation', () => {
  const squad = { id: SQUAD_ID, status: 'active', weeklyTarget: 2 };
  const weekStartKey = getWeekStartKey('2026-12-24');

  const hit = computeMissionCompletionTransition({
    uid: UID_A,
    todayKey: '2026-12-24',
    weekStartKey,
    existingDaily: null,
    existingStats: createEmptyFitnessStats(UID_A),
    historyMap: {},
    squad,
    existingWeek: { completedContributions: 1, target: 2, trophyUnlocked: false, pendingNextWeekTarget: null },
    mission: { id: 'cs', title: 'Comeback Spark', durationMinutes: 1.5, totalSeconds: 90 },
    isComeback: true,
  });

  assert.equal(hit.trophyUnlockedNow, true);
  assert.equal(hit.nextWeek?.trophyUnlocked, true);
  assert.ok(hit.nextStats?.unlockedBadgeIds.includes('squad-champion'));
  assert.ok(hit.nextStats?.unlockedBadgeIds.includes('comeback-champion'));
  assert.ok(hit.nextStats?.unlockedBadgeIds.includes('first-step'));

  // Subsequent mission after trophy already unlocked does NOT unlock a second trophy
  const afterTrophy = computeMissionCompletionTransition({
    uid: UID_B,
    todayKey: '2026-12-24',
    weekStartKey,
    existingDaily: null,
    existingStats: createEmptyFitnessStats(UID_B),
    historyMap: {},
    squad,
    existingWeek: hit.nextWeek,
    mission: { id: 'm5', title: 'Quiet Flow', durationMinutes: 5, totalSeconds: 300 },
  });
  assert.equal(afterTrophy.trophyUnlockedNow, false);
  assert.equal(afterTrophy.nextStats?.historicalWeeksWon, 0);

  // Badges persist & never duplicate
  const merged = evaluateLiveBadges(
    {
      totalCompletedMissions: 10,
      pulsesSent: 1,
      currentStreak: 0,
      longestStreak: 7,
      comebacks: 1,
      historicalWeeksWon: 1,
      unlockedBadgeIds: ['first-step', 'first-step'],
    },
    true
  );
  assert.equal(new Set(merged).size, 5);
  assert.equal(merged.length, 5);
});

test('Phase 2C: pulse eligibility, duplicate prevention, self-pulse, removed member, and 24h TTL', () => {
  const members = [
    { uid: UID_A, nickname: 'Aarav', role: 'owner' },
    { uid: UID_B, nickname: 'Diya', role: 'member' },
  ];
  const validDaily = {
    status: 'completed',
    squadCreditGranted: true,
    squadId: SQUAD_ID,
    pulseSent: false,
  };

  assert.equal(
    canSendLivePulse({ senderUid: UID_A, squadId: SQUAD_ID, dailyDoc: validDaily, recipientUid: UID_B, members }).allowed,
    true
  );
  assert.equal(
    canSendLivePulse({ senderUid: UID_A, squadId: SQUAD_ID, dailyDoc: null, recipientUid: UID_B, members }).allowed,
    false
  );
  assert.equal(
    canSendLivePulse({ senderUid: UID_A, squadId: SQUAD_ID, dailyDoc: { ...validDaily, pulseSent: true }, recipientUid: UID_B, members }).allowed,
    false
  );
  assert.equal(
    canSendLivePulse({ senderUid: UID_A, squadId: SQUAD_ID, dailyDoc: validDaily, recipientUid: UID_A, members }).allowed,
    false
  );
  assert.equal(
    canSendLivePulse({ senderUid: UID_A, squadId: SQUAD_ID, dailyDoc: validDaily, recipientUid: 'outsider999', members }).allowed,
    false
  );
  assert.equal(
    canSendLivePulse({ senderUid: 'removedUser', squadId: SQUAD_ID, dailyDoc: validDaily, recipientUid: UID_B, members }).allowed,
    false
  );

  // 24h TTL expiration
  const now = 1_700_000_000_000;
  assert.equal(isPulseExpired(now - PULSE_TTL_MS + 1000, now), false);
  assert.equal(isPulseExpired(now - PULSE_TTL_MS, now), true);

  // Payload validation enforces preset supportive notes & no self-pulse
  const msg = PRESET_PULSE_MESSAGES[0];
  assert.equal(
    isValidPulsePayload(
      {
        id: `${UID_A}_2026-12-24`,
        squadId: SQUAD_ID,
        senderUid: UID_A,
        senderNickname: 'Aarav',
        senderAvatarId: 'lime-pulse',
        recipientUid: UID_B,
        recipientNickname: 'Diya',
        recipientAvatarId: 'moss-glow',
        messageId: msg.id,
        messageText: msg.text,
        dateKey: '2026-12-24',
        status: 'sent',
      },
      SQUAD_ID
    ),
    true
  );
  assert.equal(
    isValidPulsePayload(
      {
        id: `${UID_A}_2026-12-24`,
        squadId: SQUAD_ID,
        senderUid: UID_A,
        senderNickname: 'Aarav',
        senderAvatarId: 'lime-pulse',
        recipientUid: UID_B,
        recipientNickname: 'Diya',
        recipientAvatarId: 'moss-glow',
        messageId: msg.id,
        messageText: 'Custom freeform text!',
        dateKey: '2026-12-24',
        status: 'sent',
      },
      SQUAD_ID
    ),
    false
  );

  assert.equal(
    isValidActivityEventPayload(
      {
        squadId: SQUAD_ID,
        type: 'mission',
        actorUid: UID_A,
        summary: 'Aarav completed Quiet Room Reset (+1).',
      },
      SQUAD_ID
    ),
    true
  );
});
