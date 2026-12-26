import { MAX_SQUAD_MEMBERS } from '../constants/designTokens';
import { diffDaysBetweenKeys, getKolkataDateKey, getWeekDays, getWeekStartKey } from './dateUtils';

/**
 * Battery percentage = completed contributions / weekly target * 100,
 * strictly capped at 100%.
 */
export function calculateBatteryPercentage(completedContributions, weeklyTarget) {
  const safeTarget = Math.max(1, Number(weeklyTarget) || 1);
  const safeCompleted = Math.max(0, Number(completedContributions) || 0);
  return Math.min(100, Math.round((safeCompleted / safeTarget) * 100));
}

export function getRemainingToTrophy(completedContributions, weeklyTarget) {
  return Math.max(0, Math.max(1, Number(weeklyTarget) || 1) - Math.max(0, Number(completedContributions) || 0));
}

/**
 * Checks whether the user should be offered the optional 90-second Comeback Spark.
 * Triggered after 2 or more missed active days (or when the evaluator enables the demo scenario).
 */
export function shouldShowComebackSpark(state, todayKey = getKolkataDateKey()) {
  if (state.dailyLog?.missionCredited) return false;
  if (state.comebackDemoActive) return true;
  const lastActive = state.user?.lastActiveDateKey;
  if (!lastActive) return false;
  const daysSince = diffDaysBetweenKeys(lastActive, todayKey);
  // 2 missed active days means last active was at least 3 days ago (e.g. Mon -> Thu misses Tue & Wed)
  return daysSince >= 3;
}

/**
 * Evaluates all 5 REPTRIBE badges. Preserves previously unlocked historical badges.
 */
export function evaluateUnlockedBadges(user, squad) {
  const unlocked = new Set(user.unlockedBadgeIds || []);
  if (user.totalCompletedMissions >= 1) unlocked.add('first-step');
  if (user.pulsesSent >= 1) unlocked.add('first-pulse');
  if (user.personalStreak >= 7) unlocked.add('seven-day-consistency');
  if (user.comebacks >= 1) unlocked.add('comeback-champion');
  const pct = calculateBatteryPercentage(squad.weeklyContributions, squad.weeklyTarget);
  if (pct >= 100 || user.historicalWeeksWon >= 1) unlocked.add('squad-champion');
  return Array.from(unlocked);
}

/**
 * Synchronizes daily log and weekly boundaries using Asia/Kolkata time.
 * Historical achievements are strictly preserved across weekly resets.
 */
export function syncCalendarBoundaries(state, now = new Date()) {
  const todayKey = getKolkataDateKey(now);
  const currentWeekStart = getWeekStartKey(todayKey);

  let next = {
    ...state,
    user: {
      ...state.user,
      personalStreak: Math.max(0, Number(state.user?.personalStreak) || 0),
      totalCompletedMissions: Math.max(0, Number(state.user?.totalCompletedMissions) || 0),
      totalSquadContributions: Math.max(0, Number(state.user?.totalSquadContributions) || 0),
      pulsesSent: Math.max(0, Number(state.user?.pulsesSent) || 0),
      pulsesReceived: Math.max(0, Number(state.user?.pulsesReceived) || 0),
      comebacks: Math.max(0, Number(state.user?.comebacks) || 0),
      historicalWeeksWon: Math.max(0, Number(state.user?.historicalWeeksWon) || 0),
      unlockedBadgeIds: Array.isArray(state.user?.unlockedBadgeIds) ? state.user.unlockedBadgeIds : [],
    },
    squad: {
      ...state.squad,
      weeklyContributions: Math.max(0, Number(state.squad?.weeklyContributions) || 0),
      weeklyTarget: Math.max(1, Number(state.squad?.weeklyTarget) || 12),
    },
  };

  if (next.dailyLog?.dateKey !== todayKey) {
    next = {
      ...next,
      dailyLog: {
        dateKey: todayKey,
        missionCredited: next.personalHistory?.[todayKey] === 'completed',
        restDayTaken: next.personalHistory?.[todayKey] === 'rest',
        pulseSentToday: false,
        pulseRecipientId: null,
        creditedMissionTitle: null,
      },
    };
  }

  if (next.squad?.weekStartKey !== currentWeekStart) {
    const trophyAlreadyCounted = next.squad.trophyUnlockedWeekKey === next.squad.weekStartKey;
    const wasWon = calculateBatteryPercentage(next.squad.weeklyContributions, next.squad.weeklyTarget) >= 100;
    const weekDays = getWeekDays(currentWeekStart);
    const updatedUser = {
      ...next.user,
      historicalWeeksWon: next.user.historicalWeeksWon + (wasWon && !trophyAlreadyCounted ? 1 : 0),
    };
    const updatedSquad = {
      ...next.squad,
      weekStartKey: currentWeekStart,
      trophyUnlockedWeekKey: null,
      weeklyContributions: 0,
      members: next.squad.members.map((m) => ({ ...m, weeklyDone: 0 })),
    };
    updatedUser.unlockedBadgeIds = evaluateUnlockedBadges(updatedUser, updatedSquad);

    next = {
      ...next,
      user: updatedUser,
      squad: updatedSquad,
      weeklyRecap: {
        weekLabel: `${weekDays[0].shortLabel} – ${weekDays[6].shortLabel}`,
        highlightText: 'Fresh Monday energy. Small wins add up equally for every friend.',
        topMoment: wasWon ? 'Last week hit 100% Squad Battery.' : 'Previous achievements safely preserved.',
      },
    };
  }

  return next;
}

