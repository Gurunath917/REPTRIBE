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
  isValidClaimedTrophyPayload,
  PRESET_PULSE_MESSAGES,
} from './liveFitnessLogic.js';
import { getWeekStartKey, shiftDateKey } from './dateUtils.js';

/**
 * PHASE 2C.2A.1 TARGETED VERIFICATION SUITE
 *
 * Test classification (honest disclosure):
 * - [PURE LOGIC]        Direct unit tests of src/utils/liveFitnessLogic.js functions.
 * - [POLICY MODEL]      In-memory mirror of candidate firestore.rules v2 expressions,
 *                       including both cached unique (path, stage) reads AND conservative
 *                       non-cached raw executed calls per operation.
 * - [LIVE FIRESTORE]    NOT executed here (no Java / emulator in container; rules NOT deployed).
 *                       All live Firestore execution tests remain PENDING LIVE VERIFICATION.
 */

const UID_A = 'guestUserLead001';
const UID_B = 'guestUserPeer002';
const UID_C = 'guestUserJoin003';
const SQUAD_1 = 'sq_phase2c2a1Squad01';
const INVITE_1 = 'ABCD2345';
const TODAY = '2026-12-25';
const WEEK = getWeekStartKey(TODAY); // 2026-12-21
const NOW = 1_798_171_200_000;

type OpTrace = {
  op: string;
  cachedUniquePathStage: number;
  rawCalls: number;
};

