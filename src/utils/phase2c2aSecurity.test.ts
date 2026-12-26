import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTrophyClaimId,
  computeMissionCompletionTransition,
  computeStreakFromHistory,
  computeTrophyClaimTransition,
  createEmptyFitnessStats,
  findEligibleTrophyClaims,
  isComebackEligibleFromHistory,
  isDateInWeek,
  isValidClaimedTrophyPayload,
  PRESET_PULSE_MESSAGES,
} from './liveFitnessLogic.js';
import { getWeekStartKey, shiftDateKey } from './dateUtils.js';

const UID_A = 'guestUserAlpha123';
const UID_B = 'guestUserBeta456';
const UID_C = 'guestUserGamma789';
const SQUAD_1 = 'sq_phase2c2aSquad01';
const SQUAD_2 = 'sq_phase2c2aSquad02';
const NOW = 1_798_171_200_000; // server request.time stand-in

/**
 * Deterministic in-memory mirror of Phase 2C.2A candidate firestore.rules invariants.
 * Used strictly for local unit verification of cross-document transaction checks and
 * rule-access call budgets; live Firestore verification stays PENDING until approved deployment.
 */
function createRulesHarness(initialDocs: Record<string, any> = {}, todayKey = '2026-12-25') {
  const store = new Map<string, any>(Object.entries(initialDocs));
  const weekStartKey = getWeekStartKey(todayKey);
  const y1 = shiftDateKey(todayKey, -1);
  const y2 = shiftDateKey(todayKey, -2);
  const y3 = shiftDateKey(todayKey, -3);

  function executeBatch(
    authUid: string | null,
    writes: Array<{ path: string; data: any | null }>
  ): { ok: boolean; error?: string; uniquePathStageReads: number; uniquePaths: number } {
    if (!authUid) return { ok: false, error: 'UNAUTHENTICATED', uniquePathStageReads: 0, uniquePaths: 0 };

    const after = new Map(store);
    const seenPathStage = new Set<string>();
    const seenPath = new Set<string>();

    const track = (stage: 'before' | 'after', path: string) => {
      seenPathStage.add(`${stage}:${path}`);
      seenPath.add(path);
    };

    const getBefore = (p: string) => {
      track('before', p);
      return store.get(p);
    };
    const existsBefore = (p: string) => {
      track('before', p);
      return store.has(p);
    };
    const getAfter = (p: string) => {
      track('after', p);
      return after.get(p);
    };
    const existsAfter = (p: string) => {
      track('after', p);
      return after.has(p);
    };

    // Apply proposed batch to post-state map
    for (const w of writes) {
      if (w.data === null) after.delete(w.path);
      else after.set(w.path, w.data);
    }

    const deny = (error: string) => ({
      ok: false,
      error,
      uniquePathStageReads: seenPathStage.size,
      uniquePaths: seenPath.size,
    });

    const isSquadMember = (sq: string) => existsBefore(`squads/${sq}/members/${authUid}`);

    const isEligibleComeback = (uid: string, totalCompleted: number, lastCompletedKey: string | null) => {
      if (totalCompleted < 1 || !lastCompletedKey || lastCompletedKey > y3) return false;
      const e1 = existsBefore(`users/${uid}/dailyActivity/${y1}`);
      const e2 = existsBefore(`users/${uid}/dailyActivity/${y2}`);
      if (lastCompletedKey === y3) return !e1 && !e2;
      return !(e1 && e2);
    };

    const isStreakContinuityValid = (uid: string) => {
      const p = `users/${uid}/dailyActivity/${y1}`;
      if (!existsBefore(p)) return false;
      const st = getBefore(p)?.status;
      return st === 'completed' || st === 'rest';
    };

    const isValidPulseAck = (uid: string, sq: any, pid: any) => {
      if (typeof sq !== 'string' || typeof pid !== 'string') return false;
      if (!isSquadMember(sq)) return false;
      const p = `squads/${sq}/pulses/${pid}`;
      if (!existsBefore(p)) return false;
      const pb = getBefore(p);
      const pa = getAfter(p);
      return (
        pb.squadId === sq &&
        pb.recipientUid === uid &&
        pb.status === 'sent' &&
        NOW < pb.expiresAt &&
        pa?.status === 'acknowledged' &&
        pa?.acknowledgedAt === NOW
      );
    };

    const isValidClaimLink = (uid: string, cid: any) => {
      if (typeof cid !== 'string' || !cid) return false;
      const p = `users/${uid}/claimedTrophies/${cid}`;
      if (existsBefore(p)) return false;
      const ca = getAfter(p);
      return ca?.uid === uid && ca?.claimId === cid && ca?.claimedAt === NOW;
    };

    for (const w of writes) {
      const { path, data } = w;
      const prev = store.get(path);
      const parts = path.split('/');

      // Closed squad read/write block
      if (parts[0] === 'squads' && parts.length === 2 && data === null) {
        return deny('PERMISSION_DENIED: squad delete forbidden');
      }

      // Activity events
      if (parts[0] === 'squads' && parts[2] === 'activity' && parts.length === 4) {
        const sq = parts[1];
        const eventId = parts[3];
        if (prev !== undefined || data === null) return deny('PERMISSION_DENIED: activity immutable');
        if (data.actorUid !== authUid || data.squadId !== sq || data.createdAt !== NOW) {
          return deny('PERMISSION_DENIED: activity identity/timestamp mismatch');
        }

        if (data.type === 'mission' || data.type === 'comeback') {
          const cid = `${authUid}_${todayKey}`;
          const cPath = `squads/${sq}/weeks/${weekStartKey}/credits/${cid}`;
          if (!isSquadMember(sq) || eventId !== `mission_${authUid}_${todayKey}` || data.targetNickname !== null) {
            return deny('PERMISSION_DENIED: invalid mission activity metadata');
          }
          if (existsBefore(cPath)) return deny('PERMISSION_DENIED: historical credit reused');
          const ca = getAfter(cPath);
          if (
            !ca ||
            ca.uid !== authUid ||
            ca.squadId !== sq ||
            ca.dateKey !== todayKey ||
            ca.weekStartKey !== weekStartKey ||
            ca.creditedAt !== NOW ||
            ca.isComeback !== (data.type === 'comeback')
          ) {
            return deny('PERMISSION_DENIED: missing matching credit');
          }
        } else if (data.type === 'pulse') {
          const pid = `${authUid}_${todayKey}`;
          const pPath = `squads/${sq}/pulses/${pid}`;
          if (!isSquadMember(sq) || eventId !== `pulse_${authUid}_${todayKey}`) {
            return deny('PERMISSION_DENIED: invalid pulse activity metadata');
          }
          if (existsBefore(pPath)) return deny('PERMISSION_DENIED: historical pulse reused');
          const pa = getAfter(pPath);
          if (
            !pa ||
            pa.senderUid !== authUid ||
            pa.squadId !== sq ||
            pa.dateKey !== todayKey ||
            pa.createdAt !== NOW ||
            pa.senderNickname !== data.actorNickname ||
            pa.recipientNickname !== data.targetNickname
          ) {
            return deny('PERMISSION_DENIED: missing matching pulse');
          }
        } else if (data.type === 'trophy') {
          const wPath = `squads/${sq}/weeks/${weekStartKey}`;
          const cPath = `squads/${sq}/weeks/${weekStartKey}/credits/${authUid}_${todayKey}`;
          if (!isSquadMember(sq) || eventId !== `trophy_${weekStartKey}` || data.targetNickname !== null) {
            return deny('PERMISSION_DENIED: invalid trophy activity metadata');
          }
          const wb = existsBefore(wPath) ? getBefore(wPath) : null;
          const wa = getAfter(wPath);
          if ((wb && wb.trophyUnlocked === true) || !wa || wa.trophyUnlocked !== true || wa.trophyUnlockedAt !== NOW) {
            return deny('PERMISSION_DENIED: week did not transition to unlocked');
          }
          if (existsBefore(cPath) || getAfter(cPath)?.creditedAt !== NOW) {
            return deny('PERMISSION_DENIED: missing fresh credit for trophy event');
          }
        } else if (data.type === 'join') {
          const mPath = `squads/${sq}/members/${authUid}`;
          if (!new RegExp(`^join_${authUid}_[0-9]{10,16}$`).test(eventId) || data.targetNickname !== null) {
            return deny('PERMISSION_DENIED: invalid join event ID');
          }
          if (existsBefore(mPath) || !existsAfter(mPath) || getAfter(mPath)?.joinedAt !== NOW) {
            return deny('PERMISSION_DENIED: missing fresh member doc');
          }
        } else {
          return deny('PERMISSION_DENIED: unknown activity type');
        }
        continue;
      }

      // Claimed trophies
      if (parts[0] === 'users' && parts[2] === 'claimedTrophies' && parts.length === 4) {
        const userId = parts[1];
        const claimId = parts[3];
        if (userId !== authUid) return deny('PERMISSION_DENIED: cross-user trophy claim');
        if (prev !== undefined || data === null) return deny('PERMISSION_DENIED: claim immutable or duplicate');
        if (!isValidClaimedTrophyPayload(data, userId, claimId) || data.claimedAt !== NOW) {
          return deny('PERMISSION_DENIED: invalid claim payload');
        }
        if (!isSquadMember(data.squadId)) return deny('PERMISSION_DENIED: not a squad member');
        const wa = getAfter(`squads/${data.squadId}/weeks/${data.weekStartKey}`);
        if (!wa || wa.squadId !== data.squadId || wa.weekStartKey !== data.weekStartKey || wa.trophyUnlocked !== true) {
          return deny('PERMISSION_DENIED: week not unlocked');
        }
        const ca = getAfter(`squads/${data.squadId}/weeks/${data.weekStartKey}/credits/${userId}_${data.proofDateKey}`);
        if (!ca || ca.uid !== userId || ca.squadId !== data.squadId || ca.weekStartKey !== data.weekStartKey || ca.dateKey !== data.proofDateKey) {
          return deny('PERMISSION_DENIED: missing matching credit proof');
        }
        const statsPath = `users/${userId}/fitnessStats/summary`;
        const expectedWins = existsBefore(statsPath) ? getBefore(statsPath).historicalWeeksWon + 1 : 1;
        const sa = getAfter(statsPath);
        if (
          !sa ||
          sa.historicalWeeksWon !== expectedWins ||
          sa.lastClaimId !== claimId ||
          !sa.unlockedBadgeIds.includes('squad-champion') ||
          sa.updatedAt !== NOW
        ) {
          return deny('PERMISSION_DENIED: stats not atomically synced with claim');
        }
        continue;
      }

      // Personal fitnessStats/summary
      if (parts[0] === 'users' && parts[2] === 'fitnessStats' && parts[3] === 'summary') {
        const userId = parts[1];
        if (userId !== authUid || !data) return deny('PERMISSION_DENIED: cross-user or delete stats');
        if (data.updatedAt !== NOW) return deny('PERMISSION_DENIED: non-server timestamp');

        // Badge requirement check
        const badges: string[] = data.unlockedBadgeIds || [];
        if (badges.includes('first-step') && data.totalCompletedMissions < 1) return deny('PERMISSION_DENIED: unsupported first-step');
        if (badges.includes('first-pulse') && data.pulsesSent < 1) return deny('PERMISSION_DENIED: unsupported first-pulse');
        if (badges.includes('seven-day-consistency') && data.longestStreak < 7) return deny('PERMISSION_DENIED: unsupported seven-day');
        if (badges.includes('comeback-champion') && data.comebacks < 1) return deny('PERMISSION_DENIED: unsupported comeback');
        if (badges.includes('squad-champion') && data.historicalWeeksWon < 1) return deny('PERMISSION_DENIED: unsupported squad-champion');

        if (!prev) {
          if (data.pulsesSent !== 0 || data.comebacks !== 0) return deny('PERMISSION_DENIED: invalid initial stats');
          if (data.pulsesReceived === 1 && !isValidPulseAck(userId, data.lastAckSquadId, data.lastAckPulseId)) {
            return deny('PERMISSION_DENIED: forged initial pulsesReceived');
          }
          if (data.pulsesReceived > 1) return deny('PERMISSION_DENIED: pulsesReceived > 1 on create');
          if (data.historicalWeeksWon === 1 && !isValidClaimLink(userId, data.lastClaimId)) {
            return deny('PERMISSION_DENIED: forged initial historicalWeeksWon');
          }
          if (data.historicalWeeksWon > 1) return deny('PERMISSION_DENIED: historicalWeeksWon > 1 on create');
          if (data.totalCompletedMissions === 0 && (data.currentStreak !== 0 || data.longestStreak !== 0)) {
            return deny('PERMISSION_DENIED: inflated streak on create');
          }
          if (data.totalCompletedMissions === 1 && (data.currentStreak !== 1 || data.longestStreak !== 1)) {
            return deny('PERMISSION_DENIED: invalid streak on create');
          }
        } else {
          if (data.longestStreak !== Math.max(prev.longestStreak, data.currentStreak)) {
            return deny('PERMISSION_DENIED: forged longestStreak');
          }
          if (data.pulsesReceived - prev.pulsesReceived > 1 || data.pulsesReceived < prev.pulsesReceived) {
            return deny('PERMISSION_DENIED: invalid pulsesReceived delta');
          }
          if (
            data.pulsesReceived === prev.pulsesReceived + 1 &&
            !isValidPulseAck(userId, data.lastAckSquadId, data.lastAckPulseId)
          ) {
            return deny('PERMISSION_DENIED: forged pulsesReceived');
          }
          if (data.historicalWeeksWon - prev.historicalWeeksWon > 1 || data.historicalWeeksWon < prev.historicalWeeksWon) {
            return deny('PERMISSION_DENIED: invalid historicalWeeksWon delta');
          }
          if (
            data.historicalWeeksWon === prev.historicalWeeksWon + 1 &&
            !isValidClaimLink(userId, data.lastClaimId)
          ) {
            return deny('PERMISSION_DENIED: forged historicalWeeksWon');
          }
          if (data.comebacks === prev.comebacks + 1) {
            const da = getAfter(`users/${userId}/dailyActivity/${todayKey}`);
            if (
              data.totalCompletedMissions !== prev.totalCompletedMissions + 1 ||
              da?.isComeback !== true ||
              !isEligibleComeback(userId, prev.totalCompletedMissions, prev.lastCompletedDateKey)
            ) {
              return deny('PERMISSION_DENIED: forged comeback');
            }
          }
          if (data.currentStreak > prev.currentStreak) {
            if (data.totalCompletedMissions !== prev.totalCompletedMissions + 1) {
              return deny('PERMISSION_DENIED: streak without mission');
            }
            if (data.currentStreak !== 1 && (data.currentStreak !== prev.currentStreak + 1 || !isStreakContinuityValid(userId))) {
              return deny('PERMISSION_DENIED: streak without yesterday continuity');
            }
          }
          if (data.totalSquadContributions === prev.totalSquadContributions + 1) {
            const da = getAfter(`users/${userId}/dailyActivity/${todayKey}`);
            if (data.totalCompletedMissions !== prev.totalCompletedMissions + 1 || da?.squadCreditGranted !== true) {
              return deny('PERMISSION_DENIED: squad contribution without credit');
            }
          }
        }
        continue;
      }

      // Minimal checks for dailyActivity, weeks, credits, pulses
      if (parts[0] === 'squads' && parts[2] === 'pulses' && parts.length === 4) {
        if (prev && data) {
          if (prev.recipientUid !== authUid || prev.status !== 'sent' || data.status !== 'acknowledged' || NOW >= prev.expiresAt) {
            return deny('PERMISSION_DENIED: invalid pulse ack transition');
          }
        }
      }
    }

    if (seenPathStage.size > 20) {
      return deny(`RULE_BUDGET_EXCEEDED: ${seenPathStage.size} > 20`);
    }

    // Commit atomically on full pass
    for (const w of writes) {
      if (w.data === null) store.delete(w.path);
      else store.set(w.path, w.data);
    }
    return { ok: true, uniquePathStageReads: seenPathStage.size, uniquePaths: seenPath.size };
  }

  function canRead(authUid: string | null, path: string): boolean {
    if (!authUid) return false;
    const parts = path.split('/');
    if (parts[0] === 'squads' && parts.length === 2) {
      const sq = store.get(path);
      if (!sq) return false;
      return sq.status === 'active' || store.has(`squads/${parts[1]}/members/${authUid}`);
    }
    if (parts[0] === 'squads' && parts.length > 2) {
      return store.has(`squads/${parts[1]}/members/${authUid}`);
    }
    if (parts[0] === 'users' && parts.length >= 2) {
      return parts[1] === authUid;
    }
    return false;
  }

  return { store, executeBatch, canRead, todayKey, weekStartKey, y1, y2, y3 };
}