/**
 * Equal-value mission completion credit.
 * Enforces max 1 squad contribution per member per day and duplicate prevention.
 */
export function applyMissionCompletion(state, mission, now = new Date()) {
  const synced = syncCalendarBoundaries(state, now);
  const todayKey = synced.dailyLog.dateKey;

  if (synced.dailyLog.missionCredited) {
    return {
      state: synced,
      credited: false,
      reason: 'Already credited for today (max 1 contribution per day).',
      newlyUnlocked: [],
    };
  }

  const isComeback = Boolean(mission?.isComeback || synced.comebackDemoActive);
  const previousBadges = new Set(synced.user.unlockedBadgeIds || []);
  const newWeeklyContributions = synced.squad.weeklyContributions + 1;
  const hitTrophy = calculateBatteryPercentage(newWeeklyContributions, synced.squad.weeklyTarget) >= 100;
  const alreadyAwardedThisWeek = synced.squad.trophyUnlockedWeekKey === synced.squad.weekStartKey;

  const updatedSquad = {
    ...synced.squad,
    weeklyContributions: newWeeklyContributions,
    trophyUnlockedWeekKey:
      hitTrophy && !alreadyAwardedThisWeek
        ? synced.squad.weekStartKey
        : synced.squad.trophyUnlockedWeekKey || null,
    members: synced.squad.members.map((m) =>
      m.isCurrentUser
        ? { ...m, weeklyDone: Math.max(0, m.weeklyDone) + 1, status: isComeback ? 'Comeback complete' : 'Mission done today' }
        : m
    ),
  };

  const updatedUser = {
    ...synced.user,
    personalStreak: synced.user.personalStreak + 1,
    totalCompletedMissions: synced.user.totalCompletedMissions + 1,
    totalSquadContributions: synced.user.totalSquadContributions + 1,
    comebacks: synced.user.comebacks + (isComeback ? 1 : 0),
    historicalWeeksWon: synced.user.historicalWeeksWon + (hitTrophy && !alreadyAwardedThisWeek ? 1 : 0),
    lastActiveDateKey: todayKey,
  };
  updatedUser.unlockedBadgeIds = evaluateUnlockedBadges(updatedUser, updatedSquad);

  const newlyUnlocked = updatedUser.unlockedBadgeIds.filter((id) => !previousBadges.has(id));
  const newPct = calculateBatteryPercentage(updatedSquad.weeklyContributions, updatedSquad.weeklyTarget);

  const activityItem = {
    id: `act-mission-${Date.now()}`,
    type: isComeback ? 'comeback' : 'mission',
    actor: updatedUser.name,
    text: isComeback
      ? `${updatedUser.name} completed a 90-second Comeback Spark.`
      : `${updatedUser.name} completed ${mission?.title || 'today’s mission'}.`,
    timeLabel: 'Just now',
    simulated: false,
  };

  const nextState = {
    ...synced,
    user: updatedUser,
    squad: updatedSquad,
    comebackDemoActive: false,
    dailyLog: {
      ...synced.dailyLog,
      missionCredited: true,
      restDayTaken: false,
      creditedMissionTitle: mission?.title || 'Daily Mission',
    },
    personalHistory: {
      ...synced.personalHistory,
      [todayKey]: 'completed',
    },
    activityFeed: [activityItem, ...synced.activityFeed].slice(0, 20),
    notifications: [
      {
        id: `notif-complete-${Date.now()}`,
        kind: 'squad',
        title: `Battery charged to ${newPct}%`,
        body: `Your equal +1 contribution moved ${updatedSquad.name} forward.`,
        timeLabel: 'Just now',
        read: false,
        simulated: false,
      },
      ...synced.notifications,
    ].slice(0, 20),
  };

  return {
    state: nextState,
    credited: true,
    reason: 'Daily contribution credited.',
    newlyUnlocked,
  };
}

