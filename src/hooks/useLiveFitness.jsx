/**
 * Live Fitness React context for REPTRIBE Phase 2C.
 *
 * Isolates all Firestore live fitness state (daily completion, streaks,
 * living battery week, pulses, activity feed, and mission runner) strictly
 * from local Demo Mode (useRepTribe).
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { COMEBACK_SPARK_MISSION } from '../data/exerciseLibrary';
import {
  acknowledgeLivePulse,
  applyLiveRestDay,
  claimSquadChampionTrophy,
  completeLiveMission,
  fetchSquadWeekOnce,
  normalizeFitnessError,
  sendLivePulse,
  subscribeClaimedTrophies,
  subscribeDailyHistory,
  subscribeFitnessStats,
  subscribeSquadActivity,
  subscribeSquadPulses,
  subscribeSquadWeek,
} from '../services/liveFitnessService';
import { getWeekDays } from '../utils/dateUtils';
import {
  buildLiveMissionPrefs,
  buildLiveWeeklyRecap,
  buildTrophyClaimId,
  computeStreakWithStoredStats,
  createEmptyFitnessStats,
  findEligibleTrophyClaims,
  formatLiveWeekLabel,
  getNextPulseExpiryMs,
  isComebackEligibleFromHistory,
  isPulseExpiredDoc,
  resolveWeeklyTargetState,
} from '../utils/liveFitnessLogic';
import { buildPersonalizedMission } from '../utils/missionEngine';
import { calculateBatteryPercentage, getRemainingToTrophy } from '../utils/squadLogic';
import { useAuth } from './useAuth';
import { useKolkataClock } from './useKolkataClock';
import { useLiveSquad } from './useLiveSquad';

const LiveFitnessContext = createContext(null);

export function LiveFitnessProvider({ children }) {
  const { user, profile, isLiveMode } = useAuth();
  const { squad, members } = useLiveSquad();

  const uid = user?.uid || null;
  const squadId = squad?.id || null;
  const { todayKey, weekStartKey, refreshClock } = useKolkataClock();
  const [pulseClockMs, setPulseClockMs] = useState(() => Date.now());

  const [historyDocs, setHistoryDocs] = useState({});
  const [historyStatusMap, setHistoryStatusMap] = useState({});
  const [historyLoading, setHistoryLoading] = useState(false);

  const [stats, setStats] = useState(null);
  const [claimedTrophiesMap, setClaimedTrophiesMap] = useState({});
  const [claimedTrophies, setClaimedTrophies] = useState([]);
  const [extraWonWeeks, setExtraWonWeeks] = useState([]);
  const [claimPendingId, setClaimPendingId] = useState(null);
  const [claimError, setClaimError] = useState('');
  const checkedPastWeeksRef = useRef(new Set());
  const claimingRef = useRef(false);

  const [weekDoc, setWeekDoc] = useState(null);
  const [pulses, setPulses] = useState([]);
  const [activityFeed, setActivityFeed] = useState([]);
  const [liveError, setLiveError] = useState('');

  // In-memory live mission runner state & user-selected overrides (never mixed with Demo Mode)
  const [missionOverrides, setMissionOverrides] = useState(null);
  const [activeMission, setActiveMission] = useState(null);
  const [pulseModalOpen, setPulseModalOpen] = useState(false);
  const [liveToast, setLiveToast] = useState(null);
  const toastTimerRef = useRef(null);

  const showLiveToast = useCallback((message, tone = 'lime') => {
    setLiveToast({ id: Date.now(), message, tone });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setLiveToast(null);
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Subscribe to owner-private daily history & stats
  useEffect(() => {
    if (!uid) {
      setHistoryDocs({});
      setHistoryStatusMap({});
      setStats(null);
      setClaimedTrophiesMap({});
      setClaimedTrophies([]);
      setClaimError('');
      setHistoryLoading(false);
      return undefined;
    }

    setHistoryLoading(true);
    setLiveError('');

    const unsubHistory = subscribeDailyHistory(uid, {
      todayKey,
      onData: ({ docsByDate, statusMap }) => {
        setHistoryDocs(docsByDate);
        setHistoryStatusMap(statusMap);
        setHistoryLoading(false);
      },
      onError: (err) => {
        setHistoryLoading(false);
        setLiveError(normalizeFitnessError(err, 'Could not load your recent live activity.'));
      },
    });

    const unsubStats = subscribeFitnessStats(uid, {
      onData: (data) => {
        setStats(data);
      },
      onError: (err) => {
        setLiveError(normalizeFitnessError(err, 'Could not load your streak summary.'));
      },
    });

    const unsubClaims = subscribeClaimedTrophies(uid, {
      onData: ({ map, list }) => {
        setClaimedTrophiesMap(map);
        setClaimedTrophies(list);
      },
      onError: () => {
        // Keeps UI calm if candidate rules are not yet activated on the database.
        setClaimedTrophiesMap({});
        setClaimedTrophies([]);
      },
    });

    return () => {
      unsubHistory();
      unsubStats();
      unsubClaims();
    };
  }, [uid, todayKey]);

  // Subscribe to current squad's week, pulses, and activity feed
  useEffect(() => {
    if (!uid || !squadId || squad?.status !== 'active') {
      setWeekDoc(null);
      setPulses([]);
      setActivityFeed([]);
      return undefined;
    }

    const unsubWeek = subscribeSquadWeek(squadId, weekStartKey, {
      onData: (data) => setWeekDoc(data),
      onError: (err) => setLiveError(normalizeFitnessError(err, 'Could not sync squad battery.')),
    });

    const unsubPulses = subscribeSquadPulses(squadId, {
      onData: (data) => setPulses(data),
      onError: (err) => setLiveError(normalizeFitnessError(err, 'Could not sync squad pulses.')),
    });

    const unsubActivity = subscribeSquadActivity(squadId, {
      onData: (data) => setActivityFeed(data),
      onError: (err) => setLiveError(normalizeFitnessError(err, 'Could not sync squad activity.')),
    });

    return () => {
      unsubWeek();
      unsubPulses();
      unsubActivity();
    };
  }, [uid, squadId, squad?.status, weekStartKey]);

  // Reset past-week check cache whenever user or active squad changes
  useEffect(() => {
    checkedPastWeeksRef.current = new Set();
    setExtraWonWeeks([]);
  }, [uid, squadId]);

  // Bounded one-time read for recent past weeks in the current active squad (e.g. Sunday win claimed Monday)
  useEffect(() => {
    if (!uid || !squadId || squad?.status !== 'active') return undefined;
    const pastWeekKeys = Array.from(
      new Set(
        Object.values(historyDocs)
          .filter(
            (d) =>
              d &&
              d.uid === uid &&
              d.status === 'completed' &&
              d.squadCreditGranted === true &&
              d.squadId === squadId &&
              d.weekStartKey &&
              d.weekStartKey !== weekStartKey
          )
          .map((d) => d.weekStartKey)
      )
    )
      .filter((wk) => {
        const key = buildTrophyClaimId(squadId, wk);
        return key && !claimedTrophiesMap[key] && !checkedPastWeeksRef.current.has(key);
      })
      .slice(0, 5);

    if (pastWeekKeys.length === 0) return undefined;

    let cancelled = false;
    pastWeekKeys.forEach((wk) => checkedPastWeeksRef.current.add(buildTrophyClaimId(squadId, wk)));

    Promise.all(pastWeekKeys.map((wk) => fetchSquadWeekOnce(squadId, wk))).then((results) => {
      if (cancelled) return;
      const won = results.filter((r) => r && r.trophyUnlocked === true);
      if (won.length > 0) {
        setExtraWonWeeks((prev) => {
          const byKey = new Map(prev.map((w) => [w.weekStartKey, w]));
          won.forEach((w) => byKey.set(w.weekStartKey, w));
          return Array.from(byKey.values());
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [uid, squadId, squad?.status, weekStartKey, historyDocs, claimedTrophiesMap]);

  const effectiveStats = useMemo(
    () => stats || createEmptyFitnessStats(uid || 'guest'),
    [stats, uid]
  );

  const todayDoc = historyDocs[todayKey] || null;
  const missionCredited = todayDoc?.status === 'completed';
  const restDayTaken = todayDoc?.status === 'rest';
  const pulseSentToday = Boolean(todayDoc?.pulseSent);

  const streakInfo = useMemo(
    () =>
      computeStreakWithStoredStats({
        historyMap: historyStatusMap,
        storedStats: effectiveStats,
        todayKey,
      }),
    [historyStatusMap, effectiveStats, todayKey]
  );

  const comebackAvailable = useMemo(
    () => isComebackEligibleFromHistory(historyStatusMap, effectiveStats.lastCompletedDateKey, todayKey),
    [historyStatusMap, effectiveStats.lastCompletedDateKey, todayKey]
  );

  const missionPrefs = useMemo(
    () => buildLiveMissionPrefs(profile, missionOverrides || {}),
    [profile, missionOverrides]
  );

  const currentMission = useMemo(
    () => buildPersonalizedMission(missionPrefs),
    [missionPrefs]
  );

  const weeklyTargetState = useMemo(
    () => resolveWeeklyTargetState({ squad, weekDoc, currentWeekStartKey: weekStartKey }),
    [squad, weekDoc, weekStartKey]
  );
  const weekCompleted = weeklyTargetState.completedContributions;
  const weekTarget = weeklyTargetState.currentTarget;
  const pendingNextWeekTarget = weeklyTargetState.scheduledNextWeekTarget;
  const batteryPercentage = calculateBatteryPercentage(weekCompleted, weekTarget);
  const remainingToTrophy = getRemainingToTrophy(weekCompleted, weekTarget);

  // Schedule a single timeout for the earliest active incoming Pulse expiry and refresh on tab wake.
  useEffect(() => {
    if (!uid) return undefined;
    const syncNow = () => setPulseClockMs(Date.now());
    const earliestExpiryMs = getNextPulseExpiryMs(pulses, uid, Date.now());

    let timerId = null;
    if (earliestExpiryMs !== null) {
      const delay = Math.min(2_147_483_647, Math.max(100, earliestExpiryMs - Date.now() + 50));
      timerId = window.setTimeout(syncNow, delay);
    }

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') syncNow();
    };
    window.addEventListener('focus', syncNow);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      window.removeEventListener('focus', syncNow);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [pulses, uid, pulseClockMs]);

  const incomingPulses = useMemo(() => {
    if (!uid) return [];
    return pulses.filter((p) => {
      if (p.recipientUid !== uid) return false;
      if (p.status !== 'sent') return false;
      if (isPulseExpiredDoc(p, pulseClockMs)) return false;
      return true;
    });
  }, [pulses, uid, pulseClockMs]);

  const weekDays = useMemo(() => getWeekDays(weekStartKey), [weekStartKey]);
  const weekLabel = useMemo(() => formatLiveWeekLabel(weekStartKey), [weekStartKey]);
  const weeklyRecap = useMemo(
    () =>
      buildLiveWeeklyRecap({
        stats: { ...effectiveStats, currentStreak: streakInfo.currentStreak },
        weekDoc,
        squad,
        weekDays,
        historyMap: historyStatusMap,
      }),
    [effectiveStats, streakInfo.currentStreak, weekDoc, squad, weekDays, historyStatusMap]
  );

  const eligibleTrophyClaims = useMemo(
    () =>
      findEligibleTrophyClaims({
        uid,
        squad,
        weekDoc,
        extraWonWeeks,
        historyDocs,
        claimedMap: claimedTrophiesMap,
        activityFeed,
      }),
    [uid, squad, weekDoc, extraWonWeeks, historyDocs, claimedTrophiesMap, activityFeed]
  );

  const launchMission = useCallback((mission) => {
    setActiveMission(mission || currentMission);
  }, [currentMission]);

  const launchComebackMission = useCallback(() => {
    setActiveMission({ ...COMEBACK_SPARK_MISSION });
  }, []);

  const saveMissionPreferences = useCallback((prefs) => {
    setMissionOverrides(prefs);
    const built = buildPersonalizedMission(prefs);
    setActiveMission(built);
    return built;
  }, []);

  const clearActiveMission = useCallback(() => {
    setActiveMission(null);
  }, []);

  const submitLiveMissionCompletion = useCallback(async (mission, options = {}) => {
    if (!uid) {
      throw new Error('Guest session is still connecting.');
    }
    const targetMission = mission || activeMission || currentMission;
    const isComeback = Boolean(targetMission?.isComeback);
    const expectedDateKey = options?.expectedDateKey || null;
    try {
      const result = await completeLiveMission({
        uid,
        profile,
        squad,
        mission: targetMission,
        historyMap: historyStatusMap,
        isComeback,
        expectedDateKey,
      });
      if (result?.credited) {
        if (result.trophyUnlockedNow) {
          showLiveToast('Weekly Squad Trophy unlocked!', 'lime');
        } else if (result.squadCredited) {
          showLiveToast('Equal +1 credit synced to your squad!', 'lime');
        } else {
          showLiveToast('Mission saved to your personal streak!', 'lime');
        }
      } else if (result?.alreadyCredited) {
        showLiveToast('Already credited for today — nice extra movement!', 'soft');
      }
      return result;
    } catch (error) {
      if (error?.code === 'stale-date') {
        refreshClock();
      }
      throw error;
    }
  }, [uid, profile, squad, activeMission, currentMission, historyStatusMap, showLiveToast, refreshClock]);

  const submitLiveRestDay = useCallback(async () => {
    if (!uid) return { applied: false };
    try {
      const result = await applyLiveRestDay({ uid, expectedDateKey: todayKey });
      if (result.applied) {
        showLiveToast('Rest day saved. Your streak stays protected.', 'soft');
      } else if (result.reason) {
        showLiveToast(result.reason, 'soft');
      }
      return result;
    } catch (error) {
      if (error?.code === 'stale-date') {
        refreshClock();
      }
      const msg = normalizeFitnessError(error, 'Could not save rest day.');
      showLiveToast(msg, 'soft');
      return { applied: false, error: msg };
    }
  }, [uid, todayKey, showLiveToast, refreshClock]);

  const submitLivePulse = useCallback(async ({ recipientUid, messageId }) => {
    if (!uid || !squad) {
      throw new Error('Join a live squad to pass a pulse.');
    }
    const recipient = members.find((m) => m.uid === recipientUid);
    if (!recipient) {
      throw new Error('That friend is no longer in your squad.');
    }
    try {
      const result = await sendLivePulse({
        uid,
        profile,
        squad,
        recipient,
        messageId,
        expectedDateKey: todayKey,
      });
      if (result?.sent) {
        showLiveToast(`Pulse sent to ${recipient.nickname}!`, 'lime');
      }
      return result;
    } catch (error) {
      if (error?.code === 'stale-date') {
        refreshClock();
      }
      throw error;
    }
  }, [uid, profile, squad, members, todayKey, showLiveToast, refreshClock]);

  const submitAcknowledgePulse = useCallback(async (pulseId) => {
    if (!uid || !squadId || !pulseId) return;
    const nowMs = Date.now();
    const targetPulse = pulses.find((p) => p.id === pulseId);
    if (targetPulse && isPulseExpiredDoc(targetPulse, nowMs)) {
      setPulseClockMs(nowMs);
      showLiveToast('This pulse has expired after 24 hours.', 'soft');
      return;
    }
    try {
      const res = await acknowledgeLivePulse({ uid, squadId, pulseId });
      setPulseClockMs(Date.now());
      if (res?.alreadyAcknowledged) {
        showLiveToast('You already cheered this pulse.', 'soft');
      } else if (res?.acknowledged) {
        showLiveToast('Cheer sent!', 'lime');
      }
    } catch (error) {
      setPulseClockMs(Date.now());
      showLiveToast(normalizeFitnessError(error, 'Could not acknowledge pulse.'), 'soft');
    }
  }, [uid, squadId, pulses, showLiveToast]);

  const submitClaimSquadTrophy = useCallback(async (claim) => {
    if (!uid || !claim?.squadId || !claim?.weekStartKey || !claim?.proofDateKey) return null;
    if (claimingRef.current) return null;
    claimingRef.current = true;
    setClaimPendingId(claim.claimId);
    setClaimError('');
    try {
      const result = await claimSquadChampionTrophy({
        uid,
        squadId: claim.squadId,
        weekStartKey: claim.weekStartKey,
        proofDateKey: claim.proofDateKey,
      });
      if (result?.claimed) {
        if (result.reconciledLegacy) {
          showLiveToast('Previous trophy synced — no duplicate count added.', 'soft');
        } else {
          showLiveToast('Squad Champion trophy claimed!', 'lime');
        }
      } else if (result?.alreadyClaimed) {
        showLiveToast('This week’s trophy is already claimed.', 'soft');
      }
      return result;
    } catch (error) {
      const msg = normalizeFitnessError(error, 'Could not claim this trophy right now. Please try again.');
      setClaimError(msg);
      showLiveToast(msg, 'soft');
      return { claimed: false, error: msg };
    } finally {
      claimingRef.current = false;
      setClaimPendingId(null);
    }
  }, [uid, showLiveToast]);

  const value = useMemo(
    () => ({
      isLiveMode,
      todayKey,
      weekStartKey,
      weekLabel,
      weekDays,
      historyDocs,
      historyStatusMap,
      historyLoading,
      todayDoc,
      missionCredited,
      restDayTaken,
      pulseSentToday,
      stats: {
        ...effectiveStats,
        currentStreak: streakInfo.currentStreak,
        longestStreak: Math.max(Number(effectiveStats.longestStreak) || 0, streakInfo.longestStreak),
      },
      weekDoc,
      weekCompleted,
      weekTarget,
      pendingNextWeekTarget,
      weeklyTargetState,
      pulseClockMs,
      refreshClock,
      batteryPercentage,
      remainingToTrophy,
      pulses,
      incomingPulses,
      activityFeed,
      weeklyRecap,
      comebackAvailable,
      missionPrefs,
      currentMission,
      activeMission,
      pulseModalOpen,
      setPulseModalOpen,
      liveError,
      liveToast,
      showLiveToast,
      launchMission,
      launchComebackMission,
      saveMissionPreferences,
      clearActiveMission,
      submitLiveMissionCompletion,
      submitLiveRestDay,
      submitLivePulse,
      submitAcknowledgePulse,
      claimedTrophies,
      claimedTrophiesMap,
      eligibleTrophyClaims,
      claimPendingId,
      claimError,
      submitClaimSquadTrophy,
    }),
    [
      isLiveMode,
      todayKey,
      weekStartKey,
      weekLabel,
      weekDays,
      historyDocs,
      historyStatusMap,
      historyLoading,
      todayDoc,
      missionCredited,
      restDayTaken,
      pulseSentToday,
      effectiveStats,
      streakInfo,
      weekDoc,
      weekCompleted,
      weekTarget,
      pendingNextWeekTarget,
      weeklyTargetState,
      pulseClockMs,
      refreshClock,
      batteryPercentage,
      remainingToTrophy,
      pulses,
      incomingPulses,
      activityFeed,
      weeklyRecap,
      comebackAvailable,
      missionPrefs,
      currentMission,
      activeMission,
      pulseModalOpen,
      liveError,
      liveToast,
      showLiveToast,
      launchMission,
      launchComebackMission,
      saveMissionPreferences,
      clearActiveMission,
      submitLiveMissionCompletion,
      submitLiveRestDay,
      submitLivePulse,
      submitAcknowledgePulse,
      claimedTrophies,
      claimedTrophiesMap,
      eligibleTrophyClaims,
      claimPendingId,
      claimError,
      submitClaimSquadTrophy,
    ]
  );

  return (
    <LiveFitnessContext.Provider value={value}>
      {children}
    </LiveFitnessContext.Provider>
  );
}

export function useLiveFitness() {
  const ctx = useContext(LiveFitnessContext);
  if (!ctx) {
    throw new Error('useLiveFitness must be used within LiveFitnessProvider');
  }
  return ctx;
}