test('Phase 2C.2A positive (1-5): mission, activity, pulse+ack, and two contributors claiming Squad Champion', () => {
  const todayKey = '2026-12-25';
  const wk = getWeekStartKey(todayKey);
  const mon = wk; // 2026-12-21
  const h = createRulesHarness(
    {
      [`squads/${SQUAD_1}`]: { id: SQUAD_1, name: 'Night Owls', status: 'active', weeklyTarget: 2, memberCount: 2 },
      [`squads/${SQUAD_1}/members/${UID_A}`]: { uid: UID_A, squadId: SQUAD_1, nickname: 'Aarav', role: 'owner' },
      [`squads/${SQUAD_1}/members/${UID_B}`]: { uid: UID_B, squadId: SQUAD_1, nickname: 'Diya', role: 'member' },
      // Diya contributed on Monday (week 1/2, not won yet)
      [`squads/${SQUAD_1}/weeks/${wk}`]: { squadId: SQUAD_1, weekStartKey: wk, completedContributions: 1, target: 2, trophyUnlocked: false, trophyUnlockedAt: null },
      [`squads/${SQUAD_1}/weeks/${wk}/credits/${UID_B}_${mon}`]: { uid: UID_B, squadId: SQUAD_1, dateKey: mon, weekStartKey: wk, isComeback: false, durationSec: 120, creditedAt: NOW - 100000 },
      [`users/${UID_B}/dailyActivity/${mon}`]: { uid: UID_B, dateKey: mon, weekStartKey: wk, status: 'completed', squadId: SQUAD_1, squadCreditGranted: true, pulseSent: false, pulseId: null, isComeback: false, durationSec: 120 },
      [`users/${UID_B}/fitnessStats/summary`]: { ...createEmptyFitnessStats(UID_B), totalCompletedMissions: 1, totalSquadContributions: 1, currentStreak: 1, longestStreak: 1, lastActiveDateKey: mon, lastCompletedDateKey: mon, unlockedBadgeIds: ['first-step'], updatedAt: NOW - 100000 },
    },
    todayKey
  );

  // 1 & 2 & 4. Aarav completes winning mission (2/2) with atomic activity, trophy event, and claim
  const claimId = buildTrophyClaimId(SQUAD_1, wk);
  const tr = computeMissionCompletionTransition({
    uid: UID_A,
    todayKey,
    weekStartKey: wk,
    existingDaily: null,
    existingStats: createEmptyFitnessStats(UID_A),
    historyMap: {},
    squad: { id: SQUAD_1, name: 'Night Owls', status: 'active', weeklyTarget: 2 },
    existingWeek: h.store.get(`squads/${SQUAD_1}/weeks/${wk}`),
    mission: { id: 'q-2', title: 'Quick Reset', durationMinutes: 2, totalSeconds: 120 },
  });
  assert.equal(tr.trophyUnlockedNow, true);
  assert.equal(tr.claimableTrophyNow, true);

  const winRes = h.executeBatch(UID_A, [
    { path: `users/${UID_A}/dailyActivity/${todayKey}`, data: { ...tr.daily, createdAt: NOW, updatedAt: NOW } },
    { path: `users/${UID_A}/fitnessStats/summary`, data: { ...tr.nextStats, lastClaimId: claimId, updatedAt: NOW } },
    { path: `users/${UID_A}/claimedTrophies/${claimId}`, data: { claimId, uid: UID_A, squadId: SQUAD_1, weekStartKey: wk, proofDateKey: todayKey, claimedAt: NOW } },
    { path: `squads/${SQUAD_1}/weeks/${wk}`, data: { ...tr.nextWeek, trophyUnlockedAt: NOW, updatedAt: NOW } },
    { path: `squads/${SQUAD_1}/weeks/${wk}/credits/${UID_A}_${todayKey}`, data: { uid: UID_A, squadId: SQUAD_1, dateKey: todayKey, weekStartKey: wk, isComeback: false, durationSec: 120, creditedAt: NOW } },
    { path: `squads/${SQUAD_1}/activity/mission_${UID_A}_${todayKey}`, data: { id: `mission_${UID_A}_${todayKey}`, squadId: SQUAD_1, type: 'mission', actorUid: UID_A, actorNickname: 'Aarav', targetNickname: null, summary: 'Aarav completed Quick Reset (+1).', createdAt: NOW } },
    { path: `squads/${SQUAD_1}/activity/trophy_${wk}`, data: { id: `trophy_${wk}`, squadId: SQUAD_1, type: 'trophy', actorUid: UID_A, actorNickname: 'Aarav', targetNickname: null, summary: 'Night Owls unlocked the trophy!', createdAt: NOW } },
  ]);
  assert.equal(winRes.ok, true, winRes.error);
  assert.ok(winRes.uniquePathStageReads <= 20, `Rule budget ${winRes.uniquePathStageReads} exceeded 20`);

  // 3. Valid Pulse create + activity + Recipient acknowledgement
  const msg = PRESET_PULSE_MESSAGES[0];
  const pulseId = `${UID_A}_${todayKey}`;
  const pulseRes = h.executeBatch(UID_A, [
    { path: `squads/${SQUAD_1}/pulses/${pulseId}`, data: { id: pulseId, squadId: SQUAD_1, senderUid: UID_A, senderNickname: 'Aarav', senderAvatarId: 'lime-pulse', recipientUid: UID_B, recipientNickname: 'Diya', recipientAvatarId: 'moss-glow', messageId: msg.id, messageText: msg.text, dateKey: todayKey, status: 'sent', expiresAt: NOW + 86_400_000, createdAt: NOW, acknowledgedAt: null } },
    { path: `users/${UID_A}/dailyActivity/${todayKey}`, data: { ...h.store.get(`users/${UID_A}/dailyActivity/${todayKey}`), pulseSent: true, pulseId, updatedAt: NOW } },
    { path: `users/${UID_A}/fitnessStats/summary`, data: { ...h.store.get(`users/${UID_A}/fitnessStats/summary`), pulsesSent: 1, unlockedBadgeIds: ['first-step', 'squad-champion', 'first-pulse'], updatedAt: NOW } },
    { path: `squads/${SQUAD_1}/activity/pulse_${UID_A}_${todayKey}`, data: { id: `pulse_${UID_A}_${todayKey}`, squadId: SQUAD_1, type: 'pulse', actorUid: UID_A, actorNickname: 'Aarav', targetNickname: 'Diya', summary: 'Aarav passed a pulse to Diya.', createdAt: NOW } },
  ]);
  assert.equal(pulseRes.ok, true, pulseRes.error);

  const ackRes = h.executeBatch(UID_B, [
    { path: `squads/${SQUAD_1}/pulses/${pulseId}`, data: { ...h.store.get(`squads/${SQUAD_1}/pulses/${pulseId}`), status: 'acknowledged', acknowledgedAt: NOW } },
    { path: `users/${UID_B}/fitnessStats/summary`, data: { ...h.store.get(`users/${UID_B}/fitnessStats/summary`), pulsesReceived: 1, lastAckSquadId: SQUAD_1, lastAckPulseId: pulseId, updatedAt: NOW } },
  ]);
  assert.equal(ackRes.ok, true, ackRes.error);

  // 5. Diya (non-crossing earlier contributor) claims Squad Champion using Monday credit proof
  const diyaEligible = findEligibleTrophyClaims({
    uid: UID_B,
    squad: { id: SQUAD_1, name: 'Night Owls', status: 'active' },
    weekDoc: h.store.get(`squads/${SQUAD_1}/weeks/${wk}`),
    historyDocs: { [mon]: h.store.get(`users/${UID_B}/dailyActivity/${mon}`) },
    claimedMap: {},
  });
  assert.equal(diyaEligible.length, 1);
  assert.equal(diyaEligible[0].proofDateKey, mon);

  const diyaClaim = computeTrophyClaimTransition({
    uid: UID_B,
    squadId: SQUAD_1,
    weekStartKey: wk,
    proofDateKey: mon,
    existingClaim: null,
    existingStats: h.store.get(`users/${UID_B}/fitnessStats/summary`),
    weekDoc: h.store.get(`squads/${SQUAD_1}/weeks/${wk}`),
    creditDoc: h.store.get(`squads/${SQUAD_1}/weeks/${wk}/credits/${UID_B}_${mon}`),
  });
  assert.equal(diyaClaim.eligible, true);

  const claimRes = h.executeBatch(UID_B, [
    { path: `users/${UID_B}/claimedTrophies/${claimId}`, data: { ...diyaClaim.claim, claimedAt: NOW } },
    { path: `users/${UID_B}/fitnessStats/summary`, data: { ...diyaClaim.nextStats, updatedAt: NOW } },
  ]);
  assert.equal(claimRes.ok, true, claimRes.error);
  assert.equal(h.store.get(`users/${UID_B}/fitnessStats/summary`).historicalWeeksWon, 1);
  assert.ok(h.store.get(`users/${UID_B}/fitnessStats/summary`).unlockedBadgeIds.includes('squad-champion'));

  // 6. Weekly rollover: next Monday has 0 contributions, BOTH users still retain Squad Champion
  const nextWeekKey = shiftDateKey(wk, 7);
  assert.equal(h.store.get(`users/${UID_A}/fitnessStats/summary`).unlockedBadgeIds.includes('squad-champion'), true);
  assert.equal(h.store.get(`users/${UID_B}/fitnessStats/summary`).unlockedBadgeIds.includes('squad-champion'), true);
  assert.equal(
    findEligibleTrophyClaims({
      uid: UID_B,
      squad: { id: SQUAD_1, name: 'Night Owls', status: 'active' },
      weekDoc: { squadId: SQUAD_1, weekStartKey: nextWeekKey, trophyUnlocked: false, completedContributions: 0, target: 2 },
      historyDocs: { [mon]: h.store.get(`users/${UID_B}/dailyActivity/${mon}`) },
      claimedMap: { [claimId]: h.store.get(`users/${UID_B}/claimedTrophies/${claimId}`) },
    }).length,
    0
  );
});

