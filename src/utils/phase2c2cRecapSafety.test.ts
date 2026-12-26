import assert from 'node:assert/strict';
import test from 'node:test';
import { BEGINNER_SAFETY_GUIDANCE, EXERCISE_LIBRARY } from '../data/exerciseLibrary.js';
import { buildPersonalizedMission, getSafeEligibleExercises } from './missionEngine.js';
import { buildWeeklyRecapShareData, shareWeeklyRecapText } from './recapShare.js';

// ---------- 1. Shareable Weekly Recap Formatting & Privacy ----------

test('buildWeeklyRecapShareData formats Live Squad recap with trophy and excludes sensitive identifiers', () => {
  const data = buildWeeklyRecapShareData({
    mode: 'live',
    weekLabel: 'Dec 21 – Dec 27',
    squadName: 'Morning Movers',
    weekCompleted: 12,
    weekTarget: 12,
    batteryPercentage: 100,
    trophyUnlocked: true,
    currentStreak: 5,
    completedThisWeek: 4,
    restThisWeek: 1,
    badgesUnlockedCount: 3,
    totalBadges: 5,
    // Extra untrusted fields must never appear in output
    uid: 'secret_uid_12345',
    email: 'private@example.com',
    inviteCode: 'JOIN99',
    privateNote: 'knee felt tight',
  } as Record<string, unknown>);

  assert.equal(data.isDemo, false);
  assert.equal(data.hasSquad, true);
  assert.equal(data.isSolo, false);
  assert.equal(data.trophyUnlocked, true);
  assert.match(data.title, /Morning Movers/);
  assert.match(data.shareText, /REPTRIBE Weekly Recap · Dec 21 – Dec 27/);
  assert.match(data.shareText, /12\/12 squad missions \(100%\) — Trophy unlocked!/);
  assert.match(data.shareText, /4 active days · 1 protected rest day/);
  assert.match(data.shareText, /Personal streak: 5 days · Badges: 3\/5/);
  assert.doesNotMatch(data.shareText, /secret_uid_12345|private@example\.com|JOIN99|knee felt tight/i);
  assert.doesNotMatch(data.shareText, /\(Demo\)/);
});

test('buildWeeklyRecapShareData formats Live Solo and zero-day weeks cleanly', () => {
  const solo = buildWeeklyRecapShareData({
    mode: 'live',
    weekLabel: 'Dec 21 – Dec 27',
    squadName: null,
    weekCompleted: 0,
    weekTarget: 0,
    batteryPercentage: 0,
    trophyUnlocked: false,
    currentStreak: 0,
    completedThisWeek: 0,
    restThisWeek: 0,
    badgesUnlockedCount: 0,
    totalBadges: 5,
  });

  assert.equal(solo.isSolo, true);
  assert.equal(solo.hasSquad, false);
  assert.equal(solo.title, 'REPTRIBE Weekly Recap');
  assert.match(solo.shareText, /Solo week: 0 active days · 0 protected rest days/);
  assert.match(solo.shareText, /Personal streak: 0 days · Badges: 0\/5/);
  assert.doesNotMatch(solo.shareText, /squad missions/i);
});

test('buildWeeklyRecapShareData marks Demo Mode clearly and clamps invalid negative values', () => {
  const demo = buildWeeklyRecapShareData({
    mode: 'demo',
    weekLabel: 'Demo Week',
    squadName: 'Hostel Squad',
    weekCompleted: -4,
    weekTarget: 12,
    batteryPercentage: 145,
    trophyUnlocked: false,
    currentStreak: 1,
    completedThisWeek: 1,
    restThisWeek: 2,
    badgesUnlockedCount: 2,
    totalBadges: 5,
  });

  assert.equal(demo.isDemo, true);
  assert.equal(demo.weekCompleted, 0);
  assert.equal(demo.batteryPercentage, 100);
  assert.match(demo.shareText, /\(Demo\)/);
  assert.match(demo.shareText, /Personal streak: 1 day/);
  assert.match(demo.shareText, /1 active day · 2 protected rest days/);
});

// ---------- 2. Web Share API & Clipboard Fallback ----------

test('shareWeeklyRecapText uses Web Share API when available and reports cancelled on AbortError', async () => {
  let received: { title?: string; text?: string } | null = null;
  const okRes = await shareWeeklyRecapText({
    title: 'Recap Title',
    text: 'Hello recap',
    nav: {
      share: async (payload: { title?: string; text?: string }) => {
        received = payload;
      },
    } as unknown as Navigator,
    doc: null,
  });
  assert.deepEqual(okRes, { ok: true, method: 'share' });
  assert.deepEqual(received, { title: 'Recap Title', text: 'Hello recap' });

  const abortRes = await shareWeeklyRecapText({
    title: 'Recap Title',
    text: 'Hello recap',
    nav: {
      share: async () => {
        const err = new Error('User cancelled');
        err.name = 'AbortError';
        throw err;
      },
      clipboard: {
        writeText: async () => {
          throw new Error('Should not fall back on user cancel');
        },
      },
    } as unknown as Navigator,
    doc: null,
  });
  assert.deepEqual(abortRes, { ok: false, method: 'cancelled' });
});