/**
 * Rest day: preserves personal streak, awards ZERO contribution points,
 * and shows supportive recovery messaging with zero guilt.
 */
export function applyRestDay(state, now = new Date()) {
  const synced = syncCalendarBoundaries(state, now);
  const todayKey = synced.dailyLog.dateKey;

  if (synced.dailyLog.missionCredited) {
    return { state: synced, applied: false, reason: 'You already completed today’s mission.' };
  }
  if (synced.dailyLog.restDayTaken) {
    return { state: synced, applied: false, reason: 'Rest day already active today.' };
  }

  const nextState = {
    ...synced,
    comebackDemoActive: false,
    dailyLog: {
      ...synced.dailyLog,
      restDayTaken: true,
    },
    personalHistory: {
      ...synced.personalHistory,
      [todayKey]: 'rest',
    },
    user: {
      ...synced.user,
      lastActiveDateKey: todayKey,
    },
    squad: {
      ...synced.squad,
      members: synced.squad.members.map((m) =>
        m.isCurrentUser ? { ...m, status: 'Resting & recharging' } : m
      ),
    },
    activityFeed: [
      {
        id: `act-rest-${Date.now()}`,
        type: 'rest',
        actor: synced.user.name,
        text: `${synced.user.name} took a recovery rest day. Streak protected.`,
        timeLabel: 'Just now',
        simulated: false,
      },
      ...synced.activityFeed,
    ].slice(0, 20),
  };

  return { state: nextState, applied: true, reason: 'Streak protected with zero guilt.' };
}

/**
 * Validates Pass the Pulse rules:
 * - Must have a credited daily mission today
 * - Maximum 1 outgoing pulse per credited daily mission
 * - Cannot send to yourself
 * - Cannot send outside the squad
 */
export function canSendPulse(state, recipientId) {
  if (!state.dailyLog?.missionCredited) {
    return { allowed: false, reason: 'Complete today’s mission to unlock a pulse.' };
  }
  if (state.dailyLog?.pulseSentToday) {
    return { allowed: false, reason: 'You already passed today’s pulse.' };
  }
  if (!recipientId || recipientId === state.user.id) {
    return { allowed: false, reason: 'Choose a squad friend to pass your pulse.' };
  }
  const member = state.squad.members.find((m) => m.id === recipientId);
  if (!member) {
    return { allowed: false, reason: 'Pulses can only be sent within your squad.' };
  }
  return { allowed: true, recipient: member };
}

export function applyPassPulse(state, recipientId, note = 'Sending you a steady boost for today!') {
  const check = canSendPulse(state, recipientId);
  if (!check.allowed) {
    return { state, sent: false, reason: check.reason };
  }

  const recipient = check.recipient;
  const previousBadges = new Set(state.user.unlockedBadgeIds || []);
  const updatedUser = {
    ...state.user,
    pulsesSent: state.user.pulsesSent + 1,
  };
  updatedUser.unlockedBadgeIds = evaluateUnlockedBadges(updatedUser, state.squad);
  const newlyUnlocked = updatedUser.unlockedBadgeIds.filter((id) => !previousBadges.has(id));

  const nextState = {
    ...state,
    user: updatedUser,
    dailyLog: {
      ...state.dailyLog,
      pulseSentToday: true,
      pulseRecipientId: recipient.id,
    },
    activityFeed: [
      {
        id: `act-pulse-${Date.now()}`,
        type: 'pulse',
        actor: updatedUser.name,
        text: `${updatedUser.name} passed a pulse to ${recipient.name}.`,
        timeLabel: 'Just now',
        simulated: false,
      },
      ...state.activityFeed,
    ].slice(0, 20),
  };

  return {
    state: nextState,
    sent: true,
    recipient,
    note,
    newlyUnlocked,
  };
}

export function generateInviteCode(squadName = 'SQUAD') {
  const letters = squadName.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 2) || 'RT';
  const suffix = String(Math.floor(1000 + Math.random() * 9000));
  return `${letters}-${suffix}`;
}

export function clampSquadTarget(target, memberCount) {
  const minTarget = Math.max(2, memberCount * 2);
  const maxTarget = Math.min(36, Math.max(minTarget, MAX_SQUAD_MEMBERS * 5));
  return Math.max(minTarget, Math.min(maxTarget, Number(target) || 12));
}
