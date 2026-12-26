/**
 * Firestore User Profile service for REPTRIBE Phase 2A.
 *
 * Stores ONLY private non-PII profile and workout preference fields at users/{uid}.
 * Keeps earned contributions, badges, and squad state strictly out of this document.
 */

import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  getFirebaseDb,
  handleFirestoreError,
  OperationType,
} from '../firebase/firebaseConfig';
import {
  buildRecoveredProfileFields,
  isValidProfileDocument,
  sanitizeCreateProfilePayload,
  sanitizeUpdateProfilePatch,
} from '../utils/profileValidation';

const USERS_COLLECTION = 'users';

function profilePath(uid) {
  return `${USERS_COLLECTION}/${uid}`;
}

function serializeTimestamp(value) {
  if (!value) return null;
  if (typeof value?.toDate === 'function') {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return null;
}

function formatProfileForUI(data) {
  return {
    uid: data.uid,
    nickname: data.nickname,
    avatarId: data.avatarId,
    experienceLevel: data.experienceLevel,
    preferredEnvironment: data.preferredEnvironment,
    preferredDuration: data.preferredDuration,
    createdAt: serializeTimestamp(data.createdAt),
    updatedAt: serializeTimestamp(data.updatedAt),
  };
}

/**
 * Idempotent profile loader / creator.
 * Never overwrites existing valid preferences on refresh.
 * Flags malformed existing documents cleanly for explicit recovery.
 */
export async function ensureUserProfile(uid, defaultOverrides = {}) {
  const path = profilePath(uid);
  const db = getFirebaseDb();
  const ref = doc(db, USERS_COLLECTION, uid);

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (snap.exists()) {
    const raw = snap.data();
    if (!isValidProfileDocument(raw, uid)) {
      return {
        status: 'invalid',
        created: false,
        profile: null,
        suggestedRecovery: buildRecoveredProfileFields(raw, uid),
      };
    }
    return {
      status: 'ready',
      created: false,
      profile: formatProfileForUI(raw),
      suggestedRecovery: null,
    };
  }

  // Create exactly once using server-generated timestamps
  const payload = sanitizeCreateProfilePayload(uid, defaultOverrides);
  try {
    await setDoc(ref, {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  try {
    const createdSnap = await getDoc(ref);
    if (!createdSnap.exists()) {
      throw new Error('Created profile could not be read back from Firestore.');
    }
    const createdRaw = createdSnap.data();
    if (!isValidProfileDocument(createdRaw, uid)) {
      return {
        status: 'invalid',
        created: true,
        profile: null,
        suggestedRecovery: buildRecoveredProfileFields(createdRaw, uid),
      };
    }
    return {
      status: 'ready',
      created: true,
      profile: formatProfileForUI(createdRaw),
      suggestedRecovery: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function updateUserProfile(uid, patch) {
  const path = profilePath(uid);
  const safePatch = sanitizeUpdateProfilePatch(patch);
  const db = getFirebaseDb();
  const ref = doc(db, USERS_COLLECTION, uid);

  try {
    await updateDoc(ref, {
      ...safePatch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  try {
    const updatedSnap = await getDoc(ref);
    if (!updatedSnap.exists()) {
      throw new Error('Profile document disappeared after update.');
    }
    return formatProfileForUI(updatedSnap.data());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Safely repairs an existing invalid profile document by updating only the
 * editable fields while preserving immutable uid and createdAt.
 */
export async function repairUserProfile(uid, patch) {
  return updateUserProfile(uid, patch);
}
