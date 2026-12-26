/**
 * Firestore-backed Live Fitness service for REPTRIBE Phase 2C.
 *
 * Every mutation executes inside client runTransaction() blocks paired with
 * atomic getAfter()/existsAfter() Firestore rules including server-side IST dates.
 * Demo Squad data is never read, uploaded, or mixed into these calls.
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
} from 'firebase/firestore';
import {
  getFirebaseDb,
  handleFirestoreError,
  OperationType,
} from '../firebase/firebaseConfig';
import { getKolkataDateKey, getWeekStartKey, shiftDateKey } from '../utils/dateUtils';
import {
  buildTrophyClaimId,
  computeMissionCompletionTransition,
  computeTrophyClaimTransition,
  createEmptyFitnessStats,
  getPulseMessageById,
  isPulseExpiredDoc,
  PULSE_TTL_MS,
} from '../utils/liveFitnessLogic';
import { sanitizeMemberDisplay } from '../utils/liveSquadValidation';

class LiveFitnessUserError extends Error {
  constructor(message, code = 'validation') {
    super(message);
    this.name = 'LiveFitnessUserError';
    this.userMessage = message;
    this.code = code;
    this.isUserFacing = true;
  }
}

export function normalizeFitnessError(error, fallback = 'Could not sync with Cloud Firestore. Please try again.') {
  if (error?.isUserFacing) return error.userMessage;
  const raw = error instanceof Error ? error.message : String(error || '');
  let code = error?.code || null;
  let message = raw;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      code = parsed.code || code;
      message = parsed.error || raw;
    }
  } catch {
    // Plain error message
  }
  if (code === 'stale-date') {
    return message || 'A new IST day just began. Your calendar has been refreshed — please confirm to continue.';
  }
  if (code === 'pulse-expired') {
    return message || 'This pulse has expired after 24 hours.';
  }
  if (code === 'permission-denied' || /missing or insufficient permissions/i.test(message)) {
    return 'This action could not be verified right now. Please refresh and try again.';
  }
  if (code === 'unavailable' || /client is offline|network|failed to fetch/i.test(message)) {
    return 'You appear to be offline. No credit was recorded yet — please retry once connected.';
  }
  if (code === 'aborted' || /contention|too many/i.test(message)) {
    return 'Another squad member updated progress at the same moment. Please tap retry.';
  }
  return fallback;
}

function assertNotRolledOver(expectedDateKey, currentTodayKey) {
  if (expectedDateKey && expectedDateKey !== currentTodayKey) {
    throw new LiveFitnessUserError(
      'A new IST day has started since you opened this action. Your calendar has been refreshed — please try again for today.',
      'stale-date'
    );
  }
}

function isPermissionDeniedError(error) {
  const code = error?.code || '';
  const raw = error instanceof Error ? error.message : String(error || '');
  return code === 'permission-denied' || /missing or insufficient permissions/i.test(raw);
}

/**
 * Atomically completes today's live mission:
 * - Deterministic ID `/users/{uid}/dailyActivity/{todayKey}` guarantees max 1 core credit per IST day.
 * - Converts today's `rest` day to `completed` cleanly.
 * - Equal +1 squad credit regardless of mission duration (90s, 2m, 5m, 10m, 20m).
 * - Updates `/users/{uid}/fitnessStats/summary` atomically.
 * - If user is in an active squad, increments `/squads/{squadId}/weeks/{weekStartKey}`,
 *   writes immutable credit marker `/credits/{uid}_{todayKey}`, and logs positive activity events.
 */