function createPolicyModel(initialDocs: Record<string, any> = {}, todayKey = TODAY) {
  const store = new Map<string, any>(Object.entries(initialDocs));
  const weekStartKey = getWeekStartKey(todayKey);
  const y1 = shiftDateKey(todayKey, -1);
  const y2 = shiftDateKey(todayKey, -2);
  const y3 = shiftDateKey(todayKey, -3);
  const y4 = shiftDateKey(todayKey, -4);

  function executeTx(
    authUid: string | null,
    writes: Array<{ path: string; data: any | null }>
  ): {
    ok: boolean;
    error?: string;
    totalUniquePathStage: number;
    totalUniquePaths: number;
    totalRawCalls: number;
    maxOpCached: number;
    maxOpRaw: number;
    perOp: OpTrace[];
  } {
    if (!authUid) {
      return {
        ok: false,
        error: 'UNAUTHENTICATED',
        totalUniquePathStage: 0,
        totalUniquePaths: 0,
        totalRawCalls: 0,
        maxOpCached: 0,
        maxOpRaw: 0,
        perOp: [],
      };
    }

    const after = new Map(store);
    for (const w of writes) {
      if (w.data === null) after.delete(w.path);
      else after.set(w.path, w.data);
    }

    const txPathStage = new Set<string>();
    const txPaths = new Set<string>();
    const perOp: OpTrace[] = [];
    let totalRawCalls = 0;

    let opPathStage = new Set<string>();
    let opRaw = 0;

    const beginOp = () => {
      opPathStage = new Set<string>();
      opRaw = 0;
    };
    const endOp = (op: string) => {
      perOp.push({ op, cachedUniquePathStage: opPathStage.size, rawCalls: opRaw });
      totalRawCalls += opRaw;
    };

    const record = (stage: 'before' | 'after', p: string) => {
      opRaw += 1;
      const key = `${stage}:${p}`;
      opPathStage.add(key);
      txPathStage.add(key);
      txPaths.add(p);
    };

    const existsBefore = (p: string) => {
      record('before', p);
      return store.has(p);
    };
    const getBefore = (p: string) => {
      record('before', p);
      return store.get(p);
    };
    const existsAfter = (p: string) => {
      record('after', p);
      return after.has(p);
    };
    const getAfter = (p: string) => {
      record('after', p);
      return after.get(p);
    };

    const fail = (error: string, op: string) => {
      endOp(op);
      return {
        ok: false,
        error,
        totalUniquePathStage: txPathStage.size,
        totalUniquePaths: txPaths.size,
        totalRawCalls,
        maxOpCached: Math.max(0, ...perOp.map((x) => x.cachedUniquePathStage)),
        maxOpRaw: Math.max(0, ...perOp.map((x) => x.rawCalls)),
        perOp,
      };
    };

    const isSquadMember = (sq: string) => existsBefore(`squads/${sq}/members/${authUid}`);

    const isLegacyThresholdCrosser = (uid: string, sq: string, wk: string) => {
      const tPath = `squads/${sq}/activity/trophy_${wk}`;
      if (!existsBefore(tPath)) return false;
      const t = getBefore(tPath);
      return t?.type === 'trophy' && t?.actorUid === uid;
    };

    // Exact mirror of Phase 2C.2A.1 isEligibleComebackFromStats
    const isEligibleComebackFromStats = (
      uid: string,
      totalCompleted: number,
      lastCompletedKey: string | null
    ) => {
      if (totalCompleted < 1 || !lastCompletedKey || lastCompletedKey > y3) return false;
      if (lastCompletedKey === y3) {
        return !existsBefore(`users/${uid}/dailyActivity/${y1}`) && !existsBefore(`users/${uid}/dailyActivity/${y2}`);
      }
      if (lastCompletedKey === y4) {
        const missing =
          (!existsBefore(`users/${uid}/dailyActivity/${y1}`) ? 1 : 0) +
          (!existsBefore(`users/${uid}/dailyActivity/${y2}`) ? 1 : 0) +
          (!existsBefore(`users/${uid}/dailyActivity/${y3}`) ? 1 : 0);
        return missing >= 2;
      }
      // lastCompletedKey < y4 (gap >= 5 days)
      return true;
    };

    const isEligibleComebackToday = (uid: string) => {
      const sPath = `users/${uid}/fitnessStats/summary`;
      if (!existsBefore(sPath)) return false;
      const s = getBefore(sPath);
      return isEligibleComebackFromStats(uid, s.totalCompletedMissions, s.lastCompletedDateKey);
    };

    const isStreakContinuityValid = (uid: string) => {
      const p1 = `users/${uid}/dailyActivity/${y1}`;
      if (!existsBefore(p1)) return false;
      const st = getBefore(p1)?.status;
      return st === 'completed' || st === 'rest';
    };

    const isValidClaimLink = (uid: string, cid: string | null, expectReconcile: boolean) => {
      if (typeof cid !== 'string' || !cid) return false;
      const cPath = `users/${uid}/claimedTrophies/${cid}`;
      if (existsBefore(cPath)) return false;
      const cAfter = getAfter(cPath);
      return (
        cAfter?.uid === uid &&
        cAfter?.claimId === cid &&
        Boolean(cAfter?.reconciledLegacy ?? false) === expectReconcile &&
        cAfter?.claimedAt === NOW
      );
    };

    const isValidPulseAckTransition = (uid: string, sq: string | null, pid: string | null) => {
      if (typeof sq !== 'string' || typeof pid !== 'string') return false;
      if (!isSquadMember(sq)) return false;
      const pPath = `squads/${sq}/pulses/${pid}`;
      if (!existsBefore(pPath)) return false;
      const pBefore = getBefore(pPath);
      const pAfter = getAfter(pPath);
      return (
        pBefore.squadId === sq &&
        pBefore.recipientUid === uid &&
        pBefore.status === 'sent' &&
        NOW < pBefore.expiresAt &&
        pAfter.status === 'acknowledged' &&
        pAfter.acknowledgedAt === NOW
      );
    };

    for (const w of writes) {
      beginOp();
      const { path, data } = w;
      const prev = store.get(path);
      const parts = path.split('/');

      // /squads/{squadId} update (join branch)
      if (parts[0] === 'squads' && parts.length === 2 && prev && data) {
        if (data.memberCount === prev.memberCount + 1) {
          const mAfter = getAfter(`squads/${parts[1]}/members/${authUid}`);
          const msAfter = getAfter(`memberships/${authUid}`);
          if (
            prev.status !== 'active' ||
            prev.memberCount >= prev.maxMembers ||
            existsBefore(`squads/${parts[1]}/members/${authUid}`) ||
            existsBefore(`memberships/${authUid}`) ||
            mAfter?.role !== 'member' ||
            msAfter?.squadId !== parts[1] ||
            msAfter?.role !== 'member'
          ) {
            return fail('PERMISSION_DENIED: invalid join squad update', path);
          }
        }
        endOp(path);
        continue;
      }

      // /squads/{squadId}/members/{memberUid} create (join branch)
      if (parts[0] === 'squads' && parts[2] === 'members' && parts.length === 4 && !prev && data) {
        const sq = parts[1];
        const inv = getBefore(`squadInvites/${data.joinedInviteCode}`);
        const sqBefore = getBefore(`squads/${sq}`);
        const sqAfter = getAfter(`squads/${sq}`);
        const msAfter = getAfter(`memberships/${parts[3]}`);
        if (
          parts[3] !== authUid ||
          data.role !== 'member' ||
          inv?.status !== 'active' ||
          inv?.squadId !== sq ||
          sqBefore?.status !== 'active' ||
          sqBefore?.memberCount >= sqBefore?.maxMembers ||
          sqAfter?.memberCount !== sqBefore?.memberCount + 1 ||
          msAfter?.squadId !== sq ||
          msAfter?.role !== 'member'
        ) {
          return fail('PERMISSION_DENIED: invalid join member create', path);
        }
        endOp(path);
        continue;
      }

      // /memberships/{userId} create
      if (parts[0] === 'memberships' && parts.length === 2 && !prev && data) {
        const mAfter = getAfter(`squads/${data.squadId}/members/${parts[1]}`);
        if (parts[1] !== authUid || mAfter?.role !== data.role) {
          return fail('PERMISSION_DENIED: invalid membership create', path);
        }
        endOp(path);
        continue;
      }

      // /users/{userId}/dailyActivity/{dateKey}
      if (parts[0] === 'users' && parts[2] === 'dailyActivity' && parts.length === 4) {
        const uid = parts[1];
        if (uid !== authUid || !data) return fail('PERMISSION_DENIED: dailyActivity owner', path);
        if (!prev) {
          if (data.status === 'completed') {
            if (data.isComeback && !isEligibleComebackToday(uid)) {
              return fail('PERMISSION_DENIED: ineligible comeback on daily create', path);
            }
            if (data.squadCreditGranted) {
              if (!isSquadMember(data.squadId) || !existsAfter(`squads/${data.squadId}/weeks/${data.weekStartKey}/credits/${uid}_${parts[3]}`)) {
                return fail('PERMISSION_DENIED: missing credit on daily create', path);
              }
            }
          }
        } else if (prev.status === 'rest' && data.status === 'completed') {
          if (data.isComeback && !isEligibleComebackToday(uid)) {
            return fail('PERMISSION_DENIED: ineligible comeback on rest conversion', path);
          }
          if (data.squadCreditGranted) {
            if (!isSquadMember(data.squadId) || !existsAfter(`squads/${data.squadId}/weeks/${data.weekStartKey}/credits/${uid}_${parts[3]}`)) {
              return fail('PERMISSION_DENIED: missing credit on rest conversion', path);
            }
          }
        } else if (prev.status === 'completed' && data.pulseSent === true && prev.pulseSent === false) {
          if (!existsAfter(`squads/${prev.squadId}/pulses/${data.pulseId}`)) {
            return fail('PERMISSION_DENIED: missing pulse doc', path);
          }
        } else {
          return fail('PERMISSION_DENIED: invalid dailyActivity transition', path);
        }
        endOp(path);
        continue;
      }

      // /users/{userId}/fitnessStats/summary
      if (parts[0] === 'users' && parts[2] === 'fitnessStats' && parts[3] === 'summary') {
        const uid = parts[1];
        if (uid !== authUid || !data) return fail('PERMISSION_DENIED: stats owner', path);
        const badges: string[] = data.unlockedBadgeIds || [];
        if (badges.includes('first-step') && data.totalCompletedMissions < 1) return fail('PERMISSION_DENIED: unsupported first-step', path);
        if (badges.includes('first-pulse') && data.pulsesSent < 1) return fail('PERMISSION_DENIED: unsupported first-pulse', path);
        if (badges.includes('seven-day-consistency') && data.longestStreak < 7) return fail('PERMISSION_DENIED: unsupported seven-day', path);
        if (badges.includes('comeback-champion') && data.comebacks < 1) return fail('PERMISSION_DENIED: unsupported comeback-champion', path);
        if (badges.includes('squad-champion') && data.historicalWeeksWon < 1) return fail('PERMISSION_DENIED: unsupported squad-champion', path);

        if (!prev) {
          if (data.comebacks !== 0 || data.pulsesSent !== 0) return fail('PERMISSION_DENIED: invalid initial stats', path);
          if (data.totalCompletedMissions === 0 && (data.currentStreak !== 0 || data.longestStreak !== 0)) {
            return fail('PERMISSION_DENIED: invalid zero-mission streak', path);
          }
          if (data.totalCompletedMissions === 1) {
            const dAfter = getAfter(`users/${uid}/dailyActivity/${todayKey}`);
            if (data.currentStreak !== 1 || data.longestStreak !== 1 || dAfter?.status !== 'completed' || dAfter?.isComeback !== false) {
              return fail('PERMISSION_DENIED: invalid first-mission streak', path);
            }
          }
          if (data.historicalWeeksWon === 1 && !isValidClaimLink(uid, data.lastClaimId ?? null, false)) {
            return fail('PERMISSION_DENIED: forged initial win', path);
          }
        } else {
          if (data.longestStreak !== Math.max(prev.longestStreak, data.currentStreak)) {
            return fail('PERMISSION_DENIED: forged longestStreak', path);
          }
          const tPath = `users/${uid}/dailyActivity/${todayKey}`;
          if (data.totalCompletedMissions === prev.totalCompletedMissions + 1) {
            const dAfter = getAfter(tPath);
            if (dAfter?.status !== 'completed') return fail('PERMISSION_DENIED: missing completed daily', path);
            if (existsBefore(tPath) && getBefore(tPath)?.status !== 'rest') {
              return fail('PERMISSION_DENIED: already completed today', path);
            }
          }
          if (data.totalSquadContributions === prev.totalSquadContributions + 1) {
            if (data.totalCompletedMissions !== prev.totalCompletedMissions + 1 || getAfter(tPath)?.squadCreditGranted !== true) {
              return fail('PERMISSION_DENIED: invalid squad contrib delta', path);
            }
          }
          if (data.comebacks === prev.comebacks + 1) {
            if (
              data.totalCompletedMissions !== prev.totalCompletedMissions + 1 ||
              getAfter(tPath)?.isComeback !== true ||
              !isEligibleComebackFromStats(uid, prev.totalCompletedMissions, prev.lastCompletedDateKey)
            ) {
              return fail('PERMISSION_DENIED: forged comeback increment', path);
            }
          }
          if (data.pulsesSent === prev.pulsesSent + 1) {
            if (getAfter(tPath)?.pulseSent !== true || getBefore(tPath)?.pulseSent !== false) {
              return fail('PERMISSION_DENIED: invalid pulsesSent delta', path);
            }
          }
          if (data.pulsesReceived === prev.pulsesReceived + 1) {
            if (!isValidPulseAckTransition(uid, data.lastAckSquadId ?? null, data.lastAckPulseId ?? null)) {
              return fail('PERMISSION_DENIED: forged pulsesReceived', path);
            }
          }
          const prevClaimId = prev.lastClaimId ?? null;
          const nextClaimId = data.lastClaimId ?? null;
          if (data.historicalWeeksWon === prev.historicalWeeksWon) {
            if (nextClaimId !== prevClaimId) {
              if (prev.historicalWeeksWon < 1 || !isValidClaimLink(uid, nextClaimId, true)) {
                return fail('PERMISSION_DENIED: invalid legacy reconcile link', path);
              }
            }
          } else if (data.historicalWeeksWon === prev.historicalWeeksWon + 1) {
            if (!isValidClaimLink(uid, nextClaimId, false)) {
              return fail('PERMISSION_DENIED: forged historicalWeeksWon', path);
            }
          } else {
            return fail('PERMISSION_DENIED: invalid historicalWeeksWon delta', path);
          }

          if (data.currentStreak > prev.currentStreak) {
            if (data.totalCompletedMissions !== prev.totalCompletedMissions + 1) {
              return fail('PERMISSION_DENIED: streak jump without mission', path);
            }
            if (data.currentStreak !== 1) {
              if (data.currentStreak !== prev.currentStreak + 1 || !isStreakContinuityValid(uid)) {
                return fail('PERMISSION_DENIED: streak jump without yesterday continuity', path);
              }
            }
          }
        }
        endOp(path);
        continue;
      }

      // /users/{userId}/claimedTrophies/{claimId}
      if (parts[0] === 'users' && parts[2] === 'claimedTrophies' && parts.length === 4) {
        const uid = parts[1];
        const claimId = parts[3];
        if (uid !== authUid || prev !== undefined || data === null) {
          return fail('PERMISSION_DENIED: duplicate or unauthorized claim', path);
        }
        if (!isValidClaimedTrophyPayload(data, uid, claimId) || data.claimedAt !== NOW) {
          return fail('PERMISSION_DENIED: invalid claim payload', path);
        }
        const wAfter = getAfter(`squads/${data.squadId}/weeks/${data.weekStartKey}`);
        const cAfter = getAfter(`squads/${data.squadId}/weeks/${data.weekStartKey}/credits/${uid}_${data.proofDateKey}`);
        const sPath = `users/${uid}/fitnessStats/summary`;
        const sAfter = getAfter(sPath);
        const sExists = existsBefore(sPath);
        const prevWins = sExists ? getBefore(sPath).historicalWeeksWon : 0;
        const isLegacy = isLegacyThresholdCrosser(uid, data.squadId, data.weekStartKey);
        const isReconcile = Boolean(data.reconciledLegacy ?? false);

        if (
          !isSquadMember(data.squadId) ||
          wAfter?.trophyUnlocked !== true ||
          cAfter?.uid !== uid ||
          cAfter?.squadId !== data.squadId ||
          cAfter?.weekStartKey !== data.weekStartKey ||
          cAfter?.dateKey !== data.proofDateKey ||
          sAfter?.lastClaimId !== claimId ||
          !sAfter?.unlockedBadgeIds?.includes('squad-champion') ||
          sAfter?.updatedAt !== NOW
        ) {
          return fail('PERMISSION_DENIED: claim proof mismatch', path);
        }

        if (!isReconcile) {
          if (isLegacy) return fail('PERMISSION_DENIED: legacy threshold-crosser cannot increment +1', path);
          if (sAfter.historicalWeeksWon !== prevWins + 1) return fail('PERMISSION_DENIED: expected +1 win', path);
        } else {
          if (!isLegacy || !sExists || prevWins < 1 || sAfter.historicalWeeksWon !== prevWins) {
            return fail('PERMISSION_DENIED: invalid legacy reconciliation', path);
          }
        }
        endOp(path);
        continue;
      }

      // /squads/{squadId}/weeks/{weekStartKey}
      if (parts[0] === 'squads' && parts[2] === 'weeks' && parts.length === 4) {
        const sq = parts[1];
        const wk = parts[3];
        if (!isSquadMember(sq)) return fail('PERMISSION_DENIED: week non-member', path);
        if (!prev) {
          getBefore(`squads/${sq}`);
          if (!existsAfter(`squads/${sq}/weeks/${wk}/credits/${authUid}_${todayKey}`)) {
            return fail('PERMISSION_DENIED: missing credit for new week', path);
          }
        } else if (data.completedContributions === prev.completedContributions + 1) {
          if (!existsAfter(`squads/${sq}/weeks/${wk}/credits/${authUid}_${todayKey}`)) {
            return fail('PERMISSION_DENIED: missing credit for week update', path);
          }
        }
        endOp(path);
        continue;
      }

      // /squads/{squadId}/weeks/{weekStartKey}/credits/{creditId}
      if (parts[0] === 'squads' && parts[2] === 'weeks' && parts[4] === 'credits' && parts.length === 6) {
        const sq = parts[1];
        const wk = parts[3];
        if (!isSquadMember(sq)) return fail('PERMISSION_DENIED: credit non-member', path);
        const dAfter = getAfter(`users/${authUid}/dailyActivity/${todayKey}`);
        const wPath = `squads/${sq}/weeks/${wk}`;
        const wAfter = getAfter(wPath);
        const expectedCount = existsBefore(wPath) ? getBefore(wPath).completedContributions + 1 : 1;
        if (dAfter?.squadId !== sq || dAfter?.squadCreditGranted !== true || wAfter?.completedContributions !== expectedCount) {
          return fail('PERMISSION_DENIED: credit mismatch', path);
        }
        endOp(path);
        continue;
      }

      // /squads/{squadId}/pulses/{pulseId}
      if (parts[0] === 'squads' && parts[2] === 'pulses' && parts.length === 4) {
        const sq = parts[1];
        if (!isSquadMember(sq)) return fail('PERMISSION_DENIED: pulse non-member', path);
        if (!prev) {
          existsBefore(`squads/${sq}/members/${data.recipientUid}`);
          const dBefore = getBefore(`users/${authUid}/dailyActivity/${todayKey}`);
          const dAfter = getAfter(`users/${authUid}/dailyActivity/${todayKey}`);
          if (dBefore?.pulseSent !== false || dAfter?.pulseSent !== true) {
            return fail('PERMISSION_DENIED: pulse dailyActivity mismatch', path);
          }
        } else {
          if (prev.recipientUid !== authUid || prev.status !== 'sent' || data.status !== 'acknowledged' || NOW >= prev.expiresAt) {
            return fail('PERMISSION_DENIED: invalid pulse ack', path);
          }
        }
        endOp(path);
        continue;
      }

      // /squads/{squadId}/activity/{eventId} (let-bound helpers)
      if (parts[0] === 'squads' && parts[2] === 'activity' && parts.length === 4) {
        const sq = parts[1];
        if (prev || !data || data.actorUid !== authUid) return fail('PERMISSION_DENIED: invalid activity', path);
        if (data.type === 'mission' || data.type === 'comeback') {
          const cPath = `squads/${sq}/weeks/${weekStartKey}/credits/${authUid}_${todayKey}`;
          if (!isSquadMember(sq) || existsBefore(cPath) || getAfter(cPath)?.creditedAt !== NOW) {
            return fail('PERMISSION_DENIED: invalid mission activity', path);
          }
        } else if (data.type === 'pulse') {
          const pPath = `squads/${sq}/pulses/${authUid}_${todayKey}`;
          if (!isSquadMember(sq) || existsBefore(pPath) || getAfter(pPath)?.createdAt !== NOW) {
            return fail('PERMISSION_DENIED: invalid pulse activity', path);
          }
        } else if (data.type === 'trophy') {
          const wPath = `squads/${sq}/weeks/${weekStartKey}`;
          const cPath = `squads/${sq}/weeks/${weekStartKey}/credits/${authUid}_${todayKey}`;
          const wNotWon = !existsBefore(wPath) || getBefore(wPath)?.trophyUnlocked === false;
          if (!isSquadMember(sq) || !wNotWon || getAfter(wPath)?.trophyUnlocked !== true || existsBefore(cPath) || getAfter(cPath)?.creditedAt !== NOW) {
            return fail('PERMISSION_DENIED: invalid trophy activity', path);
          }
        } else if (data.type === 'join') {
          const mPath = `squads/${sq}/members/${authUid}`;
          if (existsBefore(mPath) || !existsAfter(mPath) || getAfter(mPath)?.joinedAt !== NOW) {
            return fail('PERMISSION_DENIED: invalid join activity', path);
          }
        }
        endOp(path);
        continue;
      }

      endOp(path);
    }

    const maxOpCached = Math.max(0, ...perOp.map((x) => x.cachedUniquePathStage));
    const maxOpRaw = Math.max(0, ...perOp.map((x) => x.rawCalls));

    if (maxOpCached > 10 || txPathStage.size > 20) {
      return {
        ok: false,
        error: `BUDGET_EXCEEDED: maxOpCached=${maxOpCached} txCached=${txPathStage.size}`,
        totalUniquePathStage: txPathStage.size,
        totalUniquePaths: txPaths.size,
        totalRawCalls,
        maxOpCached,
        maxOpRaw,
        perOp,
      };
    }

    for (const w of writes) {
      if (w.data === null) store.delete(w.path);
      else store.set(w.path, w.data);
    }

    return {
      ok: true,
      totalUniquePathStage: txPathStage.size,
      totalUniquePaths: txPaths.size,
      totalRawCalls,
      maxOpCached,
      maxOpRaw,
      perOp,
    };
  }

  return { store, executeTx, todayKey, weekStartKey, y1, y2, y3, y4 };
}

