import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { COMEBACK_SPARK_MISSION } from '../data/exerciseLibrary';
import { squadService } from '../services/squadService';
import { buildPersonalizedMission } from '../utils/missionEngine';
import {
  applyMissionCompletion,
  applyPassPulse,
  applyRestDay,
  calculateBatteryPercentage,
  getRemainingToTrophy,
  shouldShowComebackSpark,
  syncCalendarBoundaries,
} from '../utils/squadLogic';
import { useKolkataClock } from './useKolkataClock';

const RepTribeContext = createContext(null);

export function RepTribeProvider({ children }) {
  const [state, setState] = useState(() => syncCalendarBoundaries(squadService.getInitialState()));
  const stateRef = useRef(state);
  const [activeMission, setActiveMission] = useState(null);
  const [toast, setToast] = useState(null);
  const [pulseModalOpen, setPulseModalOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const { todayKey, weekStartKey } = useKolkataClock();

  const commitState = useCallback((nextState) => {
    stateRef.current = nextState;
    setState(nextState);
  }, []);

  // Re-sync Demo Mode calendar boundaries automatically on IST midnight / Monday rollover / tab wake.
  useEffect(() => {
    const current = stateRef.current;
    if (current.dailyLog?.dateKey !== todayKey || current.squad?.weekStartKey !== weekStartKey) {
      commitState(syncCalendarBoundaries(current));
    }
  }, [todayKey, weekStartKey, commitState]);

  // Keep ref in sync and persist every state change locally
  useEffect(() => {
    stateRef.current = state;
    squadService.persistState(state);
  }, [state]);

  // Auto-dismiss transient toast
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  const showToast = useCallback((message, tone = 'lime') => {
    setToast({ id: Date.now(), message, tone });
  }, []);

  const batteryPercentage = useMemo(
    () => calculateBatteryPercentage(state.squad.weeklyContributions, state.squad.weeklyTarget),
    [state.squad.weeklyContributions, state.squad.weeklyTarget]
  );

  const remainingToTrophy = useMemo(
    () => getRemainingToTrophy(state.squad.weeklyContributions, state.squad.weeklyTarget),
    [state.squad.weeklyContributions, state.squad.weeklyTarget]
  );

  const comebackAvailable = useMemo(() => shouldShowComebackSpark(state), [state]);

  const unreadCount = useMemo(
    () => state.notifications.filter((n) => !n.read).length,
    [state.notifications]
  );

  const saveMissionFromPreferences = useCallback(
    (prefs) => {
      const built = buildPersonalizedMission(prefs);
      const next = {
        ...stateRef.current,
        preferences: prefs,
        currentMission: built,
      };
      commitState(next);
      setActiveMission(built);
      return built;
    },
    [commitState]
  );

  const launchMission = useCallback(
    (missionOverride = null) => {
      const chosen = missionOverride || stateRef.current.currentMission;
      setActiveMission(chosen);
      return chosen;
    },
    []
  );

  const launchComebackMission = useCallback(() => {
    setActiveMission(COMEBACK_SPARK_MISSION);
    return COMEBACK_SPARK_MISSION;
  }, []);

  const clearActiveMission = useCallback(() => {
    setActiveMission(null);
  }, []);

  const completeMission = useCallback(
    (mission) => {
      const out = applyMissionCompletion(stateRef.current, mission);
      commitState(out.state);
      return out;
    },
    [commitState]
  );

  const takeRestDay = useCallback(() => {
    const out = applyRestDay(stateRef.current);
    commitState(out.state);
    if (out.applied) {
      showToast('Rest day saved. Your streak stays protected.', 'neutral');
    } else if (out.reason) {
      showToast(out.reason, 'neutral');
    }
    return out.applied;
  }, [commitState, showToast]);

  const sendPulse = useCallback(
    (recipientId, note) => {
      const out = applyPassPulse(stateRef.current, recipientId, note);
      commitState(out.state);
      if (out.sent && out.recipient) {
        showToast(`Pulse passed to ${out.recipient.name}.`, 'lime');
      }
      return out;
    },
    [commitState, showToast]
  );

  const acknowledgeIncomingPulse = useCallback(() => {
    const prev = stateRef.current;
    commitState({
      ...prev,
      incomingPulse: prev.incomingPulse
        ? { ...prev.incomingPulse, acknowledged: true }
        : null,
      notifications: prev.notifications.map((n) =>
        n.kind === 'pulse' ? { ...n, read: true } : n
      ),
    });
    showToast('Encouragement received. Zero pressure.', 'lime');
  }, [commitState, showToast]);

  const dismissIncomingPulse = useCallback(() => {
    const prev = stateRef.current;
    commitState({
      ...prev,
      incomingPulse: prev.incomingPulse
        ? { ...prev.incomingPulse, acknowledged: true }
        : null,
    });
  }, [commitState]);

  const markAllNotificationsRead = useCallback(() => {
    const prev = stateRef.current;
    commitState({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
    });
  }, [commitState]);

  // Demo scenario NEVER clears or corrupts already-credited daily progress
  const toggleComebackDemo = useCallback(
    (enabled) => {
      const prev = stateRef.current;
      commitState({
        ...prev,
        comebackDemoActive: Boolean(enabled),
      });
      if (enabled && prev.dailyLog.missionCredited) {
        showToast('Preview ready — today’s +1 credit stays safely locked.', 'neutral');
      } else {
        showToast(
          enabled ? 'Comeback Spark demo ready on Home.' : 'Comeback Spark demo turned off.',
          'neutral'
        );
      }
    },
    [commitState, showToast]
  );

  const createSquad = useCallback(
    (payload) => {
      const next = squadService.createLocalSquad(stateRef.current, payload);
      commitState(next);
      showToast(`Created ${next.squad.name} locally.`, 'lime');
    },
    [commitState, showToast]
  );

  const joinSquad = useCallback(
    (inviteCode) => {
      const next = squadService.joinLocalSquad(stateRef.current, inviteCode);
      commitState(next);
      showToast(`Joined ${next.squad.name} locally.`, 'lime');
    },
    [commitState, showToast]
  );

  const updateSquadSettings = useCallback(
    (payload) => {
      const next = squadService.updateSquadSettings(stateRef.current, payload);
      commitState(next);
      showToast('Squad settings saved.', 'neutral');
    },
    [commitState, showToast]
  );

  const leaveSquad = useCallback(() => {
    const next = squadService.leaveSquad(stateRef.current);
    commitState(next);
    showToast('You left the squad. Solo mode active.', 'neutral');
  }, [commitState, showToast]);

  const resetDemoData = useCallback(() => {
    const fresh = squadService.resetDemoData();
    commitState(fresh);
    setActiveMission(null);
    setPulseModalOpen(false);
    setNotificationsOpen(false);
    showToast('Demo Squad reset to 9/12 (75%).', 'lime');
  }, [commitState, showToast]);

  const value = {
    state,
    activeMission,
    batteryPercentage,
    remainingToTrophy,
    comebackAvailable,
    unreadCount,
    toast,
    pulseModalOpen,
    setPulseModalOpen,
    notificationsOpen,
    setNotificationsOpen,
    showToast,
    saveMissionFromPreferences,
    launchMission,
    launchComebackMission,
    clearActiveMission,
    completeMission,
    takeRestDay,
    sendPulse,
    acknowledgeIncomingPulse,
    dismissIncomingPulse,
    markAllNotificationsRead,
    toggleComebackDemo,
    createSquad,
    joinSquad,
    updateSquadSettings,
    leaveSquad,
    resetDemoData,
  };

  return <RepTribeContext.Provider value={value}>{children}</RepTribeContext.Provider>;
}

export function useRepTribe() {
  const ctx = useContext(RepTribeContext);
  if (!ctx) {
    throw new Error('useRepTribe must be used inside RepTribeProvider');
  }
  return ctx;
}
