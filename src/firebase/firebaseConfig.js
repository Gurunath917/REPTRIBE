/**
 * Reusable Firebase Web SDK foundation for REPTRIBE Phase 2A.
 *
 * Uses the modular SDK with singleton initialization and explicitly binds
 * the provisioned Firestore Enterprise database ID.
 * Never logs or exports private secrets or service account credentials.
 */

import { getApp, getApps, initializeApp } from 'firebase/app';
import { browserLocalPersistence, getAuth, setPersistence } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
};

let cachedApp = null;
let cachedAuth = null;
let cachedDb = null;
let persistenceConfigured = false;
let connectionChecked = false;

export function isFirebaseConfigured() {
  if (!firebaseConfig || typeof firebaseConfig !== 'object') return false;
  const required = ['apiKey', 'authDomain', 'projectId', 'appId', 'firestoreDatabaseId'];
  return required.every((key) => {
    const val = firebaseConfig[key];
    return typeof val === 'string' && val.trim().length > 0 && !val.includes('YOUR_') && val !== 'remixed-project-id';
  });
}

export function getFirebaseProjectMeta() {
  if (!isFirebaseConfigured()) {
    return { configured: false, projectId: null, databaseId: null };
  }
  return {
    configured: true,
    projectId: firebaseConfig.projectId,
    databaseId: firebaseConfig.firestoreDatabaseId,
  };
}

export function getFirebaseApp() {
  if (!isFirebaseConfigured()) {
    throw new Error('Firebase configuration is missing or incomplete.');
  }
  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  }
  return cachedApp;
}

export function getFirebaseAuth() {
  if (!cachedAuth) {
    const app = getFirebaseApp();
    cachedAuth = getAuth(app);
  }
  if (!persistenceConfigured && typeof window !== 'undefined') {
    persistenceConfigured = true;
    setPersistence(cachedAuth, browserLocalPersistence).catch(() => {
      // Non-fatal in private browsing modes that restrict local persistence
    });
  }
  return cachedAuth;
}

export function getFirebaseDb() {
  if (!cachedDb) {
    const app = getFirebaseApp();
    // Explicitly bind the provisioned Enterprise database ID rather than (default)
    cachedDb = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
  return cachedDb;
}

export function handleFirestoreError(error, operationType, path) {
  let authInfo = {};
  try {
    const currentUser = cachedAuth?.currentUser || null;
    authInfo = {
      userId: currentUser?.uid ?? null,
      email: currentUser?.email ?? null,
      emailVerified: currentUser?.emailVerified ?? null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId ?? null,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    };
  } catch {
    authInfo = {};
  }

  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    code: error?.code || null,
    authInfo,
    operationType,
    path: path ?? null,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function parseFirestoreErrorMessage(error, fallback = 'Could not reach Cloud Firestore.') {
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
    // Raw message is not JSON
  }

  if (code === 'permission-denied' || /missing or insufficient permissions/i.test(message)) {
    return 'Permission denied by Firestore security rules. Please retry or check deployed rules.';
  }
  if (
    code === 'unavailable' ||
    /client is offline|network|failed to fetch/i.test(message)
  ) {
    return 'Unable to reach Cloud Firestore. Check your connection and try again.';
  }
  if (code === 'resource-exhausted' || /quota exceeded/i.test(message)) {
    return 'Daily database quota reached. Please try again tomorrow.';
  }
  return fallback;
}

/**
 * Validates server connectivity without opening any public Firestore collection.
 * A permission-denied response from default-deny rules proves the server is reachable.
 */
export async function testFirestoreConnection({ force = false } = {}) {
  if (!isFirebaseConfigured()) {
    return { reachable: false, offline: false, reason: 'Firebase is not configured.' };
  }
  if (connectionChecked && !force) {
    return { reachable: true, offline: false, reason: null };
  }
  connectionChecked = true;
  try {
    const db = getFirebaseDb();
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { reachable: true, offline: false, reason: null };
  } catch (error) {
    const code = error?.code || '';
    const msg = error instanceof Error ? error.message : String(error);
    if (code === 'permission-denied' || /missing or insufficient permissions/i.test(msg)) {
      // Expected under strict default-deny security rules — server responded!
      return { reachable: true, offline: false, reason: null };
    }
    if (code === 'unavailable' || /the client is offline/i.test(msg)) {
      connectionChecked = false;
      return {
        reachable: false,
        offline: true,
        reason: 'Firestore reports the client is offline. Check your network and Firebase configuration.',
      };
    }
    return { reachable: true, offline: false, reason: null };
  }
}