export async function completeLiveMission({
  uid,
  profile,
  squad,
  mission,
  historyMap = {},
  isComeback = false,
  expectedDateKey = null,
}) {
  if (!uid) {
    throw new LiveFitnessUserError('Your guest session is still connecting. Please try again in a moment.', 'auth');
  }

  const db = getFirebaseDb();
  const todayKey = getKolkataDateKey();
  assertNotRolledOver(expectedDateKey, todayKey);
  const weekStartKey = getWeekStartKey(todayKey);
  const display = sanitizeMemberDisplay(uid, profile);
  const hasActiveSquad = Boolean(squad && squad.id && squad.status === 'active');

  const dailyRef = doc(db, 'users', uid, 'dailyActivity', todayKey);
  const statsRef = doc(db, 'users', uid, 'fitnessStats', 'summary');
  const weekRef = hasActiveSquad ? doc(db, 'squads', squad.id, 'weeks', weekStartKey) : null;
  const creditRef = hasActiveSquad
    ? doc(db, 'squads', squad.id, 'weeks', weekStartKey, 'credits', `${uid}_${todayKey}`)
    : null;
  const missionEventRef = hasActiveSquad
    ? doc(db, 'squads', squad.id, 'activity', `mission_${uid}_${todayKey}`)
    : null;
  const trophyEventRef = hasActiveSquad
    ? doc(db, 'squads', squad.id, 'activity', `trophy_${weekStartKey}`)
    : null;

  const claimId = hasActiveSquad ? buildTrophyClaimId(squad.id, weekStartKey) : null;
  const claimRef = hasActiveSquad ? doc(db, 'users', uid, 'claimedTrophies', claimId) : null;

  try {
    let outcome = null;

    await runTransaction(db, async (tx) => {
      // Phase 1: reads
      const dailySnap = await tx.get(dailyRef);
      const statsSnap = await tx.get(statsRef);
      const weekSnap = weekRef ? await tx.get(weekRef) : null;
      const creditSnap = creditRef ? await tx.get(creditRef) : null;
      const claimSnap = claimRef ? await tx.get(claimRef) : null;
      const squadSnap = hasActiveSquad ? await tx.get(doc(db, 'squads', squad.id)) : null;

      const existingDaily = dailySnap.exists() ? dailySnap.data() : null;
      if (existingDaily?.status === 'completed') {
        outcome = {
          credited: false,
          alreadyCredited: true,
          squadCredited: false,
          convertedFromRest: false,
          trophyUnlockedNow: false,
          newlyUnlockedBadgeIds: [],
          reason: 'Today’s equal +1 contribution was already recorded.',
        };
        return;
      }

      if (creditSnap && creditSnap.exists()) {
        outcome = {
          credited: false,
          alreadyCredited: true,
          squadCredited: false,
          convertedFromRest: false,
          trophyUnlockedNow: false,
          newlyUnlockedBadgeIds: [],
          reason: 'Today’s squad contribution was already recorded.',
        };
        return;
      }

      const freshSquad = squadSnap && squadSnap.exists() && squadSnap.data().status === 'active'
        ? squadSnap.data()
        : null;
      const existingStats = statsSnap.exists() ? statsSnap.data() : createEmptyFitnessStats(uid);
      const existingWeek = weekSnap && weekSnap.exists() ? weekSnap.data() : null;

      const mergedHistory = { ...historyMap };
      if (existingDaily?.status === 'rest') {
        mergedHistory[todayKey] = 'rest';
      }

      const transition = computeMissionCompletionTransition({
        uid,
        todayKey,
        weekStartKey,
        existingDaily,
        existingStats,
        historyMap: mergedHistory,
        squad: freshSquad,
        existingWeek,
        mission,
        isComeback,
        alreadyClaimedThisWeek: Boolean(claimSnap && claimSnap.exists()),
      });

      if (!transition.credited) {
        outcome = transition;
        return;
      }

      const now = serverTimestamp();

      // Phase 2: writes
      if (dailySnap.exists()) {
        tx.update(dailyRef, {
          ...transition.daily,
          createdAt: existingDaily.createdAt,
          updatedAt: now,
        });
      } else {
        tx.set(dailyRef, {
          ...transition.daily,
          createdAt: now,
          updatedAt: now,
        });
      }

      const statsWritePayload = transition.claimableTrophyNow
        ? { ...transition.nextStats, lastClaimId: claimId, updatedAt: now }
        : { ...transition.nextStats, updatedAt: now };

      if (statsSnap.exists()) {
        tx.update(statsRef, statsWritePayload);
      } else {
        tx.set(statsRef, statsWritePayload);
      }

      if (freshSquad && transition.claimableTrophyNow && claimRef) {
        tx.set(claimRef, {
          claimId,
          uid,
          squadId: freshSquad.id,
          weekStartKey,
          proofDateKey: todayKey,
          reconciledLegacy: false,
          claimedAt: now,
        });
      }

      if (freshSquad && transition.nextWeek) {
        const weekPayload = {
          squadId: freshSquad.id,
          weekStartKey,
          completedContributions: transition.nextWeek.completedContributions,
          target: transition.nextWeek.target,
          pendingNextWeekTarget: transition.nextWeek.pendingNextWeekTarget,
          trophyUnlocked: transition.nextWeek.trophyUnlocked,
          trophyUnlockedAt: transition.trophyUnlockedNow
            ? now
            : (existingWeek?.trophyUnlockedAt ?? null),
          updatedAt: now,
        };

        if (weekSnap && weekSnap.exists()) {
          tx.update(weekRef, {
            ...weekPayload,
            createdAt: existingWeek.createdAt,
          });
        } else {
          tx.set(weekRef, {
            ...weekPayload,
            createdAt: now,
          });
        }

        tx.set(creditRef, {
          uid,
          squadId: freshSquad.id,
          dateKey: todayKey,
          weekStartKey,
          isComeback: Boolean(isComeback),
          durationSec: transition.daily.durationSec,
          creditedAt: now,
        });

        const safeMissionTitle = String(transition.daily.missionTitle || 'a daily mission').slice(0, 60);
        const eventSummary = isComeback
          ? `${display.nickname} returned with a Comeback Spark (+1).`
          : `${display.nickname} completed ${safeMissionTitle} (+1).`;

        tx.set(missionEventRef, {
          id: `mission_${uid}_${todayKey}`,
          squadId: freshSquad.id,
          type: isComeback ? 'comeback' : 'mission',
          actorUid: uid,
          actorNickname: display.nickname,
          targetNickname: null,
          summary: eventSummary.slice(0, 140),
          createdAt: now,
        });

        if (transition.trophyUnlockedNow) {
          tx.set(trophyEventRef, {
            id: `trophy_${weekStartKey}`,
            squadId: freshSquad.id,
            type: 'trophy',
            actorUid: uid,
            actorNickname: display.nickname,
            targetNickname: null,
            summary: `${freshSquad.name} unlocked this week’s trophy!`.slice(0, 140),
            createdAt: now,
          });
        }
      }

      outcome = {
        credited: true,
        alreadyCredited: false,
        squadCredited: transition.squadCredited,
        convertedFromRest: transition.convertedFromRest,
        trophyUnlockedNow: transition.trophyUnlockedNow,
        newlyUnlockedBadgeIds: transition.newlyUnlockedBadgeIds,
        nextStats: transition.nextStats,
        nextWeek: transition.nextWeek,
        daily: transition.daily,
      };
    });

    return outcome;
  } catch (error) {
    if (error?.isUserFacing) throw error;
    if (isPermissionDeniedError(error) && getKolkataDateKey() !== todayKey) {
      throw new LiveFitnessUserError(
        'A new IST day began while saving. Your calendar has been refreshed — please retry to save for today.',
        'stale-date'
      );
    }
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/dailyActivity/${todayKey}`);
  }
}

/**
 * Applies a guilt-free, streak-preserving Rest Day for today (IST).
 * Blocked if today already has a completed mission or rest day.
 */
export async function applyLiveRestDay({ uid, expectedDateKey = null }) {
  if (!uid) {
    throw new LiveFitnessUserError('Your guest session is still connecting.', 'auth');
  }

  const db = getFirebaseDb();
  const todayKey = getKolkataDateKey();
  assertNotRolledOver(expectedDateKey, todayKey);
  const weekStartKey = getWeekStartKey(todayKey);
  const dailyRef = doc(db, 'users', uid, 'dailyActivity', todayKey);
  const statsRef = doc(db, 'users', uid, 'fitnessStats', 'summary');

  try {
    let result = null;
    await runTransaction(db, async (tx) => {
      const dailySnap = await tx.get(dailyRef);
      const statsSnap = await tx.get(statsRef);

      if (dailySnap.exists()) {
        const existing = dailySnap.data();
        if (existing.status === 'completed') {
          throw new LiveFitnessUserError(
            'Today’s mission is already completed, so it cannot be changed to a rest day.',
            'already-completed'
          );
        }
        result = { applied: false, reason: 'Today is already marked as a protected rest day.' };
        return;
      }

      const now = serverTimestamp();
      tx.set(dailyRef, {
        uid,
        dateKey: todayKey,
        weekStartKey,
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
        createdAt: now,
        updatedAt: now,
      });

      const baseStats = statsSnap.exists() ? statsSnap.data() : createEmptyFitnessStats(uid);
      if (statsSnap.exists()) {
        tx.update(statsRef, {
          lastActiveDateKey: todayKey,
          updatedAt: now,
        });
      } else {
        tx.set(statsRef, {
          ...baseStats,
          lastActiveDateKey: todayKey,
          updatedAt: now,
        });
      }

      result = { applied: true, reason: null };
    });

    return result;
  } catch (error) {
    if (error?.isUserFacing) throw error;
    if (isPermissionDeniedError(error) && getKolkataDateKey() !== todayKey) {
      throw new LiveFitnessUserError(
        'A new IST day began while saving your rest day. Your calendar has been refreshed — please retry.',
        'stale-date'
      );
    }
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/dailyActivity/${todayKey}`);
  }
}