test('Phase 2C.2A positive (7-8): streak/rest continuity with no cap and legacy Phase 2C stats compatibility', () => {
  const todayKey = '2026-12-25';
  const y1 = shiftDateKey(todayKey, -1);

  // 7. 40-day streak with rest day yesterday passes (no artificial cap!)
  const longHistory: Record<string, string> = {};
  for (let i = 2; i <= 41; i += 1) longHistory[shiftDateKey(todayKey, -i)] = 'completed';
  longHistory[y1] = 'rest';
  const streak = computeStreakFromHistory({ ...longHistory, [todayKey]: 'completed' }, todayKey);
  assert.equal(streak.currentStreak, 41);

  const h = createRulesHarness(
    {
      [`users/${UID_A}/dailyActivity/${y1}`]: { status: 'rest' },
      // 8. Legacy Phase 2C fitnessStats doc WITHOUT lastAck*/lastClaimId optional fields
      [`users/${UID_A}/fitnessStats/summary`]: {
        uid: UID_A,
        currentStreak: 40,
        longestStreak: 40,
        lastActiveDateKey: y1,
        lastCompletedDateKey: shiftDateKey(todayKey, -2),
        totalCompletedMissions: 40,
        totalSquadContributions: 10,
        pulsesSent: 1,
        pulsesReceived: 1,
        comebacks: 0,
        historicalWeeksWon: 1,
        unlockedBadgeIds: ['first-step', 'first-pulse', 'seven-day-consistency', 'squad-champion'],
        updatedAt: NOW - 86_400_000,
      },
    },
    todayKey
  );

  const res = h.executeBatch(UID_A, [
    { path: `users/${UID_A}/dailyActivity/${todayKey}`, data: { uid: UID_A, dateKey: todayKey, status: 'completed', isComeback: false, squadCreditGranted: false } },
    {
      path: `users/${UID_A}/fitnessStats/summary`,
      data: {
        ...h.store.get(`users/${UID_A}/fitnessStats/summary`),
        currentStreak: 41,
        longestStreak: 41,
        totalCompletedMissions: 41,
        lastActiveDateKey: todayKey,
        lastCompletedDateKey: todayKey,
        updatedAt: NOW,
      },
    },
  ]);
  assert.equal(res.ok, true, res.error);
});

