import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SQUAD_MEMBERS } from '../constants/designTokens.js';
import { createInitialDemoState } from '../data/demoData.js';
import { EXERCISE_LIBRARY } from '../data/exerciseLibrary.js';
import { squadService } from '../services/squadService.js';
import { getKolkataDateKey, getWeekStartKey } from './dateUtils.js';
import { buildPersonalizedMission } from './missionEngine.js';
import {
  applyMissionCompletion,
  applyPassPulse,
  applyRestDay,
  calculateBatteryPercentage,
  canSendPulse,
  shouldShowComebackSpark,
  syncCalendarBoundaries,
} from './squadLogic.js';

const quietIds = new Set(
  EXERCISE_LIBRARY.filter((e) => e.quiet && e.noJumping && e.noEquipment && e.compactSpace).map((e) => e.name)
);

test('battery percentage formula caps cleanly at 100% and rejects negatives', () => {
  assert.equal(calculateBatteryPercentage(9, 12), 75);
  assert.equal(calculateBatteryPercentage(10, 12), 83);
  assert.equal(calculateBatteryPercentage(15, 12), 100);
  assert.equal(calculateBatteryPercentage(-5, 12), 0);
  assert.equal(calculateBatteryPercentage(5, 0), 100);
});

test('Asia/Kolkata handles UTC midnight, month-end, and year-end transitions', () => {
  // 2026-12-24 20:00 UTC -> 2026-12-25 01:30 IST
  assert.equal(getKolkataDateKey(new Date('2026-12-24T20:00:00Z')), '2026-12-25');
  // Year-end rollover: 2026-12-31 19:00 UTC -> 2027-01-01 00:30 IST
  assert.equal(getKolkataDateKey(new Date('2026-12-31T19:00:00Z')), '2027-01-01');
  // Month-end rollover: 2027-02-28 20:00 UTC -> 2027-03-01 01:30 IST
  assert.equal(getKolkataDateKey(new Date('2027-02-28T20:00:00Z')), '2027-03-01');
});

test('weekly periods start on Monday across month and year transitions', () => {
  assert.equal(getWeekStartKey('2026-12-27'), '2026-12-21');
  assert.equal(getWeekStartKey('2026-12-28'), '2026-12-28');
  // Friday 2027-01-01 belongs to week starting Monday 2026-12-28
  assert.equal(getWeekStartKey('2027-01-01'), '2026-12-28');
  // Monday 2027-01-04 starts the next week
  assert.equal(getWeekStartKey('2027-01-04'), '2027-01-04');
});

test('parameterized: all 288 combinations of duration, energy, location, experience, and hostelMode', () => {
  const durations = [2, 5, 10, 20];
  const energies = ['low', 'normal', 'high'];
  const locations = ['hostel', 'home', 'gym', 'outdoors'];
  const experiences = ['beginner', 'intermediate', 'experienced'];
  const hostelModes = [true, false];

  let count = 0;
  for (const durationMinutes of durations) {
    for (const energy of energies) {
      for (const location of locations) {
        for (const experience of experiences) {
          for (const hostelMode of hostelModes) {
            const mission = buildPersonalizedMission({
              durationMinutes,
              energy,
              location,
              experience,
              hostelMode,
            });
            count += 1;

            assert.ok(mission.steps.length >= 2, `Expected >=2 steps for ${mission.id}`);
            assert.equal(
              mission.totalSeconds,
              durationMinutes * 60,
              `Duration mismatch for ${durationMinutes}m/${energy}/${location}/${experience}/hostel=${hostelMode}: got ${mission.totalSeconds}s`
            );

            // No duplicate consecutive exercises
            for (let i = 1; i < mission.steps.length; i += 1) {
              assert.notEqual(mission.steps[i].name, mission.steps[i - 1].name);
            }

            // Hostel mode strictly includes only quiet, zero-jump, compact, no-equipment activities
            if (hostelMode) {
              for (const step of mission.steps) {
                assert.ok(quietIds.has(step.name), `Non-hostel step leaked: ${step.name}`);
              }
            }
          }
        }
      }
    }
  }
  assert.equal(count, 288);
});

test('equal daily contribution prevents duplicate credit on same day', () => {
  const now = new Date('2026-12-24T12:00:00Z');
  const initial = createInitialDemoState(now);
  assert.equal(initial.squad.weeklyContributions, 9);

  const first = applyMissionCompletion(initial, initial.currentMission, now);
  assert.equal(first.credited, true);
  assert.equal(first.state.squad.weeklyContributions, 10);
  assert.equal(first.state.user.personalStreak, 5);

  const duplicate = applyMissionCompletion(first.state, initial.currentMission, now);
  assert.equal(duplicate.credited, false);
  assert.equal(duplicate.state.squad.weeklyContributions, 10);
});

test('rest day preserves streak without adding points and rejects duplicate rest day', () => {
  const now = new Date('2026-12-24T12:00:00Z');
  const initial = createInitialDemoState(now);
  const res = applyRestDay(initial, now);
  assert.equal(res.applied, true);
  assert.equal(res.state.user.personalStreak, initial.user.personalStreak);
  assert.equal(res.state.squad.weeklyContributions, initial.squad.weeklyContributions);
  assert.equal(res.state.dailyLog.restDayTaken, true);

  const repeat = applyRestDay(res.state, now);
  assert.equal(repeat.applied, false);
  assert.equal(repeat.state.user.personalStreak, initial.user.personalStreak);
});