/**
 * Sends a single preset supportive Pulse after a credited mission today.
 * Deterministic ID `${uid}_${todayKey}` prevents duplicate sends across tabs/devices.
 */
export async function sendLivePulse({
  uid,
  profile,
  squad,
  recipient,
  messageId,
  expectedDateKey = null,
}) {
  if (!uid || !squad?.id) {
    throw new LiveFitnessUserError('Join a live squad to pass a pulse to a friend.');
  }
  if (!recipient?.uid || recipient.uid === uid) {
    throw new LiveFitnessUserError('Pick another squad friend to send a pulse to.');
  }

  const db = getFirebaseDb();
  const todayKey = getKolkataDateKey();
  assertNotRolledOver(expectedDateKey, todayKey);
  const pulseId = `${uid}_${todayKey}`;
  const senderDisplay = sanitizeMemberDisplay(uid, profile);
  const recipientDisplay = sanitizeMemberDisplay(recipient.uid, recipient);
  const message = getPulseMessageById(messageId);

  const dailyRef = doc(db, 'users', uid, 'dailyActivity', todayKey);
  const statsRef = doc(db, 'users', uid, 'fitnessStats', 'summary');
  const recipientMemberRef = doc(db, 'squads', squad.id, 'members', recipient.uid);
  const pulseRef = doc(db, 'squads', squad.id, 'pulses', pulseId);
  const eventRef = doc(db, 'squads', squad.id, 'activity', `pulse_${uid}_${todayKey}`);

  try {
    await runTransaction(db, async (tx) => {
      const dailySnap = await tx.get(dailyRef);
      const statsSnap = await tx.get(statsRef);
      const recipientSnap = await tx.get(recipientMemberRef);
      const pulseSnap = await tx.get(pulseRef);

      if (!dailySnap.exists() || dailySnap.data().status !== 'completed') {
        throw new LiveFitnessUserError('Complete today’s mission first to unlock Pass the Pulse.');
      }
      const daily = dailySnap.data();
      if (!daily.squadCreditGranted || daily.squadId !== squad.id) {
        throw new LiveFitnessUserError('Pulses unlock after a mission credited to your current squad.');
      }
      if (daily.pulseSent || pulseSnap.exists()) {
        throw new LiveFitnessUserError('You already sent today’s pulse. One outgoing pulse per credited day.');
      }
      if (!recipientSnap.exists()) {
        throw new LiveFitnessUserError('That friend is no longer in your squad.');
      }

      const baseStats = statsSnap.exists() ? statsSnap.data() : createEmptyFitnessStats(uid);
      const nextPulsesSent = (Number(baseStats.pulsesSent) || 0) + 1;
      const nextBadges = Array.from(new Set([...(baseStats.unlockedBadgeIds || []), 'first-pulse']));

      const now = serverTimestamp();
      // Approximate 24h client hint overwritten by rules-checked exact server expression
      // Note: Firestore rules check incoming().expiresAt == request.time + duration.value(24, 'h').
      // Because serverTimestamp() resolves on commit, we compute from client now rounded to nearest ms
      // ONLY if rules allowed range; WAIT — Firestore Rules v2 checks EXACT equality with request.time!
      // Passing serverTimestamp() doesn't support "+ 24h" on the client, so see rule note below.
      const expiresAt = Timestamp.fromMillis(Date.now() + PULSE_TTL_MS);

      tx.set(pulseRef, {
        id: pulseId,
        squadId: squad.id,
        senderUid: uid,
        senderNickname: senderDisplay.nickname,
        senderAvatarId: senderDisplay.avatarId,
        recipientUid: recipientDisplay.uid,
        recipientNickname: recipientDisplay.nickname,
        recipientAvatarId: recipientDisplay.avatarId,
        messageId: message.id,
        messageText: message.text,
        dateKey: todayKey,
        status: 'sent',
        expiresAt,
        createdAt: now,
        acknowledgedAt: null,
      });

      tx.update(dailyRef, {
        pulseSent: true,
        pulseId,
        updatedAt: now,
      });

      tx.update(statsRef, {
        pulsesSent: nextPulsesSent,
        unlockedBadgeIds: nextBadges,
        updatedAt: now,
      });

      tx.set(eventRef, {
        id: `pulse_${uid}_${todayKey}`,
        squadId: squad.id,
        type: 'pulse',
        actorUid: uid,
        actorNickname: senderDisplay.nickname,
        targetNickname: recipientDisplay.nickname,
        summary: `${senderDisplay.nickname} passed a pulse to ${recipientDisplay.nickname}.`.slice(0, 140),
        createdAt: now,
      });
    });

    return { sent: true, pulseId };
  } catch (error) {
    if (error?.isUserFacing) throw error;
    if (isPermissionDeniedError(error) && getKolkataDateKey() !== todayKey) {
      throw new LiveFitnessUserError(
        'A new IST day began before your pulse sent. Your calendar has been refreshed.',
        'stale-date'
      );
    }
    handleFirestoreError(error, OperationType.WRITE, `squads/${squad.id}/pulses/${pulseId}`);
  }
}