test('[PURE LOGIC + POLICY MODEL] Section 1: Legacy trophy reconciliation prevents double counting without resetting history', () => {
  const claimId = buildTrophyClaimId(SQUAD_1, WEEK);
  const mon = WEEK; // 2026-12-21
  const tue = shiftDateKey(WEEK, 1);

  const trophyEvent = {
    id: `trophy_${WEEK}`,
    squadId: SQUAD_1,
    type: 'trophy',
    actorUid: UID_A,
    actorNickname: 'Aarav',
    targetNickname: null,
    summary: 'Squad won!',
    createdAt: NOW - 86_400_000,
  };

  const pm = createPolicyModel({
    [`squads/${SQUAD_1}`]: { id: SQUAD_1, name: 'Owls', status: 'active', weeklyTarget: 2, memberCount: 2, maxMembers: 6 },
    [`squads/${SQUAD_1}/members/${UID_A}`]: { uid: UID_A, squadId: SQUAD_1, nickname: 'Aarav', role: 'owner' },
    [`squads/${SQUAD_1}/members/${UID_B}`]: { uid: UID_B, squadId: SQUAD_1, nickname: 'Diya', role: 'member' },
    [`squads/${SQUAD_1}/weeks/${WEEK}`]: { squadId: SQUAD_1, weekStartKey: WEEK, completedContributions: 2, target: 2, trophyUnlocked: true, trophyUnlockedAt: NOW - 86_400_000 },
    [`squads/${SQUAD_1}/weeks/${WEEK}/credits/${UID_A}_${tue}`]: { uid: UID_A, squadId: SQUAD_1, dateKey: tue, weekStartKey: WEEK, isComeback: false, durationSec: 120 },
    [`squads/${SQUAD_1}/weeks/${WEEK}/credits/${UID_B}_${mon}`]: { uid: UID_B, squadId: SQUAD_1, dateKey: mon, weekStartKey: WEEK, isComeback: false, durationSec: 120 },
    // Immutable Phase 2C trophy event proves UID_A already received +1 when crossing threshold
    [`squads/${SQUAD_1}/activity/trophy_${WEEK}`]: trophyEvent,
    [`users/${UID_A}/fitnessStats/summary`]: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 1, totalSquadContributions: 1, historicalWeeksWon: 1, unlockedBadgeIds: ['first-step', 'squad-champion'], updatedAt: NOW - 86_400_000 },
    [`users/${UID_B}/fitnessStats/summary`]: { ...createEmptyFitnessStats(UID_B), totalCompletedMissions: 1, totalSquadContributions: 1, historicalWeeksWon: 0, unlockedBadgeIds: ['first-step'], updatedAt: NOW - 86_400_000 },
  });

  // 1. UI hint detects UID_A needs reconciliation, UID_B gets normal +1 claim
  const hintA = findEligibleTrophyClaims({
    uid: UID_A,
    squad: { id: SQUAD_1, name: 'Owls', status: 'active' },
    weekDoc: pm.store.get(`squads/${SQUAD_1}/weeks/${WEEK}`),
    historyDocs: { [tue]: { uid: UID_A, squadId: SQUAD_1, weekStartKey: WEEK, dateKey: tue, status: 'completed', squadCreditGranted: true } },
    claimedMap: {},
    activityFeed: [trophyEvent] as any,
  });
  assert.equal(hintA.length, 1);
  assert.equal(hintA[0].isLegacyReconcileHint, true);

  const hintB = findEligibleTrophyClaims({
    uid: UID_B,
    squad: { id: SQUAD_1, name: 'Owls', status: 'active' },
    weekDoc: pm.store.get(`squads/${SQUAD_1}/weeks/${WEEK}`),
    historyDocs: { [mon]: { uid: UID_B, squadId: SQUAD_1, weekStartKey: WEEK, dateKey: mon, status: 'completed', squadCreditGranted: true } },
    claimedMap: {},
    activityFeed: [trophyEvent] as any,
  });
  assert.equal(hintB.length, 1);
  assert.equal(hintB[0].isLegacyReconcileHint, false);

  // 2. Legacy threshold-crosser trying to claim +1 is DENIED
  const forgedPlusOne = pm.executeTx(UID_A, [
    { path: `users/${UID_A}/claimedTrophies/${claimId}`, data: { claimId, uid: UID_A, squadId: SQUAD_1, weekStartKey: WEEK, proofDateKey: tue, reconciledLegacy: false, claimedAt: NOW } },
    { path: `users/${UID_A}/fitnessStats/summary`, data: { ...pm.store.get(`users/${UID_A}/fitnessStats/summary`), historicalWeeksWon: 2, lastClaimId: claimId, updatedAt: NOW } },
  ]);
  assert.equal(forgedPlusOne.ok, false);

  // 3. Legacy threshold-crosser reconciling with reconciledLegacy: true is ALLOWED (+0, no double count!)
  const reconcileTxData = computeTrophyClaimTransition({
    uid: UID_A,
    squadId: SQUAD_1,
    weekStartKey: WEEK,
    proofDateKey: tue,
    existingClaim: null,
    existingStats: pm.store.get(`users/${UID_A}/fitnessStats/summary`),
    weekDoc: pm.store.get(`squads/${SQUAD_1}/weeks/${WEEK}`),
    creditDoc: pm.store.get(`squads/${SQUAD_1}/weeks/${WEEK}/credits/${UID_A}_${tue}`),
    trophyEventDoc: trophyEvent as any,
  });
  assert.equal(reconcileTxData.eligible, true);
  assert.equal(reconcileTxData.reconciledLegacy, true);
  assert.equal(reconcileTxData.nextStats.historicalWeeksWon, 1);

  const reconcileRes = pm.executeTx(UID_A, [
    { path: `users/${UID_A}/claimedTrophies/${claimId}`, data: { ...reconcileTxData.claim, claimedAt: NOW } },
    { path: `users/${UID_A}/fitnessStats/summary`, data: { ...reconcileTxData.nextStats, updatedAt: NOW } },
  ]);
  assert.equal(reconcileRes.ok, true, reconcileRes.error);
  assert.equal(pm.store.get(`users/${UID_A}/fitnessStats/summary`).historicalWeeksWon, 1);

  // 4. Duplicate reconciled claim is DENIED
  const dupReconcile = pm.executeTx(UID_A, [
    { path: `users/${UID_A}/claimedTrophies/${claimId}`, data: { ...reconcileTxData.claim, claimedAt: NOW } },
    { path: `users/${UID_A}/fitnessStats/summary`, data: { ...reconcileTxData.nextStats, updatedAt: NOW } },
  ]);
  assert.equal(dupReconcile.ok, false);

  // 5. Non-crossing legacy contributor UID_B claims normally (0 -> 1)
  const peerTxData = computeTrophyClaimTransition({
    uid: UID_B,
    squadId: SQUAD_1,
    weekStartKey: WEEK,
    proofDateKey: mon,
    existingClaim: null,
    existingStats: pm.store.get(`users/${UID_B}/fitnessStats/summary`),
    weekDoc: pm.store.get(`squads/${SQUAD_1}/weeks/${WEEK}`),
    creditDoc: pm.store.get(`squads/${SQUAD_1}/weeks/${WEEK}/credits/${UID_B}_${mon}`),
    trophyEventDoc: trophyEvent as any,
  });
  assert.equal(peerTxData.eligible, true);
  assert.equal(peerTxData.reconciledLegacy, false);
  assert.equal(peerTxData.nextStats.historicalWeeksWon, 1);

  const peerRes = pm.executeTx(UID_B, [
    { path: `users/${UID_B}/claimedTrophies/${claimId}`, data: { ...peerTxData.claim, claimedAt: NOW } },
    { path: `users/${UID_B}/fitnessStats/summary`, data: { ...peerTxData.nextStats, updatedAt: NOW } },
  ]);
  assert.equal(peerRes.ok, true, peerRes.error);
  assert.equal(pm.store.get(`users/${UID_B}/fitnessStats/summary`).historicalWeeksWon, 1);

  // 6. Concurrent duplicate claim returns alreadyClaimed: true
  const concurrentDup = computeTrophyClaimTransition({
    uid: UID_B,
    squadId: SQUAD_1,
    weekStartKey: WEEK,
    proofDateKey: mon,
    existingClaim: pm.store.get(`users/${UID_B}/claimedTrophies/${claimId}`),
    existingStats: pm.store.get(`users/${UID_B}/fitnessStats/summary`),
    weekDoc: pm.store.get(`squads/${SQUAD_1}/weeks/${WEEK}`),
    creditDoc: pm.store.get(`squads/${SQUAD_1}/weeks/${WEEK}/credits/${UID_B}_${mon}`),
    trophyEventDoc: trophyEvent as any,
  });
  assert.equal(concurrentDup.eligible, false);
  assert.equal(concurrentDup.alreadyClaimed, true);

  // 7. Existing badge with corrupted stats (currentWins < 1) refuses reconciliation
  const refusedReconcile = computeTrophyClaimTransition({
    uid: UID_A,
    squadId: SQUAD_1,
    weekStartKey: WEEK,
    proofDateKey: tue,
    existingClaim: null,
    existingStats: { ...createEmptyFitnessStats(UID_A), historicalWeeksWon: 0, unlockedBadgeIds: ['squad-champion'] },
    weekDoc: pm.store.get(`squads/${SQUAD_1}/weeks/${WEEK}`),
    creditDoc: pm.store.get(`squads/${SQUAD_1}/weeks/${WEEK}/credits/${UID_A}_${tue}`),
    trophyEventDoc: trophyEvent as any,
  });
  assert.equal(refusedReconcile.eligible, false);
});

