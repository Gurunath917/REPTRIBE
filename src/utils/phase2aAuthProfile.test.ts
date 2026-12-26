import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_AVATAR_IDS,
  ALLOWED_DURATIONS,
  buildRecoveredProfileFields,
  createDefaultProfileFields,
  generateGuestNickname,
  isValidProfileDocument,
  sanitizeCreateProfilePayload,
  sanitizeUpdateProfilePatch,
  validateAvatarId,
  validateNickname,
  validateProfileInput,
} from './profileValidation.js';
import {
  clearPersistedState,
  loadExperienceMode,
  loadPersistedState,
  saveExperienceMode,
  savePersistedState,
} from '../services/storageService.js';
import { createAuthController, mapAuthError } from '../services/authService.js';
import { createInitialDemoState } from '../data/demoData.js';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    getItem: (k: string) => (store.has(k) ? (store.get(k) ?? null) : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
}

test('nickname validation accepts clean aliases and rejects PII-like or invalid strings', () => {
  assert.equal(validateNickname('QuietMover24').valid, true);
  assert.equal(validateNickname('Jo').valid, true);
  assert.equal(validateNickname("O'Neal-01").valid, true);
  assert.equal(validateNickname('  Calm Runner  ').value, 'Calm Runner');

  assert.equal(validateNickname('').valid, false);
  assert.equal(validateNickname('A').valid, false);
  assert.equal(validateNickname('   ').valid, false);
  assert.equal(validateNickname('A'.repeat(25)).valid, false);
  assert.equal(validateNickname('user@example.com').valid, false);
  assert.equal(validateNickname('-badstart').valid, false);
  assert.equal(validateNickname('badend-').valid, false);
});

test('avatar validation allows only preset non-photo avatar IDs', () => {
  for (const id of ALLOWED_AVATAR_IDS) {
    assert.equal(validateAvatarId(id).valid, true);
  }
  assert.equal(validateAvatarId('https://example.com/photo.jpg').valid, false);
  assert.equal(validateAvatarId('custom-avatar').valid, false);
  assert.equal(validateAvatarId('').valid, false);
  assert.equal(validateAvatarId(null).valid, false);
});

test('profile defaults and create sanitizer exclude progress, roles, and PII fields', () => {
  const uid = 'guest_abc123';
  const defaults = createDefaultProfileFields(uid);
  assert.equal(validateProfileInput(defaults).valid, true);
  assert.ok(ALLOWED_DURATIONS.includes(defaults.preferredDuration));

  const generated = generateGuestNickname('seed-one');
  assert.equal(validateNickname(generated).valid, true);

  const sanitized = sanitizeCreateProfilePayload(uid, {
    nickname: 'FreshMover',
    avatarId: 'moss-glow',
    experienceLevel: 'intermediate',
    preferredEnvironment: 'home',
    preferredDuration: 10,
    // Adversarial fields must be stripped completely
    email: 'evil@example.com',
    isAdmin: true,
    role: 'superadmin',
    weeklyContributions: 99,
    personalStreak: 500,
    unlockedBadgeIds: ['squad-champion'],
  });

  assert.deepEqual(Object.keys(sanitized).sort(), [
    'avatarId',
    'experienceLevel',
    'nickname',
    'preferredDuration',
    'preferredEnvironment',
    'uid',
  ]);
  assert.equal(sanitized.uid, uid);
  assert.equal('email' in sanitized, false);
  assert.equal('isAdmin' in sanitized, false);
  assert.equal('weeklyContributions' in sanitized, false);
});

test('update patch sanitizer enforces strict editable allowlist and rejects invalid enums', () => {
  const patch = sanitizeUpdateProfilePatch({
    nickname: 'VoltSpark88',
    avatarId: 'volt-spark',
    experienceLevel: 'experienced',
    preferredEnvironment: 'gym',
    preferredDuration: 20,
    uid: 'spoofed-uid',
    createdAt: '1999-01-01',
    personalStreak: 999,
  });

  assert.deepEqual(Object.keys(patch).sort(), [
    'avatarId',
    'experienceLevel',
    'nickname',
    'preferredDuration',
    'preferredEnvironment',
  ]);

  assert.throws(() =>
    sanitizeUpdateProfilePatch({
      nickname: 'VoltSpark88',
      avatarId: 'volt-spark',
      experienceLevel: 'pro',
      preferredEnvironment: 'gym',
      preferredDuration: 20,
    })
  );
  assert.throws(() =>
    sanitizeUpdateProfilePatch({
      nickname: 'VoltSpark88',
      avatarId: 'volt-spark',
      experienceLevel: 'beginner',
      preferredEnvironment: 'gym',
      preferredDuration: 99,
    })
  );
});