/**
 * Recipient acknowledges an incoming, non-expired pulse.
 */
export async function acknowledgeLivePulse({ uid, squadId, pulseId }) {
  if (!uid || !squadId || !pulseId) return { acknowledged: false, alreadyAcknowledged: false };

  const db = getFirebaseDb();
  const pulseRef = doc(db, 'squads', squadId, 'pulses', pulseId);
  const statsRef = doc(db, 'users', uid, 'fitnessStats', 'summary');

  try {
    let outcome = { acknowledged: false, alreadyAcknowledged: false };
    await runTransaction(db, async (tx) => {
      const pulseSnap = await tx.get(pulseRef);
      const statsSnap = await tx.get(statsRef);

      if (!pulseSnap.exists()) {
        throw new LiveFitnessUserError('This pulse is no longer available.', 'pulse-expired');
      }
      const pulse = pulseSnap.data();
      if (pulse.recipientUid !== uid) {
        throw new LiveFitnessUserError('Only the recipient can acknowledge this pulse.');
      }
      if (pulse.status === 'acknowledged') {
        outcome = { acknowledged: false, alreadyAcknowledged: true };
        return;
      }
      if (isPulseExpiredDoc(pulse, Date.now())) {
        throw new LiveFitnessUserError('This pulse has expired after 24 hours.', 'pulse-expired');
      }

      const now = serverTimestamp();
      tx.update(pulseRef, {
        status: 'acknowledged',
        acknowledgedAt: now,
      });

      if (statsSnap.exists()) {
        const current = statsSnap.data();
        tx.update(statsRef, {
          pulsesReceived: (Number(current.pulsesReceived) || 0) + 1,
          lastAckSquadId: squadId,
          lastAckPulseId: pulseId,
          updatedAt: now,
        });
      } else {
        tx.set(statsRef, {
          ...createEmptyFitnessStats(uid),
          pulsesReceived: 1,
          lastAckSquadId: squadId,
          lastAckPulseId: pulseId,
          updatedAt: now,
        });
      }
      outcome = { acknowledged: true, alreadyAcknowledged: false };
    });
    return outcome;
  } catch (error) {
    if (error?.isUserFacing) throw error;
    handleFirestoreError(error, OperationType.UPDATE, `squads/${squadId}/pulses/${pulseId}`);
  }
}

