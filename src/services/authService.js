/**
 * Anonymous Authentication service for REPTRIBE Phase 2A.
 *
 * Uses injectable Firebase Auth adapters so initialization, session restore,
 * duplicate sign-in prevention, and error mapping are directly unit-testable.
 */

import { onAuthStateChanged, signInAnonymously } from 'firebase/auth';
import { getFirebaseAuth, isFirebaseConfigured } from '../firebase/firebaseConfig';

export function mapAuthError(error) {
  const code = error?.code || '';
  const msg = error instanceof Error ? error.message : String(error || '');

  if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
    return {
      code: code || 'auth/operation-not-allowed',
      needsConsoleSetup: true,
      message:
        'Anonymous sign-in is disabled in Firebase Console. Enable Authentication → Sign-in method → Anonymous to use Live Mode.',
    };
  }
  if (code === 'auth/network-request-failed' || /network/i.test(msg)) {
    return {
      code: code || 'auth/network-request-failed',
      needsConsoleSetup: false,
      message: 'Network error while connecting to Firebase Authentication. Check your internet and retry.',
    };
  }
  if (code === 'auth/configuration-not-found' || code === 'auth/invalid-api-key') {
    return {
      code: code || 'auth/configuration-not-found',
      needsConsoleSetup: true,
      message: 'Firebase Authentication is not configured for this project yet.',
    };
  }
  if (code === 'auth/too-many-requests') {
    return {
      code,
      needsConsoleSetup: false,
      message: 'Too many sign-in attempts right now. Please wait a moment and retry.',
    };
  }
  return {
    code: code || 'auth/unknown',
    needsConsoleSetup: false,
    message: msg || 'Could not start a guest session. Please try again.',
  };
}

/**
 * Factory creating an isolated guest-auth controller.
 * Ensures concurrent sign-in requests share a single in-flight promise so duplicate
 * anonymous accounts are never created during React StrictMode double-effects.
 */
export function createAuthController({
  getAuthInstance = getFirebaseAuth,
  isConfigured = isFirebaseConfigured,
  subscribeAuth = onAuthStateChanged,
  anonSignIn = signInAnonymously,
} = {}) {
  let pendingSignIn = null;

  async function ensureGuestSession() {
    if (!isConfigured()) {
      const err = new Error('Firebase configuration is missing.');
      err.code = 'auth/configuration-not-found';
      throw err;
    }

    const auth = getAuthInstance();
    if (auth.currentUser) {
      return auth.currentUser;
    }

    if (!pendingSignIn) {
      pendingSignIn = Promise.resolve()
        .then(() => anonSignIn(auth))
        .then((cred) => cred.user)
        .finally(() => {
          pendingSignIn = null;
        });
    }

    return pendingSignIn;
  }

  function observeGuestAuth({ onSession, onMissing, onError }) {
    if (!isConfigured()) {
      const err = new Error('Firebase configuration is missing.');
      err.code = 'auth/configuration-not-found';
      onError?.(mapAuthError(err));
      return () => {};
    }

    let cancelled = false;
    let unsubscribe = () => {};

    try {
      const auth = getAuthInstance();
      unsubscribe = subscribeAuth(
        auth,
        (firebaseUser) => {
          if (cancelled) return;
          if (firebaseUser) {
            onSession?.(firebaseUser);
          } else {
            onMissing?.();
          }
        },
        (err) => {
          if (cancelled) return;
          onError?.(mapAuthError(err));
        }
      );
    } catch (err) {
      onError?.(mapAuthError(err));
    }

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }

  return {
    ensureGuestSession,
    observeGuestAuth,
  };
}

export const authService = createAuthController();