test('Phase 2C.2A negative (9-22): blocks fake events, forged stats, duplicate/cross/invalid claims, closed squads', () => {
  const todayKey = '2026-12-25';
  const wk = getWeekStartKey(todayKey);
  const prevWk = shiftDateKey(wk, -7);
  const claimId = buildTrophyClaimId(SQUAD_1, wk);
  const oldCreditDay = shiftDateKey(todayKey, -1);

  const h = createRulesHarness(
    {
      [`squads/${SQUAD_1}`]: { id: SQUAD_1, name: 'Alpha', status: 'active', weeklyTarget: 2, memberCount: 2 },
      [`squads/${SQUAD_1}/members/${UID_A}`]: { uid: UID_A, squadId: SQUAD_1, nickname: 'Aarav', role: 'owner' },
      [`squads/${SQUAD_1}/members/${UID_B}`]: { uid: UID_B, squadId: SQUAD_1, nickname: 'Diya', role: 'member' },
      [`squads/${SQUAD_1}/weeks/${wk}`]: { squadId: SQUAD_1, weekStartKey: wk, completedContributions: 2, target: 2, trophyUnlocked: true, trophyUnlockedAt: NOW - 10000 },
      [`squads/${SQUAD_1}/weeks/${wk}/credits/${UID_A}_${todayKey}`]: { uid: UID_A, squadId: SQUAD_1, dateKey: todayKey, weekStartKey: wk, isComeback: false, durationSec: 120, creditedAt: NOW - 10000 },
      [`squads/${SQUAD_1}/weeks/${wk}/credits/${UID_A}_${oldCreditDay}`]: { uid: UID_A, squadId: SQUAD_1, dateKey: oldCreditDay, weekStartKey: wk, isComeback: false, durationSec: 120, creditedAt: NOW - 86_400_000 },
      // Unfinished week in Squad 2
      [`squads/${SQUAD_2}`]: { id: SQUAD_2, name: 'Beta', status: 'active', weeklyTarget: 4, memberCount: 1 },
      [`squads/${SQUAD_2}/members/${UID_C}`]: { uid: UID_C, squadId: SQUAD_2, nickname: 'Kabir', role: 'owner' },
      [`squads/${SQUAD_2}/weeks/${wk}`]: { squadId: SQUAD_2, weekStartKey: wk, completedContributions: 1, target: 4, trophyUnlocked: false, trophyUnlockedAt: null },
      [`squads/${SQUAD_2}/weeks/${wk}/credits/${UID_C}_${todayKey}`]: { uid: UID_C, squadId: SQUAD_2, dateKey: todayKey, weekStartKey: wk, isComeback: false, durationSec: 120, creditedAt: NOW - 5000 },
      // Closed squad
      ['squads/sq_closedSquad0001']: { id: 'sq_closedSquad0001', name: 'Old', status: 'closed', weeklyTarget: 2, memberCount: 0 },
      // Existing stats for UID_A (already has 1 lifetime contrib, 0 wins)
      [`users/${UID_A}/fitnessStats/summary`]: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 1, totalSquadContributions: 1, currentStreak: 1, longestStreak: 1, lastActiveDateKey: todayKey, lastCompletedDateKey: todayKey, unlockedBadgeIds: ['first-step'], updatedAt: NOW - 10000 },
      [`users/${UID_B}/fitnessStats/summary`]: { ...createEmptyFitnessStats(UID_B), totalCompletedMissions: 1, totalSquadContributions: 1, currentStreak: 1, longestStreak: 1, lastActiveDateKey: todayKey, lastCompletedDateKey: todayKey, unlockedBadgeIds: ['first-step'], updatedAt: NOW - 10000 },
      // Already acknowledged pulse
      [`squads/${SQUAD_1}/pulses/${UID_A}_${oldCreditDay}`]: { id: `${UID_A}_${oldCreditDay}`, squadId: SQUAD_1, senderUid: UID_A, recipientUid: UID_B, status: 'acknowledged', expiresAt: NOW + 10000, acknowledgedAt: NOW - 5000 },
    },
    todayKey
  );

  // 9. Fake mission activity without matching fresh credit (reuses existing credit)
  assert.equal(
    h.executeBatch(UID_A, [
      { path: `squads/${SQUAD_1}/activity/mission_${UID_A}_${todayKey}`, data: { id: `mission_${UID_A}_${todayKey}`, squadId: SQUAD_1, type: 'mission', actorUid: UID_A, actorNickname: 'Aarav', targetNickname: null, summary: 'Fake mission', createdAt: NOW } },
    ]).ok,
    false
  );

  // 10. Fake pulse activity without matching fresh pulse
  assert.equal(
    h.executeBatch(UID_A, [
      { path: `squads/${SQUAD_1}/activity/pulse_${UID_A}_${todayKey}`, data: { id: `pulse_${UID_A}_${todayKey}`, squadId: SQUAD_1, type: 'pulse', actorUid: UID_A, actorNickname: 'Aarav', targetNickname: 'Diya', summary: 'Fake pulse', createdAt: NOW } },
    ]).ok,
    false
  );

  // 11. Forged historicalWeeksWon increment without claim doc
  assert.equal(
    h.executeBatch(UID_A, [
      { path: `users/${UID_A}/fitnessStats/summary`, data: { ...h.store.get(`users/${UID_A}/fitnessStats/summary`), historicalWeeksWon: 1, unlockedBadgeIds: ['first-step', 'squad-champion'], updatedAt: NOW } },
    ]).ok,
    false
  );

  // 12. Forged pulsesReceived increment (no pulse transition / replaying acknowledged pulse)
  assert.equal(
    h.executeBatch(UID_B, [
      { path: `users/${UID_B}/fitnessStats/summary`, data: { ...h.store.get(`users/${UID_B}/fitnessStats/summary`), pulsesReceived: 1, lastAckSquadId: SQUAD_1, lastAckPulseId: `${UID_A}_${oldCreditDay}`, updatedAt: NOW } },
    ]).ok,
    false
  );

  // 21. Unsupported badge unlock
  assert.equal(
    h.executeBatch(UID_A, [
      { path: `users/${UID_A}/fitnessStats/summary`, data: { ...h.store.get(`users/${UID_A}/fitnessStats/summary`), unlockedBadgeIds: ['first-step', 'seven-day-consistency'], updatedAt: NOW } },
    ]).ok,
    false
  );

  // Forged longestStreak & comeback on create
  assert.equal(
    h.executeBatch(UID_C, [
      { path: `users/${UID_C}/fitnessStats/summary`, data: { ...createEmptyFitnessStats(UID_C), longestStreak: 99, comebacks: 1, updatedAt: NOW } },
    ]).ok,
    false
  );

  // Valid first claim for UID_A so we can test duplicate & immutability
  assert.equal(
    h.executeBatch(UID_A, [
      { path: `users/${UID_A}/claimedTrophies/${claimId}`, data: { claimId, uid: UID_A, squadId: SQUAD_1, weekStartKey: wk, proofDateKey: todayKey, claimedAt: NOW } },
      { path: `users/${UID_A}/fitnessStats/summary`, data: { ...h.store.get(`users/${UID_A}/fitnessStats/summary`), historicalWeeksWon: 1, lastClaimId: claimId, unlockedBadgeIds: ['first-step', 'squad-champion'], updatedAt: NOW } },
    ]).ok,
    true
  );

  // 13. Duplicate trophy claim
  assert.equal(
    h.executeBatch(UID_A, [
      { path: `users/${UID_A}/claimedTrophies/${claimId}`, data: { claimId, uid: UID_A, squadId: SQUAD_1, weekStartKey: wk, proofDateKey: oldCreditDay, claimedAt: NOW } },
      { path: `users/${UID_A}/fitnessStats/summary`, data: { ...h.store.get(`users/${UID_A}/fitnessStats/summary`), historicalWeeksWon: 2, lastClaimId: claimId, updatedAt: NOW } },
    ]).ok,
    false
  );

  // 14. Claim for an unfinished weekly goal
  const betaClaimId = buildTrophyClaimId(SQUAD_2, wk);
  assert.equal(
    h.executeBatch(UID_C, [
      { path: `users/${UID_C}/claimedTrophies/${betaClaimId}`, data: { claimId: betaClaimId, uid: UID_C, squadId: SQUAD_2, weekStartKey: wk, proofDateKey: todayKey, claimedAt: NOW } },
      { path: `users/${UID_C}/fitnessStats/summary`, data: { ...createEmptyFitnessStats(UID_C), historicalWeeksWon: 1, lastClaimId: betaClaimId, unlockedBadgeIds: ['squad-champion'], updatedAt: NOW } },
    ]).ok,
    false
  );

  // 15. Claim without contributing to the referenced week (UID_B has lifetime contrib=1 elsewhere, no credit in SQUAD_1/wk)
  assert.equal(
    h.executeBatch(UID_B, [
      { path: `users/${UID_B}/claimedTrophies/${claimId}`, data: { claimId, uid: UID_B, squadId: SQUAD_1, weekStartKey: wk, proofDateKey: todayKey, claimedAt: NOW } },
      { path: `users/${UID_B}/fitnessStats/summary`, data: { ...h.store.get(`users/${UID_B}/fitnessStats/summary`), historicalWeeksWon: 1, lastClaimId: claimId, unlockedBadgeIds: ['first-step', 'squad-champion'], updatedAt: NOW } },
    ]).ok,
    false
  );
  // Also confirm UI helper does NOT show false Squad Champion eligibility to UID_B
  assert.equal(
    findEligibleTrophyClaims({
      uid: UID_B,
      squad: { id: SQUAD_1, name: 'Alpha', status: 'active' },
      weekDoc: h.store.get(`squads/${SQUAD_1}/weeks/${wk}`),
      historyDocs: { [todayKey]: { uid: UID_B, squadId: SQUAD_2, weekStartKey: wk, dateKey: todayKey, status: 'completed', squadCreditGranted: true } },
      claimedMap: {},
    }).length,
    0
  );

  // 16. Claim using contribution from a different squad
  assert.equal(
    isDateInWeek(todayKey, wk),
    true
  );
  assert.equal(
    h.executeBatch(UID_C, [
      { path: `users/${UID_C}/claimedTrophies/${claimId}`, data: { claimId, uid: UID_C, squadId: SQUAD_1, weekStartKey: wk, proofDateKey: todayKey, claimedAt: NOW } },
      { path: `users/${UID_C}/fitnessStats/summary`, data: { ...createEmptyFitnessStats(UID_C), historicalWeeksWon: 1, lastClaimId: claimId, unlockedBadgeIds: ['squad-champion'], updatedAt: NOW } },
    ]).ok,
    false
  );

  // 17. Claim using contribution from a different week
  assert.equal(
    isValidClaimedTrophyPayload(
      { claimId: buildTrophyClaimId(SQUAD_1, wk), uid: UID_A, squadId: SQUAD_1, weekStartKey: wk, proofDateKey: prevWk },
      UID_A,
      claimId
    ),
    false
  );

  // 18. Unauthorized cross-user trophy claim
  assert.equal(
    h.executeBatch(UID_B, [
      { path: `users/${UID_A}/claimedTrophies/${betaClaimId}`, data: { claimId: betaClaimId, uid: UID_A, squadId: SQUAD_2, weekStartKey: wk, proofDateKey: todayKey, claimedAt: NOW } },
    ]).ok,
    false
  );

  // 19. Unauthorized claim update or deletion
  assert.equal(
    h.executeBatch(UID_A, [{ path: `users/${UID_A}/claimedTrophies/${claimId}`, data: null }]).ok,
    false
  );

  // 20. Concurrent duplicate trophy claim semantics: second attempt sees existing claim and becomes a no-op
  const secondConcurrent = computeTrophyClaimTransition({
    uid: UID_A,
    squadId: SQUAD_1,
    weekStartKey: wk,
    proofDateKey: todayKey,
    existingClaim: h.store.get(`users/${UID_A}/claimedTrophies/${claimId}`),
    existingStats: h.store.get(`users/${UID_A}/fitnessStats/summary`),
    weekDoc: h.store.get(`squads/${SQUAD_1}/weeks/${wk}`),
    creditDoc: h.store.get(`squads/${SQUAD_1}/weeks/${wk}/credits/${UID_A}_${todayKey}`),
  });
  assert.equal(secondConcurrent.eligible, false);
  assert.equal(secondConcurrent.alreadyClaimed, true);

  // 22. Unauthorized access to closed squad data
  assert.equal(h.canRead(UID_A, 'squads/sq_closedSquad0001'), false);
  assert.equal(h.canRead(UID_B, `users/${UID_A}/claimedTrophies/${claimId}`), false);
  assert.equal(h.canRead(null, `squads/${SQUAD_1}`), false);
});