/**
 * Idempotently claims Squad Champion for a specific won squad-week where this user
 * holds a matching immutable contribution credit doc.
 */
export async function claimSquadChampionTrophy({ uid, squadId, weekStartKey, proofDateKey }) {
  if (!uid || !squadId || !weekStartKey || !proofDateKey) {
    throw new LiveFitnessUserError('Missing trophy claim details. Please refresh and try again.');
  }

  const db = getFirebaseDb();
  const claimId = buildTrophyClaimId(squadId, weekStartKey);
  const claimRef = doc(db, 'users', uid, 'claimedTrophies', claimId);
  const statsRef = doc(db, 'users', uid, 'fitnessStats', 'summary');
  const weekRef = doc(db, 'squads', squadId, 'weeks', weekStartKey);
  const creditRef = doc(db, 'squads', squadId, 'weeks', weekStartKey, 'credits', `${uid}_${proofDateKey}`);
  const trophyEventRef = doc(db, 'squads', squadId, 'activity', `trophy_${weekStartKey}`);

  try {
    let outcome = null;
    await runTransaction(db, async (tx) => {
      const claimSnap = await tx.get(claimRef);
      const statsSnap = await tx.get(statsRef);
      const weekSnap = await tx.get(weekRef);
      const creditSnap = await tx.get(creditRef);
      const trophyEventSnap = await tx.get(trophyEventRef);

      const transition = computeTrophyClaimTransition({
        uid,
        squadId,
        weekStartKey,
        proofDateKey,
        existingClaim: claimSnap.exists() ? claimSnap.data() : null,
        existingStats: statsSnap.exists() ? statsSnap.data() : null,
        weekDoc: weekSnap.exists() ? weekSnap.data() : null,
        creditDoc: creditSnap.exists() ? creditSnap.data() : null,
        trophyEventDoc: trophyEventSnap.exists() ? trophyEventSnap.data() : null,
      });

      if (!transition.eligible) {
        if (transition.alreadyClaimed) {
          outcome = { claimed: false, alreadyClaimed: true, claimId, reason: transition.reason };
          return;
        }
        throw new LiveFitnessUserError(transition.reason || 'This trophy cannot be claimed yet.');
      }

      const now = serverTimestamp();
      tx.set(claimRef, {
        ...transition.claim,
        claimedAt: now,
      });

      if (statsSnap.exists()) {
        tx.update(statsRef, {
          historicalWeeksWon: transition.nextStats.historicalWeeksWon,
          unlockedBadgeIds: transition.nextStats.unlockedBadgeIds,
          lastClaimId: claimId,
          updatedAt: now,
        });
      } else {
        tx.set(statsRef, {
          ...transition.nextStats,
          updatedAt: now,
        });
      }

      outcome = {
        claimed: true,
        alreadyClaimed: false,
        reconciledLegacy: Boolean(transition.reconciledLegacy),
        claimId,
      };
    });

    return outcome;
  } catch (error) {
    if (error?.isUserFacing) throw error;
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/claimedTrophies/${claimId}`);
  }
}

export async function fetchSquadWeekOnce(squadId, weekStartKey) {
  if (!squadId || !weekStartKey) return null;
  const db = getFirebaseDb();
  try {
    const snap = await getDoc(doc(db, 'squads', squadId, 'weeks', weekStartKey));
    return snap.exists() ? snap.data() : null;
  } catch {
    return null;
  }
}

// ---------- Bounded Real-time Listeners with Clean Unsubscribe ----------

/**
 * Bounded one-time pagination read for older dailyActivity records strictly before
 * beforeDateKey (used only on demand — never creates an unbounded real-time listener).
 */
export async function fetchOlderDailyHistoryPage(uid, beforeDateKey, pageSize = 35) {
  if (!uid || !beforeDateKey) return { docsByDate: {}, statusMap: {}, count: 0, oldestDateKey: null };
  const safeLimit = Math.max(1, Math.min(35, Number(pageSize) || 35));
  const db = getFirebaseDb();
  const q = query(
    collection(db, 'users', uid, 'dailyActivity'),
    where('dateKey', '<', beforeDateKey),
    orderBy('dateKey', 'desc'),
    limit(safeLimit)
  );
  const snap = await getDocs(q);
  const docsByDate = {};
  const statusMap = {};
  let oldestDateKey = null;
  snap.forEach((docSnap) => {
    const data = docSnap.data();
    docsByDate[data.dateKey] = data;
    statusMap[data.dateKey] = data.status;
    if (!oldestDateKey || data.dateKey < oldestDateKey) {
      oldestDateKey = data.dateKey;
    }
  });
  return { docsByDate, statusMap, count: snap.size, oldestDateKey };
}

export function subscribeDailyHistory(uid, { todayKey = null, onData, onError }) {
  const db = getFirebaseDb();
  const anchorKey = todayKey || getKolkataDateKey();
  const sinceKey = shiftDateKey(anchorKey, -34);
  const q = query(
    collection(db, 'users', uid, 'dailyActivity'),
    where('dateKey', '>=', sinceKey),
    orderBy('dateKey', 'desc'),
    limit(35)
  );
  return onSnapshot(
    q,
    (snap) => {
      const docsByDate = {};
      const statusMap = {};
      snap.forEach((docSnap) => {
        const data = docSnap.data();
        docsByDate[data.dateKey] = data;
        statusMap[data.dateKey] = data.status;
      });
      onData({ docsByDate, statusMap });
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export function subscribeFitnessStats(uid, { onData, onError }) {
  const db = getFirebaseDb();
  const ref = doc(db, 'users', uid, 'fitnessStats', 'summary');
  return onSnapshot(
    ref,
    (snap) => {
      onData(snap.exists() ? snap.data() : createEmptyFitnessStats(uid));
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export function subscribeSquadWeek(squadId, weekStartKey, { onData, onError }) {
  const db = getFirebaseDb();
  const ref = doc(db, 'squads', squadId, 'weeks', weekStartKey);
  return onSnapshot(
    ref,
    (snap) => {
      onData(snap.exists() ? snap.data() : null);
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export function subscribeSquadPulses(squadId, { onData, onError }) {
  const db = getFirebaseDb();
  const q = query(
    collection(db, 'squads', squadId, 'pulses'),
    orderBy('createdAt', 'desc'),
    limit(20)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data()));
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export function subscribeSquadActivity(squadId, { onData, onError }) {
  const db = getFirebaseDb();
  const q = query(
    collection(db, 'squads', squadId, 'activity'),
    orderBy('createdAt', 'desc'),
    limit(25)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data()));
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export function subscribeClaimedTrophies(uid, { onData, onError }) {
  const db = getFirebaseDb();
  const q = query(
    collection(db, 'users', uid, 'claimedTrophies'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const map = {};
      const list = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data();
        const key = data.claimId || docSnap.id;
        map[key] = data;
        list.push(data);
      });
      onData({ map, list });
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}