test('Pass the Pulse enforces mission credit, self-block, outside-squad block, and once-per-day cap', () => {
  const now = new Date('2026-12-24T12:00:00Z');
  const initial = createInitialDemoState(now);

  assert.equal(canSendPulse(initial, 'member-riya').allowed, false);
  const completed = applyMissionCompletion(initial, initial.currentMission, now).state;
  assert.equal(canSendPulse(completed, completed.user.id).allowed, false);
  assert.equal(canSendPulse(completed, 'stranger-id').allowed, false);
  assert.equal(canSendPulse(completed, 'member-riya').allowed, true);

  const pulsed = applyPassPulse(completed, 'member-riya', 'Keep it up!');
  assert.equal(pulsed.sent, true);
  assert.equal(canSendPulse(pulsed.state, 'member-kabir').allowed, false);
});

test('Comeback Spark triggers after 2+ missed active days or demo flag', () => {
  const initial = createInitialDemoState(new Date('2026-12-24T12:00:00Z'));
  const staleState = {
    ...initial,
    user: { ...initial.user, lastActiveDateKey: '2026-12-20' },
  };
  assert.equal(shouldShowComebackSpark(staleState, '2026-12-24'), true);

  const demoFlagState = {
    ...initial,
    comebackDemoActive: true,
    user: { ...initial.user, lastActiveDateKey: '2026-12-23' },
  };
  assert.equal(shouldShowComebackSpark(demoFlagState, '2026-12-24'), true);
});

test('squad service enforces valid codes, duplicate membership, whitespace names, size limits, and owner permissions', () => {
  const now = new Date('2026-12-24T12:00:00Z');
  const initial = createInitialDemoState(now);

  // Whitespace-only or 1-char squad name rejected
  assert.throws(() => squadService.createLocalSquad(initial, { name: '   ', weeklyTarget: 8 }));
  assert.throws(() => squadService.createLocalSquad(initial, { name: 'A', weeklyTarget: 8 }));

  // Invalid invite code rejected
  assert.throws(() => squadService.joinLocalSquad(initial, 'XXXX'));
  assert.throws(() => squadService.joinLocalSquad(initial, ''));

  // Duplicate membership rejected
  assert.throws(() => squadService.joinLocalSquad(initial, 'HW-2026'));

  // Non-owner cannot edit Hostel Warriors settings
  assert.throws(() => squadService.updateSquadSettings(initial, { name: 'Renamed', weeklyTarget: 10 }));

  // Complete a mission, then join another demo squad -> personal streak & badges & daily credit preserved
  const afterMission = applyMissionCompletion(initial, initial.currentMission, now).state;
  const joined = squadService.joinLocalSquad(afterMission, 'MORNING7');
  assert.equal(joined.squad.name, 'Early Risers Lab');
  assert.equal(joined.user.personalStreak, afterMission.user.personalStreak);
  assert.equal(joined.dailyLog.missionCredited, true);
  assert.ok(joined.squad.members.length >= 2 && joined.squad.members.length <= MAX_SQUAD_MEMBERS);

  // Cannot re-earn daily credit after switching squads
  const retryCredit = applyMissionCompletion(joined, joined.currentMission, now);
  assert.equal(retryCredit.credited, false);

  // Creating own squad grants Squad Lead permissions
  const created = squadService.createLocalSquad(joined, { name: 'Night Movers', weeklyTarget: 6 });
  assert.equal(created.squad.members[0].role, 'Squad Lead');
  const edited = squadService.updateSquadSettings(created, { name: 'Night Crew', weeklyTarget: 4 });
  assert.equal(edited.squad.name, 'Night Crew');
});

test('weekly trophy unlocks only once per squad-week even if target is adjusted', () => {
  const now = new Date('2026-12-24T12:00:00Z');
  const initial = createInitialDemoState(now);
  const created = squadService.createLocalSquad(initial, { name: 'Trophy Test', weeklyTarget: 4 });
  // Set contributions to 3 so completing 1 mission hits 4/4 (100%)
  const almostFull = {
    ...created,
    squad: { ...created.squad, weeklyContributions: 3 },
  };
  const baseWins = almostFull.user.historicalWeeksWon;
  const won = applyMissionCompletion(almostFull, almostFull.currentMission, now).state;
  assert.equal(won.user.historicalWeeksWon, baseWins + 1);

  // Adjust weekly target up and back down — trophy must NOT increment again
  const raised = squadService.updateSquadSettings(won, { name: 'Trophy Test', weeklyTarget: 10 });
  const lowered = squadService.updateSquadSettings(raised, { name: 'Trophy Test', weeklyTarget: 4 });
  assert.equal(lowered.user.historicalWeeksWon, baseWins + 1);

  // Weekly reset preserves unlocked badges and does NOT double-count trophy
  const nextMonday = new Date('2026-12-28T12:00:00Z');
  const reset = syncCalendarBoundaries(lowered, nextMonday);
  assert.equal(reset.squad.weeklyContributions, 0);
  assert.equal(reset.user.historicalWeeksWon, baseWins + 1);
  assert.ok(reset.user.unlockedBadgeIds.includes('squad-champion'));
});

test('syncCalendarBoundaries sanitizes malformed negative counters', () => {
  const now = new Date('2026-12-24T12:00:00Z');
  const broken = createInitialDemoState(now);
  broken.user.personalStreak = -3;
  broken.squad.weeklyContributions = -10;
  const clean = syncCalendarBoundaries(broken, now);
  assert.equal(clean.user.personalStreak, 0);
  assert.equal(clean.squad.weeklyContributions, 0);
});