test('[PURE LOGIC + POLICY MODEL] Section 2: Comeback Spark Cases A-G + zero false denial on legitimate 6-day comeback', () => {
  const cases: Array<{
    name: string;
    lastCompletedOffset: number | null;
    historyOffsets: Record<number, 'completed' | 'rest'>;
    todayWasRest?: boolean;
    expectedApp: boolean;
    expectedRule: boolean;
    exact: boolean;
  }> = [
    { name: 'Case A: -3, M, M', lastCompletedOffset: -3, historyOffsets: { [-3]: 'completed' }, expectedApp: true, expectedRule: true, exact: true },
    { name: 'Case B: -3, R, M', lastCompletedOffset: -3, historyOffsets: { [-3]: 'completed', [-2]: 'rest' }, expectedApp: false, expectedRule: false, exact: true },
    { name: 'Case C: -4, R, R, M (FIXED in 2C.2A.1)', lastCompletedOffset: -4, historyOffsets: { [-4]: 'completed', [-3]: 'rest', [-2]: 'rest' }, expectedApp: false, expectedRule: false, exact: true },
    { name: 'Case D: -4, M, R, M', lastCompletedOffset: -4, historyOffsets: { [-4]: 'completed', [-2]: 'rest' }, expectedApp: true, expectedRule: true, exact: true },
    { name: 'Case E: no previous completed mission', lastCompletedOffset: null, historyOffsets: {}, expectedApp: false, expectedRule: false, exact: true },
    { name: 'Case F: -10, R x8, M (documented 5+ day boundary)', lastCompletedOffset: -10, historyOffsets: { [-10]: 'completed', [-9]: 'rest', [-8]: 'rest', [-7]: 'rest', [-6]: 'rest', [-5]: 'rest', [-4]: 'rest', [-3]: 'rest', [-2]: 'rest' }, expectedApp: false, expectedRule: true, exact: false },
    { name: 'Case F2: -6, M, M, R, R, R (no false denial)', lastCompletedOffset: -6, historyOffsets: { [-6]: 'completed', [-3]: 'rest', [-2]: 'rest', [-1]: 'rest' }, expectedApp: true, expectedRule: true, exact: true },
    { name: 'Case G: -3, M, M, today rest -> completed', lastCompletedOffset: -3, historyOffsets: { [-3]: 'completed' }, todayWasRest: true, expectedApp: true, expectedRule: true, exact: true },
  ];

  for (const c of cases) {
    const historyMap: Record<string, string> = {};
    const initialDocs: Record<string, any> = {};
    for (const [offsetStr, st] of Object.entries(c.historyOffsets)) {
      const k = shiftDateKey(TODAY, Number(offsetStr));
      historyMap[k] = st;
      initialDocs[`users/${UID_A}/dailyActivity/${k}`] = { uid: UID_A, dateKey: k, status: st };
    }
    const lastCompletedDateKey = c.lastCompletedOffset === null ? null : shiftDateKey(TODAY, c.lastCompletedOffset);
    if (c.todayWasRest) {
      historyMap[TODAY] = 'rest';
      initialDocs[`users/${UID_A}/dailyActivity/${TODAY}`] = { uid: UID_A, dateKey: TODAY, status: 'rest' };
    }

    const appResult = isComebackEligibleFromHistory(historyMap, lastCompletedDateKey, TODAY);
    assert.equal(appResult, c.expectedApp, `${c.name} app mismatch`);

    const totalDone = c.lastCompletedOffset === null ? 0 : 1;
    initialDocs[`users/${UID_A}/fitnessStats/summary`] = {
      ...createEmptyFitnessStats(UID_A),
      totalCompletedMissions: totalDone,
      lastActiveDateKey: lastCompletedDateKey,
      lastCompletedDateKey,
      updatedAt: NOW - 86_400_000,
    };

    const pm = createPolicyModel(initialDocs, TODAY);
    const ruleResult = pm.executeTx(UID_A, [
      { path: `users/${UID_A}/dailyActivity/${TODAY}`, data: { uid: UID_A, dateKey: TODAY, weekStartKey: WEEK, status: 'completed', isComeback: true, squadId: null, squadCreditGranted: false } },
      {
        path: `users/${UID_A}/fitnessStats/summary`,
        data: {
          ...pm.store.get(`users/${UID_A}/fitnessStats/summary`),
          totalCompletedMissions: totalDone + 1,
          comebacks: 1,
          currentStreak: 1,
          longestStreak: 1,
          lastActiveDateKey: TODAY,
          lastCompletedDateKey: TODAY,
          unlockedBadgeIds: ['first-step', 'comeback-champion'],
          updatedAt: NOW,
        },
      },
    ]);
    assert.equal(ruleResult.ok, c.expectedRule, `${c.name} rule mismatch (${ruleResult.error})`);
  }

  // Unsupported comeback-champion badge without comebacks >= 1 is DENIED
  const pmBad = createPolicyModel({
    [`users/${UID_A}/fitnessStats/summary`]: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 1, lastCompletedDateKey: shiftDateKey(TODAY, -1), updatedAt: NOW - 10_000 },
  });
  const badBadge = pmBad.executeTx(UID_A, [
    {
      path: `users/${UID_A}/fitnessStats/summary`,
      data: { ...pmBad.store.get(`users/${UID_A}/fitnessStats/summary`), unlockedBadgeIds: ['first-step', 'comeback-champion'], updatedAt: NOW },
    },
  ]);
  assert.equal(badBadge.ok, false);
});

