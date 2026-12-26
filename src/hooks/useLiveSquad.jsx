import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  closeLiveSquad,
  createLiveSquad,
  joinLiveSquad,
  leaveLiveSquad,
  normalizeSquadError,
  regenerateSquadInvite,
  removeSquadMember,
  revokeSquadInvite,
  subscribeToMembership,
  subscribeToSquad,
  subscribeToSquadInvite,
  subscribeToSquadMembers,
  syncMemberProfileDisplay,
  transferSquadOwnership,
  updateLiveSquadSettings,
} from '../services/liveSquadService';
import {
  clearPendingInviteCode,
  loadPendingInviteCode,
  savePendingInviteCode,
} from '../services/storageService';
import { useAuth } from './useAuth';

const LiveSquadContext = createContext(null);

export function LiveSquadProvider({ children }) {
  const { isLiveMode, authStatus, profileStatus, user, profile } = useAuth();

  const [membership, setMembership] = useState(null);
  const [membershipLoaded, setMembershipLoaded] = useState(false);
  const [squad, setSquad] = useState(null);
  const [members, setMembers] = useState([]);
  const [inviteState, setInviteState] = useState(null);
  const [squadLoaded, setSquadLoaded] = useState(false);
  const [error, setError] = useState(null);
  const [wasRemoved, setWasRemoved] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);
  const [retryTick, setRetryTick] = useState(0);
  const [pendingInviteCode, setPendingInviteCodeState] = useState(() => loadPendingInviteCode());

  const hadSquadRef = useRef(false);
  const selfLeavingRef = useRef(false);
  const actionLockRef = useRef(false);
  const lastDisplaySyncRef = useRef('');

  const setPendingInviteCode = useCallback((code) => {
    if (!code) {
      clearPendingInviteCode();
      setPendingInviteCodeState(null);
      return;
    }
    savePendingInviteCode(code);
    setPendingInviteCodeState(String(code).trim().toUpperCase());
  }, []);

  const clearRemovedNotice = useCallback(() => {
    setWasRemoved(false);
  }, []);

  // 1. Observe current user's single active membership document.
  useEffect(() => {
    if (!isLiveMode || authStatus !== 'ready' || !user?.uid) {
      setMembership(null);
      setMembershipLoaded(false);
      setSquad(null);
      setMembers([]);
      setInviteState(null);
      setSquadLoaded(false);
      setError(null);
      hadSquadRef.current = false;
      return undefined;
    }

    setMembershipLoaded(false);
    setError(null);

    const unsubscribe = subscribeToMembership(user.uid, {
      onData: (data) => {
        const prevHadSquad = hadSquadRef.current;
        if (!data && prevHadSquad && !selfLeavingRef.current) {
          setWasRemoved(true);
        }
        if (!data) {
          selfLeavingRef.current = false;
        }
        hadSquadRef.current = Boolean(data?.squadId);
        setMembership(data);
        setMembershipLoaded(true);
        setError(null);
      },
      onError: (err) => {
        setError(normalizeSquadError(err, 'Could not sync your squad membership right now.'));
        setMembershipLoaded(true);
      },
    });

    return () => {
      unsubscribe();
    };
  }, [isLiveMode, authStatus, user?.uid, retryTick]);

  // 2. When a membership exists, subscribe to squad metadata, roster, and private invite pointer.
  const activeSquadId = membership?.squadId || null;

  useEffect(() => {
    if (!isLiveMode || authStatus !== 'ready' || !user?.uid || !activeSquadId) {
      setSquad(null);
      setMembers([]);
      setInviteState(null);
      setSquadLoaded(Boolean(membershipLoaded));
      return undefined;
    }

    setSquadLoaded(false);
    let squadReady = false;
    let membersReady = false;
    const markReady = () => {
      if (squadReady && membersReady) {
        setSquadLoaded(true);
      }
    };

    const unsubSquad = subscribeToSquad(activeSquadId, {
      onData: (data) => {
        setSquad(data);
        squadReady = true;
        markReady();
      },
      onError: (err) => {
        // Ignore transient permission error right after removal/leave
        if (hadSquadRef.current && !selfLeavingRef.current) {
          setError(normalizeSquadError(err, 'Could not load squad details.'));
        }
        squadReady = true;
        markReady();
      },
    });

    const unsubMembers = subscribeToSquadMembers(activeSquadId, {
      onData: (list) => {
        setMembers(list);
        membersReady = true;
        markReady();
      },
      onError: (err) => {
        if (hadSquadRef.current && !selfLeavingRef.current) {
          setError(normalizeSquadError(err, 'Could not sync squad members.'));
        }
        membersReady = true;
        markReady();
      },
    });

    const unsubInvite = subscribeToSquadInvite(activeSquadId, {
      onData: (data) => {
        setInviteState(data);
      },
      onError: () => {
        setInviteState(null);
      },
    });

    return () => {
      unsubSquad();
      unsubMembers();
      unsubInvite();
    };
  }, [isLiveMode, authStatus, user?.uid, activeSquadId, membershipLoaded, retryTick]);

  // 3. Keep the member's squad display nickname/avatar synced when they update their Live Profile.
  useEffect(() => {
    if (!isLiveMode || !user?.uid || !activeSquadId || profileStatus !== 'ready' || !profile) {
      return;
    }
    const mine = members.find((m) => m.uid === user.uid);
    if (!mine) return;
    const syncKey = `${activeSquadId}|${profile.nickname}|${profile.avatarId}`;
    if (mine.nickname === profile.nickname && mine.avatarId === profile.avatarId) {
      lastDisplaySyncRef.current = syncKey;
      return;
    }
    if (lastDisplaySyncRef.current === syncKey) return;
    lastDisplaySyncRef.current = syncKey;
    syncMemberProfileDisplay({ squadId: activeSquadId, uid: user.uid, profile });
  }, [isLiveMode, user?.uid, activeSquadId, profileStatus, profile, members]);

  const runAction = useCallback(async (actionName, fn) => {
    if (actionLockRef.current) {
      throw new Error('Another squad update is already in progress.');
    }
    actionLockRef.current = true;
    setPendingAction(actionName);
    setError(null);
    try {
      return await fn();
    } catch (err) {
      const msg = normalizeSquadError(err, 'Could not complete that squad action.');
      throw new Error(msg);
    } finally {
      actionLockRef.current = false;
      setPendingAction(null);
    }
  }, []);

  const createSquad = useCallback(
    (payload) =>
      runAction('create', async () => {
        setWasRemoved(false);
        const result = await createLiveSquad({
          uid: user?.uid,
          profile,
          ...payload,
        });
        setPendingInviteCode(null);
        return result;
      }),
    [runAction, user?.uid, profile, setPendingInviteCode]
  );

  const joinSquadByCode = useCallback(
    (inviteCode) =>
      runAction('join', async () => {
        setWasRemoved(false);
        const result = await joinLiveSquad({
          uid: user?.uid,
          profile,
          inviteCode,
        });
        setPendingInviteCode(null);
        return result;
      }),
    [runAction, user?.uid, profile, setPendingInviteCode]
  );

  const updateSettings = useCallback(
    (payload) =>
      runAction('settings', async () => {
        if (!activeSquadId) throw new Error('No active squad found.');
        return updateLiveSquadSettings({ squadId: activeSquadId, ...payload });
      }),
    [runAction, activeSquadId]
  );

  const regenerateInvite = useCallback(
    () =>
      runAction('regenerate-invite', async () => {
        if (!activeSquadId || !user?.uid) throw new Error('No active squad found.');
        return regenerateSquadInvite({
          squadId: activeSquadId,
          ownerUid: user.uid,
          currentInviteCode: inviteState?.activeInviteCode || null,
        });
      }),
    [runAction, activeSquadId, user?.uid, inviteState?.activeInviteCode]
  );

  const revokeInvite = useCallback(
    () =>
      runAction('revoke-invite', async () => {
        if (!activeSquadId) throw new Error('No active squad found.');
        await revokeSquadInvite({ squadId: activeSquadId });
      }),
    [runAction, activeSquadId]
  );

  const leaveSquad = useCallback(
    () =>
      runAction('leave', async () => {
        if (!activeSquadId || !user?.uid) throw new Error('No active squad found.');
        selfLeavingRef.current = true;
        try {
          await leaveLiveSquad({ squadId: activeSquadId, uid: user.uid });
        } catch (err) {
          selfLeavingRef.current = false;
          throw err;
        }
      }),
    [runAction, activeSquadId, user?.uid]
  );

  const removeMember = useCallback(
    (targetUid) =>
      runAction('remove-member', async () => {
        if (!activeSquadId || !user?.uid) throw new Error('No active squad found.');
        await removeSquadMember({
          squadId: activeSquadId,
          ownerUid: user.uid,
          targetUid,
        });
      }),
    [runAction, activeSquadId, user?.uid]
  );

  const transferOwnership = useCallback(
    (newOwnerUid) =>
      runAction('transfer', async () => {
        if (!activeSquadId || !user?.uid) throw new Error('No active squad found.');
        await transferSquadOwnership({
          squadId: activeSquadId,
          currentOwnerUid: user.uid,
          newOwnerUid,
        });
      }),
    [runAction, activeSquadId, user?.uid]
  );

  const closeSquad = useCallback(
    () =>
      runAction('close', async () => {
        if (!activeSquadId || !user?.uid) throw new Error('No active squad found.');
        selfLeavingRef.current = true;
        try {
          await closeLiveSquad({ squadId: activeSquadId, ownerUid: user.uid });
        } catch (err) {
          selfLeavingRef.current = false;
          throw err;
        }
      }),
    [runAction, activeSquadId, user?.uid]
  );

  const retrySync = useCallback(() => {
    setError(null);
    setRetryTick((t) => t + 1);
  }, []);

  const isOwner = Boolean(squad && user?.uid && squad.ownerUid === user.uid);
  const isLoading =
    isLiveMode &&
    (authStatus === 'loading' ||
      (authStatus === 'ready' && (!membershipLoaded || (activeSquadId && !squadLoaded))));

  const value = {
    membership,
    squad,
    members,
    inviteState,
    activeInviteCode: inviteState?.status === 'active' ? inviteState.activeInviteCode : null,
    isOwner,
    isLoading,
    error,
    wasRemoved,
    clearRemovedNotice,
    pendingAction,
    pendingInviteCode,
    setPendingInviteCode,
    retrySync,
    createSquad,
    joinSquadByCode,
    updateSettings,
    regenerateInvite,
    revokeInvite,
    leaveSquad,
    removeMember,
    transferOwnership,
    closeSquad,
  };

  return <LiveSquadContext.Provider value={value}>{children}</LiveSquadContext.Provider>;
}

export function useLiveSquad() {
  const ctx = useContext(LiveSquadContext);
  if (!ctx) {
    throw new Error('useLiveSquad must be used inside LiveSquadProvider');
  }
  return ctx;
}