test('shareWeeklyRecapText falls back to Clipboard API, then execCommand, then unavailable', async () => {
  let copiedText = '';
  const clipRes = await shareWeeklyRecapText({
    title: 'Recap',
    text: 'Copied via clipboard API',
    nav: {
      share: async () => {
        throw new Error('Blocked in iframe');
      },
      clipboard: {
        writeText: async (txt: string) => {
          copiedText = txt;
        },
      },
    } as unknown as Navigator,
    doc: null,
  });
  assert.deepEqual(clipRes, { ok: true, method: 'clipboard' });
  assert.equal(copiedText, 'Copied via clipboard API');

  let appended = false;
  let removed = false;
  let selected = false;
  const mockDoc = {
    createElement: () => ({
      value: '',
      style: {} as Record<string, string>,
      setAttribute() {},
      select() {
        selected = true;
      },
    }),
    body: {
      appendChild() {
        appended = true;
      },
      removeChild() {
        removed = true;
      },
    },
    execCommand: (cmd: string) => cmd === 'copy',
  } as unknown as Document;

  const execRes = await shareWeeklyRecapText({
    title: 'Recap',
    text: 'Copied via execCommand',
    preferClipboardOnly: true,
    nav: {
      clipboard: {
        writeText: async () => {
          throw new Error('Permission denied');
        },
      },
    } as unknown as Navigator,
    doc: mockDoc,
  });
  assert.deepEqual(execRes, { ok: true, method: 'fallback' });
  assert.equal(appended, true);
  assert.equal(removed, true);
  assert.equal(selected, true);

  const unavailableRes = await shareWeeklyRecapText({
    title: 'Recap',
    text: 'Cannot copy',
    nav: {} as Navigator,
    doc: null,
  });
  assert.deepEqual(unavailableRes, { ok: false, method: 'unavailable' });

  const emptyRes = await shareWeeklyRecapText({ title: 'Recap', text: '   ', nav: null, doc: null });
  assert.deepEqual(emptyRes, { ok: false, method: 'unavailable' });
});

// ---------- 3. Beginner Exercise Safety & Mission Selection ----------

test('EXERCISE_LIBRARY equips every exercise with impactLevel and non-empty safetyCue', () => {
  assert.ok(EXERCISE_LIBRARY.length > 0);
  for (const ex of EXERCISE_LIBRARY) {
    assert.ok(ex.impactLevel === 'low' || ex.impactLevel === 'moderate', `invalid impactLevel for ${ex.id}`);
    assert.equal(typeof ex.safetyCue, 'string', `missing safetyCue for ${ex.id}`);
    assert.ok(ex.safetyCue.trim().length >= 10, `too short safetyCue for ${ex.id}`);
  }
});

test('Beginner missions exclude moderate-impact, jumping, and non-beginner moves across ALL locations and energy levels', () => {
  const locations = ['hostel', 'home', 'gym', 'outdoors'] as const;
  const energies = ['low', 'normal', 'high'] as const;
  const durations = [2, 5, 10, 20] as const;

  for (const location of locations) {
    for (const energy of energies) {
      for (const hostelMode of [false, true]) {
        const eligible = getSafeEligibleExercises({ location, energy, experience: 'beginner', hostelMode });
        assert.ok(eligible.length >= 2, `Expected >=2 safe exercises for ${location}/${energy}/hostel=${hostelMode}`);
        for (const ex of eligible) {
          assert.ok(ex.levels.includes('beginner'), `${ex.id} is not beginner-rated`);
          assert.equal(ex.noJumping, true, `${ex.id} involves jumping`);
          assert.equal(ex.noEquipment, true, `${ex.id} requires equipment`);
          assert.notEqual(ex.impactLevel, 'moderate', `${ex.id} is moderate impact`);
          if (hostelMode) {
            assert.equal(ex.quiet, true, `${ex.id} is not quiet in hostel mode`);
            assert.equal(ex.compactSpace, true, `${ex.id} is not compact in hostel mode`);
          }
        }
      }

      for (const durationMinutes of durations) {
        const mission = buildPersonalizedMission({
          durationMinutes,
          energy,
          location,
          experience: 'beginner',
          hostelMode: false,
        });
        assert.equal(mission.isLowImpact, true);
        assert.equal(mission.safetyGuidance, BEGINNER_SAFETY_GUIDANCE);
        assert.equal(mission.totalSeconds, durationMinutes * 60);
        assert.ok(mission.steps.length > 0);
        for (const step of mission.steps) {
          assert.notEqual(step.impactLevel, 'moderate', `Moderate step leaked: ${step.name}`);
          assert.ok(typeof step.safetyCue === 'string' && step.safetyCue.length > 0);
        }
      }
    }
  }
});

test('Low-energy missions exclude jumping and moderate-impact exercises even for experienced users', () => {
  for (const experience of ['beginner', 'intermediate', 'experienced'] as const) {
    for (const location of ['hostel', 'home', 'gym', 'outdoors'] as const) {
      const eligible = getSafeEligibleExercises({ location, energy: 'low', experience, hostelMode: false });
      assert.ok(eligible.length >= 2);
      for (const ex of eligible) {
        assert.equal(ex.noJumping, true, `${ex.id} should not jump on low energy`);
        assert.notEqual(ex.impactLevel, 'moderate', `${ex.id} should be low impact on low energy`);
      }
    }
  }
});

test('Hostel mode strictly restricts to quiet, zero-jump, compact, no-equipment exercises and honors location when safe', () => {
  const hostelMoves = getSafeEligibleExercises({
    location: 'hostel',
    energy: 'high',
    experience: 'experienced',
    hostelMode: true,
  });
  for (const ex of hostelMoves) {
    assert.equal(ex.quiet, true);
    assert.equal(ex.noJumping, true);
    assert.equal(ex.compactSpace, true);
    assert.equal(ex.noEquipment, true);
    assert.ok(ex.locations.includes('hostel'));
  }

  // Outdoor-only moves must not leak into indoor home beginner missions
  const homeBeginner = getSafeEligibleExercises({
    location: 'home',
    energy: 'normal',
    experience: 'beginner',
    hostelMode: false,
  });
  for (const ex of homeBeginner) {
    assert.ok(ex.locations.includes('home'), `Unexpected non-home exercise: ${ex.id}`);
  }
});