test('[PURE LOGIC + POLICY MODEL] Section 3: Streak integrity (jumps, rest continuity, reset, first mission, 40->41)', () => {
  const y1 = shiftDateKey(TODAY, -1);
  const y2 = shiftDateKey(TODAY, -2);
  const y3 = shiftDateKey(TODAY, -3);

  // Pure logic: multiple consecutive rest days preserve streak
  const restChain = { [y3]: 'completed', [y2]: 'rest', [y1]: 'rest', [TODAY]: 'completed' };
  assert.equal(computeStreakFromHistory(restChain, TODAY).currentStreak, 2);

  // Policy model: arbitrary currentStreak jump 1 -> 5 DENIED
  const pmJump = createPolicyModel({
    [`users/${UID_A}/dailyActivity/${y1}`]: { status: 'completed' },
    [`users/${UID_A}/fitnessStats/summary`]: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 1, currentStreak: 1, longestStreak: 1, lastCompletedDateKey: y1, updatedAt: NOW - 10_000 },
  });
  assert.equal(
    pmJump.executeTx(UID_A, [
      { path: `users/${UID_A}/dailyActivity/${TODAY}`, data: { uid: UID_A, dateKey: TODAY, status: 'completed', isComeback: false, squadCreditGranted: false } },
      { path: `users/${UID_A}/fitnessStats/summary`, data: { ...pmJump.store.get(`users/${UID_A}/fitnessStats/summary`), totalCompletedMissions: 2, currentStreak: 5, longestStreak: 5, lastCompletedDateKey: TODAY, updatedAt: NOW } },
    ]).ok,
    false
  );

  // Policy model: forged longestStreak 1 -> 99 DENIED
  assert.equal(
    pmJump.executeTx(UID_A, [
      { path: `users/${UID_A}/fitnessStats/summary`, data: { ...pmJump.store.get(`users/${UID_A}/fitnessStats/summary`), longestStreak: 99, updatedAt: NOW } },
    ]).ok,
    false
  );

  // Policy model: missed yesterday -> 1 -> 2 DENIED, reset to 1 ALLOWED
  const pmMiss = createPolicyModel({
    [`users/${UID_A}/fitnessStats/summary`]: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 1, currentStreak: 1, longestStreak: 1, lastCompletedDateKey: y2, updatedAt: NOW - 10_000 },
  });
  assert.equal(
    pmMiss.executeTx(UID_A, [
      { path: `users/${UID_A}/dailyActivity/${TODAY}`, data: { uid: UID_A, dateKey: TODAY, status: 'completed', isComeback: false, squadCreditGranted: false } },
      { path: `users/${UID_A}/fitnessStats/summary`, data: { ...pmMiss.store.get(`users/${UID_A}/fitnessStats/summary`), totalCompletedMissions: 2, currentStreak: 2, longestStreak: 2, lastCompletedDateKey: TODAY, updatedAt: NOW } },
    ]).ok,
    false
  );
  assert.equal(
    pmMiss.executeTx(UID_A, [
      { path: `users/${UID_A}/dailyActivity/${TODAY}`, data: { uid: UID_A, dateKey: TODAY, status: 'completed', isComeback: false, squadCreditGranted: false } },
      { path: `users/${UID_A}/fitnessStats/summary`, data: { ...pmMiss.store.get(`users/${UID_A}/fitnessStats/summary`), totalCompletedMissions: 2, currentStreak: 1, longestStreak: 1, lastCompletedDateKey: TODAY, updatedAt: NOW } },
    ]).ok,
    true
  );

  // Policy model: first-ever mission (0,0 and 1,1 allowed; 1,2 denied)
  const pmFirst = createPolicyModel({});
  assert.equal(
    pmFirst.executeTx(UID_A, [
      { path: `users/${UID_A}/dailyActivity/${TODAY}`, data: { uid: UID_A, dateKey: TODAY, status: 'completed', isComeback: false, squadCreditGranted: false } },
      { path: `users/${UID_A}/fitnessStats/summary`, data: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 1, currentStreak: 1, longestStreak: 2, lastCompletedDateKey: TODAY, updatedAt: NOW } },
    ]).ok,
    false
  );
  assert.equal(
    pmFirst.executeTx(UID_A, [
      { path: `users/${UID_A}/dailyActivity/${TODAY}`, data: { uid: UID_A, dateKey: TODAY, status: 'completed', isComeback: false, squadCreditGranted: false } },
      { path: `users/${UID_A}/fitnessStats/summary`, data: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 1, currentStreak: 1, longestStreak: 1, lastCompletedDateKey: TODAY, updatedAt: NOW } },
    ]).ok,
    true
  );

  // Policy model: rest-day conversion + existing historical streak 40 -> 41 ALLOWED
  const pm40 = createPolicyModel({
    [`users/${UID_A}/dailyActivity/${TODAY}`]: { uid: UID_A, dateKey: TODAY, status: 'rest' },
    [`users/${UID_A}/dailyActivity/${y1}`]: { uid: UID_A, dateKey: y1, status: 'rest' },
    [`users/${UID_A}/fitnessStats/summary`]: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 40, currentStreak: 40, longestStreak: 40, lastCompletedDateKey: y2, updatedAt: NOW - 10_000 },
  });
  assert.equal(
    pm40.executeTx(UID_A, [
      { path: `users/${UID_A}/dailyActivity/${TODAY}`, data: { uid: UID_A, dateKey: TODAY, status: 'completed', isComeback: false, squadCreditGranted: false } },
      { path: `users/${UID_A}/fitnessStats/summary`, data: { ...pm40.store.get(`users/${UID_A}/fitnessStats/summary`), totalCompletedMissions: 41, currentStreak: 41, longestStreak: 41, lastCompletedDateKey: TODAY, updatedAt: NOW } },
    ]).ok,
    true
  );
});