test('profile document validator rejects shadow fields and mismatched UIDs; recovery produces valid defaults', () => {
  const uid = 'uid-owner-1';
  const validDoc = {
    uid,
    nickname: 'QuietWalker12',
    avatarId: 'sage-calm',
    experienceLevel: 'beginner',
    preferredEnvironment: 'hostel',
    preferredDuration: 5,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  assert.equal(isValidProfileDocument(validDoc, uid), true);
  assert.equal(isValidProfileDocument(validDoc, 'uid-other'), false);
  assert.equal(isValidProfileDocument({ ...validDoc, extraShadow: true }, uid), false);
  assert.equal(isValidProfileDocument({ ...validDoc, preferredDuration: 45 }, uid), false);

  const corruptDoc = {
    uid,
    nickname: '!',
    avatarId: 'not-real',
    experienceLevel: 'beginner',
    preferredEnvironment: 'mars',
    preferredDuration: 999,
  };
  const recovered = buildRecoveredProfileFields(corruptDoc, uid);
  assert.equal(validateProfileInput(recovered).valid, true);
  assert.equal(recovered.experienceLevel, 'beginner');
  assert.equal(recovered.preferredDuration, 5);
});

test('Demo storage reset never clears Live Mode experience selection', () => {
  const originalWindow = globalThis.window;
  globalThis.window = { localStorage: createMemoryStorage() } as unknown as Window & typeof globalThis;

  try {
    const demoState = createInitialDemoState(new Date('2026-12-24T12:00:00Z'));
    assert.equal(saveExperienceMode('live'), true);
    assert.equal(savePersistedState(demoState), true);

    assert.equal(loadExperienceMode(), 'live');
    assert.equal(loadPersistedState()?.squad.name, 'Hostel Warriors');

    // Resetting Demo Mode clears ONLY the demo state key
    assert.equal(clearPersistedState(), true);
    assert.equal(loadPersistedState(), null);
    assert.equal(loadExperienceMode(), 'live');
  } finally {
    globalThis.window = originalWindow;
  }
});

test('auth controller deduplicates concurrent anonymous sign-in and avoids duplicate users', async () => {
  let signInCalls = 0;
  let listener: ((u: { uid: string; isAnonymous: boolean } | null) => void) | null = null;
  const fakeAuth: { currentUser: { uid: string; isAnonymous: boolean } | null } = { currentUser: null };

  const controller = createAuthController({
    getAuthInstance: (() => fakeAuth) as unknown as undefined,
    isConfigured: () => true,
    subscribeAuth: ((_auth: unknown, cb: (u: { uid: string; isAnonymous: boolean } | null) => void) => {
      listener = cb;
      return () => {
        listener = null;
      };
    }) as unknown as undefined,
    anonSignIn: (async () => {
      signInCalls += 1;
      await new Promise((r) => setTimeout(r, 15));
      fakeAuth.currentUser = { uid: 'guest-uid-1', isAnonymous: true };
      return { user: fakeAuth.currentUser };
    }) as unknown as undefined,
  });

  // Two simultaneous calls must share the same anonymous sign-in request
  const [u1, u2] = await Promise.all([
    controller.ensureGuestSession(),
    controller.ensureGuestSession(),
  ]);
  assert.equal(signInCalls, 1);
  assert.equal(u1.uid, 'guest-uid-1');
  assert.equal(u2.uid, 'guest-uid-1');

  // Calling again when session exists must reuse currentUser with zero extra sign-ins
  const u3 = await controller.ensureGuestSession();
  assert.equal(signInCalls, 1);
  assert.equal(u3.uid, 'guest-uid-1');

  // Observe & unsubscribe cleans up safely
  let observedUid: string | null = null;
  const unsub = controller.observeGuestAuth({
    onSession: (u: { uid: string }) => {
      observedUid = u.uid;
    },
    onMissing: () => {},
    onError: () => {},
  });
  const emit = listener as ((u: { uid: string; isAnonymous: boolean } | null) => void) | null;
  emit?.({ uid: 'guest-uid-1', isAnonymous: true });
  assert.equal(observedUid, 'guest-uid-1');
  unsub();
  assert.equal(listener, null);
});

test('auth error mapping honestly identifies disabled Anonymous Auth and missing config', () => {
  const disabled = mapAuthError({ code: 'auth/operation-not-allowed' });
  assert.equal(disabled.needsConsoleSetup, true);
  assert.match(disabled.message, /anonymous/i);

  const missing = mapAuthError({ code: 'auth/configuration-not-found' });
  assert.equal(missing.needsConsoleSetup, true);

  const offline = mapAuthError({ code: 'auth/network-request-failed' });
  assert.equal(offline.needsConsoleSetup, false);
  assert.match(offline.message, /network/i);
});
