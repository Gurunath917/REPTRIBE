import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  getFirebaseProjectMeta,
  isFirebaseConfigured,
  parseFirestoreErrorMessage,
  testFirestoreConnection,
} from '../firebase/firebaseConfig';
import { authService, mapAuthError } from '../services/authService';
import {
  ensureUserProfile,
  repairUserProfile,
  updateUserProfile,
} from '../services/profileService';
import { loadExperienceMode, saveExperienceMode } from '../services/storageService';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [mode, setModeState] = useState(() => loadExperienceMode());
  const [authStatus, setAuthStatus] = useState('idle'); // 'idle' | 'loading' | 'ready' | 'error'
  const [profileStatus, setProfileStatus] = useState('idle'); // 'idle' | 'loading' | 'ready' | 'invalid' | 'error'
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [suggestedRecovery, setSuggestedRecovery] = useState(null);
  const [error, setError] = useState(null);
  const [retryCount, setRetryCount] = useState(0);

  const profileBootUidRef = useRef(null);
  const configured = isFirebaseConfigured();
  const projectMeta = getFirebaseProjectMeta();

  const setExperienceMode = useCallback((nextMode) => {
    const safeMode = nextMode === 'live' ? 'live' : 'demo';
    saveExperienceMode(safeMode);
    setModeState(safeMode);
    if (safeMode === 'demo') {
      setError(null);
    }
  }, []);

  const loadProfileForUser = useCallback(async (firebaseUser, { force = false } = {}) => {
    if (!firebaseUser?.uid) return;
    if (!force && profileBootUidRef.current === firebaseUser.uid) return;
    profileBootUidRef.current = firebaseUser.uid;

    setProfileStatus('loading');
    setError(null);

    try {
      const conn = await testFirestoreConnection({ force });
      if (!conn.reachable) {
        setProfileStatus('error');
        setError({
          kind: 'firestore-offline',
          needsConsoleSetup: false,
          message: conn.reason || 'Unable to connect to Cloud Firestore.',
        });
        profileBootUidRef.current = null;
        return;
      }

      const result = await ensureUserProfile(firebaseUser.uid);
      if (result.status === 'invalid') {
        setProfile(null);
        setSuggestedRecovery(result.suggestedRecovery);
        setProfileStatus('invalid');
        setError({
          kind: 'profile-invalid',
          needsConsoleSetup: false,
          message: 'Your saved profile has unexpected or outdated fields. Review and save to repair it safely.',
        });
        return;
      }

      setProfile(result.profile);
      setSuggestedRecovery(null);
      setProfileStatus('ready');
    } catch (err) {
      profileBootUidRef.current = null;
      setProfileStatus('error');
      setError({
        kind: 'firestore',
        needsConsoleSetup: false,
        message: parseFirestoreErrorMessage(err, 'Could not load your live guest profile.'),
      });
    }
  }, []);

  // Only connect to Firebase when the user explicitly selects Live Mode.
  // Demo Mode stays 100% local and zero-network.
  useEffect(() => {
    if (mode !== 'live') {
      return undefined;
    }

    if (!configured) {
      setAuthStatus('error');
      setProfileStatus('idle');
      setError({
        kind: 'config',
        needsConsoleSetup: true,
        message: 'Firebase configuration is missing. Live Mode cannot connect right now.',
      });
      return undefined;
    }

    let cancelled = false;
    setAuthStatus('loading');
    setError(null);

    const unsubscribe = authService.observeGuestAuth({
      onSession: (firebaseUser) => {
        if (cancelled) return;
        setUser(firebaseUser);
        setAuthStatus('ready');
        loadProfileForUser(firebaseUser, { force: retryCount > 0 });
      },
      onMissing: () => {
        if (cancelled) return;
        authService
          .ensureGuestSession()
          .then((guestUser) => {
            if (cancelled) return;
            setUser(guestUser);
            setAuthStatus('ready');
            loadProfileForUser(guestUser, { force: retryCount > 0 });
          })
          .catch((err) => {
            if (cancelled) return;
            const mapped = mapAuthError(err);
            setAuthStatus('error');
            setProfileStatus('idle');
            setError({
              kind: 'auth',
              code: mapped.code,
              needsConsoleSetup: mapped.needsConsoleSetup,
              message: mapped.message,
            });
          });
      },
      onError: (mapped) => {
        if (cancelled) return;
        setAuthStatus('error');
        setProfileStatus('idle');
        setError({
          kind: 'auth',
          code: mapped.code,
          needsConsoleSetup: mapped.needsConsoleSetup,
          message: mapped.message,
        });
      },
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [mode, configured, retryCount, loadProfileForUser]);

  const retryLiveConnection = useCallback(() => {
    profileBootUidRef.current = null;
    setError(null);
    setRetryCount((c) => c + 1);
  }, []);

  const saveLiveProfile = useCallback(
    async (patch) => {
      if (!user?.uid) {
        throw new Error('Guest session is not ready yet.');
      }
      try {
        const updated = await updateUserProfile(user.uid, patch);
        setProfile(updated);
        setSuggestedRecovery(null);
        setProfileStatus('ready');
        setError(null);
        return updated;
      } catch (err) {
        const message = parseFirestoreErrorMessage(err, 'Could not save your profile changes.');
        throw new Error(message);
      }
    },
    [user?.uid]
  );

  const repairInvalidProfile = useCallback(
    async (patch) => {
      if (!user?.uid) {
        throw new Error('Guest session is not ready yet.');
      }
      try {
        const repaired = await repairUserProfile(user.uid, patch);
        setProfile(repaired);
        setSuggestedRecovery(null);
        setProfileStatus('ready');
        setError(null);
        return repaired;
      } catch (err) {
        const message = parseFirestoreErrorMessage(err, 'Could not repair your profile.');
        throw new Error(message);
      }
    },
    [user?.uid]
  );

  const value = {
    mode,
    isLiveMode: mode === 'live',
    isDemoMode: mode !== 'live',
    setExperienceMode,
    isFirebaseConfigured: configured,
    projectMeta,
    authStatus,
    profileStatus,
    user,
    profile,
    suggestedRecovery,
    error,
    retryLiveConnection,
    saveLiveProfile,
    repairInvalidProfile,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