test('[POLICY MODEL] Section 4: Rule-access budgets for all 9 transactions (A-I) respect <= 10/op and <= 20/tx', () => {
  const claimId = buildTrophyClaimId(SQUAD_1, WEEK);
  const y1 = shiftDateKey(TODAY, -1);
  const y4 = shiftDateKey(TODAY, -4);
  const msg = PRESET_PULSE_MESSAGES[0];

  // A: Standard mission completion (no squad, no streak cont.)
  const txA = createPolicyModel({
    [`users/${UID_A}/fitnessStats/summary`]: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 1, currentStreak: 1, longestStreak: 1, lastCompletedDateKey: shiftDateKey(TODAY, -2), updatedAt: NOW - 1000 },
  }).executeTx(UID_A, [
    { path: `users/${UID_A}/dailyActivity/${TODAY}`, data: { uid: UID_A, dateKey: TODAY, status: 'completed', isComeback: false, squadCreditGranted: false } },
    { path: `users/${UID_A}/fitnessStats/summary`, data: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 2, currentStreak: 1, longestStreak: 1, lastCompletedDateKey: TODAY, updatedAt: NOW } },
  ]);

  // B: Mission completion with streak continuation (y1)
  const txB = createPolicyModel({
    [`users/${UID_A}/dailyActivity/${y1}`]: { status: 'completed' },
    [`users/${UID_A}/fitnessStats/summary`]: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 1, currentStreak: 1, longestStreak: 1, lastCompletedDateKey: y1, updatedAt: NOW - 1000 },
  }).executeTx(UID_A, [
    { path: `users/${UID_A}/dailyActivity/${TODAY}`, data: { uid: UID_A, dateKey: TODAY, status: 'completed', isComeback: false, squadCreditGranted: false } },
    { path: `users/${UID_A}/fitnessStats/summary`, data: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 2, currentStreak: 2, longestStreak: 2, lastCompletedDateKey: TODAY, updatedAt: NOW } },
  ]);

  // C: Comeback mission completion (y4 worst-case: y1, y2, y3 checks)
  const txC = createPolicyModel({
    [`users/${UID_A}/dailyActivity/${y4}`]: { status: 'completed' },
    [`users/${UID_A}/fitnessStats/summary`]: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 1, currentStreak: 1, longestStreak: 1, lastCompletedDateKey: y4, updatedAt: NOW - 1000 },
  }).executeTx(UID_A, [
    { path: `users/${UID_A}/dailyActivity/${TODAY}`, data: { uid: UID_A, dateKey: TODAY, status: 'completed', isComeback: true, squadCreditGranted: false } },
    { path: `users/${UID_A}/fitnessStats/summary`, data: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 2, comebacks: 1, currentStreak: 1, longestStreak: 1, lastCompletedDateKey: TODAY, unlockedBadgeIds: ['first-step', 'comeback-champion'], updatedAt: NOW } },
  ]);

  // D: Trophy-winning mission with automatic claim (existing week)
  const baseSquadDocs = {
    [`squads/${SQUAD_1}`]: { id: SQUAD_1, name: 'Owls', status: 'active', weeklyTarget: 2, memberCount: 2, maxMembers: 6 },
    [`squads/${SQUAD_1}/members/${UID_A}`]: { uid: UID_A, squadId: SQUAD_1, nickname: 'Aarav', role: 'owner' },
    [`squads/${SQUAD_1}/members/${UID_B}`]: { uid: UID_B, squadId: SQUAD_1, nickname: 'Diya', role: 'member' },
    [`squads/${SQUAD_1}/weeks/${WEEK}`]: { squadId: SQUAD_1, weekStartKey: WEEK, completedContributions: 1, target: 2, trophyUnlocked: false, trophyUnlockedAt: null },
  };
  const txD = createPolicyModel({
    ...baseSquadDocs,
    [`users/${UID_A}/fitnessStats/summary`]: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 1, totalSquadContributions: 1, currentStreak: 1, longestStreak: 1, lastCompletedDateKey: y1, unlockedBadgeIds: ['first-step'], updatedAt: NOW - 1000 },
    [`users/${UID_A}/dailyActivity/${y1}`]: { status: 'completed' },
  }).executeTx(UID_A, [
    { path: `users/${UID_A}/dailyActivity/${TODAY}`, data: { uid: UID_A, dateKey: TODAY, weekStartKey: WEEK, status: 'completed', isComeback: false, squadId: SQUAD_1, squadCreditGranted: true } },
    { path: `users/${UID_A}/fitnessStats/summary`, data: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 2, totalSquadContributions: 2, currentStreak: 2, longestStreak: 2, lastCompletedDateKey: TODAY, historicalWeeksWon: 1, lastClaimId: claimId, unlockedBadgeIds: ['first-step', 'squad-champion'], updatedAt: NOW } },
    { path: `users/${UID_A}/claimedTrophies/${claimId}`, data: { claimId, uid: UID_A, squadId: SQUAD_1, weekStartKey: WEEK, proofDateKey: TODAY, reconciledLegacy: false, claimedAt: NOW } },
    { path: `squads/${SQUAD_1}/weeks/${WEEK}`, data: { squadId: SQUAD_1, weekStartKey: WEEK, completedContributions: 2, target: 2, trophyUnlocked: true, trophyUnlockedAt: NOW } },
    { path: `squads/${SQUAD_1}/weeks/${WEEK}/credits/${UID_A}_${TODAY}`, data: { uid: UID_A, squadId: SQUAD_1, dateKey: TODAY, weekStartKey: WEEK, isComeback: false, durationSec: 120, creditedAt: NOW } },
    { path: `squads/${SQUAD_1}/activity/mission_${UID_A}_${TODAY}`, data: { id: `mission_${UID_A}_${TODAY}`, squadId: SQUAD_1, type: 'mission', actorUid: UID_A, actorNickname: 'Aarav', targetNickname: null, summary: 'Mission complete', createdAt: NOW } },
    { path: `squads/${SQUAD_1}/activity/trophy_${WEEK}`, data: { id: `trophy_${WEEK}`, squadId: SQUAD_1, type: 'trophy', actorUid: UID_A, actorNickname: 'Aarav', targetNickname: null, summary: 'Trophy unlocked', createdAt: NOW } },
  ]);

  // E: Worst-case comeback (y4) + trophy + claim + 2 activity events (new week create)
  const trE = computeMissionCompletionTransition({
    uid: UID_A,
    todayKey: TODAY,
    weekStartKey: WEEK,
    existingDaily: null,
    existingStats: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 1, totalSquadContributions: 1, currentStreak: 1, longestStreak: 1, lastCompletedDateKey: y4 },
    historyMap: { [y4]: 'completed' },
    squad: { id: SQUAD_1, name: 'Owls', status: 'active', weeklyTarget: 2 },
    existingWeek: { squadId: SQUAD_1, weekStartKey: WEEK, completedContributions: 1, target: 2, trophyUnlocked: false },
    mission: { id: 'm1', title: 'Quick Reset', durationMinutes: 2, totalSeconds: 120 },
    isComeback: true,
  });
  assert.equal((trE.daily as any)?.isComeback, true);
  assert.equal(trE.trophyUnlockedNow, true);

  const txE = createPolicyModel({
    ...baseSquadDocs,
    [`users/${UID_A}/dailyActivity/${y4}`]: { status: 'completed' },
    [`users/${UID_A}/fitnessStats/summary`]: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 1, totalSquadContributions: 1, currentStreak: 1, longestStreak: 1, lastCompletedDateKey: y4, unlockedBadgeIds: ['first-step'], updatedAt: NOW - 1000 },
  }).executeTx(UID_A, [
    { path: `users/${UID_A}/dailyActivity/${TODAY}`, data: { uid: UID_A, dateKey: TODAY, weekStartKey: WEEK, status: 'completed', isComeback: true, squadId: SQUAD_1, squadCreditGranted: true } },
    { path: `users/${UID_A}/fitnessStats/summary`, data: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 2, totalSquadContributions: 2, comebacks: 1, currentStreak: 1, longestStreak: 1, lastCompletedDateKey: TODAY, historicalWeeksWon: 1, lastClaimId: claimId, unlockedBadgeIds: ['first-step', 'comeback-champion', 'squad-champion'], updatedAt: NOW } },
    { path: `users/${UID_A}/claimedTrophies/${claimId}`, data: { claimId, uid: UID_A, squadId: SQUAD_1, weekStartKey: WEEK, proofDateKey: TODAY, reconciledLegacy: false, claimedAt: NOW } },
    { path: `squads/${SQUAD_1}/weeks/${WEEK}`, data: { squadId: SQUAD_1, weekStartKey: WEEK, completedContributions: 2, target: 2, trophyUnlocked: true, trophyUnlockedAt: NOW } },
    { path: `squads/${SQUAD_1}/weeks/${WEEK}/credits/${UID_A}_${TODAY}`, data: { uid: UID_A, squadId: SQUAD_1, dateKey: TODAY, weekStartKey: WEEK, isComeback: true, durationSec: 120, creditedAt: NOW } },
    { path: `squads/${SQUAD_1}/activity/mission_${UID_A}_${TODAY}`, data: { id: `mission_${UID_A}_${TODAY}`, squadId: SQUAD_1, type: 'comeback', actorUid: UID_A, actorNickname: 'Aarav', targetNickname: null, summary: 'Comeback spark', createdAt: NOW } },
    { path: `squads/${SQUAD_1}/activity/trophy_${WEEK}`, data: { id: `trophy_${WEEK}`, squadId: SQUAD_1, type: 'trophy', actorUid: UID_A, actorNickname: 'Aarav', targetNickname: null, summary: 'Trophy unlocked', createdAt: NOW } },
  ]);

  // F: Manual trophy claim (including legacy trophy_{wk} check)
  const txF = createPolicyModel({
    ...baseSquadDocs,
    [`squads/${SQUAD_1}/weeks/${WEEK}`]: { squadId: SQUAD_1, weekStartKey: WEEK, completedContributions: 2, target: 2, trophyUnlocked: true, trophyUnlockedAt: NOW - 1000 },
    [`squads/${SQUAD_1}/weeks/${WEEK}/credits/${UID_B}_${TODAY}`]: { uid: UID_B, squadId: SQUAD_1, dateKey: TODAY, weekStartKey: WEEK, isComeback: false, durationSec: 120 },
    [`squads/${SQUAD_1}/activity/trophy_${WEEK}`]: { id: `trophy_${WEEK}`, squadId: SQUAD_1, type: 'trophy', actorUid: UID_A },
    [`users/${UID_B}/fitnessStats/summary`]: { ...createEmptyFitnessStats(UID_B), totalCompletedMissions: 1, totalSquadContributions: 1, historicalWeeksWon: 0, unlockedBadgeIds: ['first-step'], updatedAt: NOW - 1000 },
  }).executeTx(UID_B, [
    { path: `users/${UID_B}/claimedTrophies/${claimId}`, data: { claimId, uid: UID_B, squadId: SQUAD_1, weekStartKey: WEEK, proofDateKey: TODAY, reconciledLegacy: false, claimedAt: NOW } },
    { path: `users/${UID_B}/fitnessStats/summary`, data: { ...createEmptyFitnessStats(UID_B), totalCompletedMissions: 1, totalSquadContributions: 1, historicalWeeksWon: 1, lastClaimId: claimId, unlockedBadgeIds: ['first-step', 'squad-champion'], updatedAt: NOW } },
  ]);

  // G: Pulse send
  const pulseId = `${UID_A}_${TODAY}`;
  const txG = createPolicyModel({
    ...baseSquadDocs,
    [`users/${UID_A}/dailyActivity/${TODAY}`]: { uid: UID_A, dateKey: TODAY, status: 'completed', squadId: SQUAD_1, squadCreditGranted: true, pulseSent: false, pulseId: null },
    [`users/${UID_A}/fitnessStats/summary`]: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 1, totalSquadContributions: 1, pulsesSent: 0, unlockedBadgeIds: ['first-step'], updatedAt: NOW - 1000 },
  }).executeTx(UID_A, [
    { path: `squads/${SQUAD_1}/pulses/${pulseId}`, data: { id: pulseId, squadId: SQUAD_1, senderUid: UID_A, recipientUid: UID_B, messageId: msg.id, messageText: msg.text, status: 'sent', expiresAt: NOW + 86_400_000, createdAt: NOW } },
    { path: `users/${UID_A}/dailyActivity/${TODAY}`, data: { uid: UID_A, dateKey: TODAY, status: 'completed', squadId: SQUAD_1, squadCreditGranted: true, pulseSent: true, pulseId, updatedAt: NOW } },
    { path: `users/${UID_A}/fitnessStats/summary`, data: { ...createEmptyFitnessStats(UID_A), totalCompletedMissions: 1, totalSquadContributions: 1, pulsesSent: 1, unlockedBadgeIds: ['first-step', 'first-pulse'], updatedAt: NOW } },
    { path: `squads/${SQUAD_1}/activity/pulse_${UID_A}_${TODAY}`, data: { id: `pulse_${UID_A}_${TODAY}`, squadId: SQUAD_1, type: 'pulse', actorUid: UID_A, actorNickname: 'Aarav', targetNickname: 'Diya', summary: 'Passed pulse', createdAt: NOW } },
  ]);

  // H: Pulse acknowledgement
  const txH = createPolicyModel({
    ...baseSquadDocs,
    [`squads/${SQUAD_1}/pulses/${pulseId}`]: { id: pulseId, squadId: SQUAD_1, senderUid: UID_A, recipientUid: UID_B, status: 'sent', expiresAt: NOW + 86_400_000, acknowledgedAt: null },
    [`users/${UID_B}/fitnessStats/summary`]: { ...createEmptyFitnessStats(UID_B), pulsesReceived: 0, updatedAt: NOW - 1000 },
  }).executeTx(UID_B, [
    { path: `squads/${SQUAD_1}/pulses/${pulseId}`, data: { id: pulseId, squadId: SQUAD_1, senderUid: UID_A, recipientUid: UID_B, status: 'acknowledged', expiresAt: NOW + 86_400_000, acknowledgedAt: NOW } },
    { path: `users/${UID_B}/fitnessStats/summary`, data: { ...createEmptyFitnessStats(UID_B), pulsesReceived: 1, lastAckSquadId: SQUAD_1, lastAckPulseId: pulseId, updatedAt: NOW } },
  ]);

  // I: Squad join
  const txI = createPolicyModel({
    ...baseSquadDocs,
    [`squadInvites/${INVITE_1}`]: { code: INVITE_1, squadId: SQUAD_1, ownerUid: UID_A, status: 'active' },
  }).executeTx(UID_C, [
    { path: `squads/${SQUAD_1}`, data: { ...baseSquadDocs[`squads/${SQUAD_1}`], memberCount: 3, updatedAt: NOW } },
    { path: `squads/${SQUAD_1}/members/${UID_C}`, data: { uid: UID_C, squadId: SQUAD_1, nickname: 'Kabir', role: 'member', joinedInviteCode: INVITE_1, joinedAt: NOW } },
    { path: `memberships/${UID_C}`, data: { uid: UID_C, squadId: SQUAD_1, role: 'member', joinedAt: NOW, updatedAt: NOW } },
    { path: `squads/${SQUAD_1}/activity/join_${UID_C}_${NOW}`, data: { id: `join_${UID_C}_${NOW}`, squadId: SQUAD_1, type: 'join', actorUid: UID_C, actorNickname: 'Kabir', targetNickname: null, summary: 'Kabir joined.', createdAt: NOW } },
  ]);

  const results = [
    ['A: Standard mission', txA],
    ['B: Mission + streak cont.', txB],
    ['C: Comeback mission (y4)', txC],
    ['D: Trophy mission + claim', txD],
    ['E: Worst-case y4 comeback + trophy + claim', txE],
    ['F: Manual trophy claim', txF],
    ['G: Pulse send', txG],
    ['H: Pulse ack', txH],
    ['I: Squad join', txI],
  ] as const;

  for (const [label, r] of results) {
    assert.equal(r.ok, true, `${label} failed: ${r.error}`);
    assert.ok(r.maxOpCached <= 10, `${label} maxOpCached ${r.maxOpCached} > 10`);
    assert.ok(r.totalUniquePathStage <= 20, `${label} txCached ${r.totalUniquePathStage} > 20`);
    console.log(
      `BUDGET | ${label} | txCached=${r.totalUniquePathStage} | uniquePaths=${r.totalUniquePaths} | maxOpCached=${r.maxOpCached} | maxOpRaw=${r.maxOpRaw} | sumRaw=${r.totalRawCalls}`
    );
  }
});