test('Phase 2C.2A: comeback + trophy atomic budget stays well inside Firestore 20-call limit', () => {
  const todayKey = '2026-12-25';
  const wk = getWeekStartKey(todayKey);
  const lastDone = shiftDateKey(todayKey, -3); // 2026-12-22 -> 2 full missed days (23, 24)
  assert.equal(isComebackEligibleFromHistory({ [lastDone]: 'completed' }, lastDone, todayKey), true);

  const claimId = buildTrophyClaimId(SQUAD_1, wk);
  const h = createRulesHarness(
    {
      [`squads/${SQUAD_1}`]: { id: SQUAD_1, name: 'Owls', status: 'active', weeklyTarget: 2, memberCount: 2 },
      [`squads/${SQUAD_1}/members/${UID_A}`]: { uid: UID_A, squadId: SQUAD_1, nickname: 'Aarav', role: 'owner' },
      [`squads/${SQUAD_1}/weeks/${wk}`]: { squadId: SQUAD_1, weekStartKey: wk, completedContributions: 1, target: 2, trophyUnlocked: false, trophyUnlockedAt: null },
      [`users/${UID_A}/dailyActivity/${lastDone}`]: { uid: UID_A, dateKey: lastDone, weekStartKey: wk, status: 'completed', squadId: SQUAD_1, squadCreditGranted: true },
      [`users/${UID_A}/fitnessStats/summary`]: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 1, totalSquadContributions: 1, currentStreak: 1, longestStreak: 1, lastActiveDateKey: lastDone, lastCompletedDateKey: lastDone, unlockedBadgeIds: ['first-step'], updatedAt: NOW - 300_000 },
    },
    todayKey
  );

  // Worst-case 7-document atomic transaction: comeback + trophy unlock + claim + 2 activity events
  const res = h.executeBatch(UID_A, [
    { path: `users/${UID_A}/dailyActivity/${todayKey}`, data: { uid: UID_A, dateKey: todayKey, weekStartKey: wk, status: 'completed', isComeback: true, squadId: SQUAD_1, squadCreditGranted: true, durationSec: 90 } },
    { path: `users/${UID_A}/fitnessStats/summary`, data: { ...h.store.get(`users/${UID_A}/fitnessStats/summary`), totalCompletedMissions: 2, totalSquadContributions: 2, comebacks: 1, currentStreak: 1, longestStreak: 1, lastActiveDateKey: todayKey, lastCompletedDateKey: todayKey, historicalWeeksWon: 1, lastClaimId: claimId, unlockedBadgeIds: ['first-step', 'comeback-champion', 'squad-champion'], updatedAt: NOW } },
    { path: `users/${UID_A}/claimedTrophies/${claimId}`, data: { claimId, uid: UID_A, squadId: SQUAD_1, weekStartKey: wk, proofDateKey: todayKey, claimedAt: NOW } },
    { path: `squads/${SQUAD_1}/weeks/${wk}`, data: { squadId: SQUAD_1, weekStartKey: wk, completedContributions: 2, target: 2, trophyUnlocked: true, trophyUnlockedAt: NOW, updatedAt: NOW } },
    { path: `squads/${SQUAD_1}/weeks/${wk}/credits/${UID_A}_${todayKey}`, data: { uid: UID_A, squadId: SQUAD_1, dateKey: todayKey, weekStartKey: wk, isComeback: true, durationSec: 90, creditedAt: NOW } },
    { path: `squads/${SQUAD_1}/activity/mission_${UID_A}_${todayKey}`, data: { id: `mission_${UID_A}_${todayKey}`, squadId: SQUAD_1, type: 'comeback', actorUid: UID_A, actorNickname: 'Aarav', targetNickname: null, summary: 'Aarav returned with Comeback Spark (+1).', createdAt: NOW } },
    { path: `squads/${SQUAD_1}/activity/trophy_${wk}`, data: { id: `trophy_${wk}`, squadId: SQUAD_1, type: 'trophy', actorUid: UID_A, actorNickname: 'Aarav', targetNickname: null, summary: 'Owls unlocked the trophy!', createdAt: NOW } },
  ]);

  assert.equal(res.ok, true, res.error);
  assert.ok(res.uniquePathStageReads <= 16, `Expected <= 16 unique (path, stage) reads, got ${res.uniquePathStageReads}`);
});
