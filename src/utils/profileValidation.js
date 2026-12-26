/**
 * Pure profile validation, defaults, and sanitization helpers.
 * Zero Firebase SDK dependencies so logic is unit-testable in Node.
 *
 * Validation constraints match firebase-blueprint.json and firestore.rules verbatim.
 */

export const UID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

export const NICKNAME_MIN_LENGTH = 2;
export const NICKNAME_MAX_LENGTH = 24;
export const NICKNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _\-'.]{0,22}[A-Za-z0-9]$/;

export const ALLOWED_EXPERIENCE_LEVELS = ['beginner', 'intermediate', 'experienced'];
export const ALLOWED_ENVIRONMENTS = ['hostel', 'home', 'gym', 'outdoors'];
export const ALLOWED_DURATIONS = [2, 5, 10, 20];

export const AVATAR_OPTIONS = [
  { id: 'lime-pulse', label: 'Lime Pulse', bg: '#B7FF00', fg: '#101800', accent: '#D8FF75' },
  { id: 'moss-glow', label: 'Moss Glow', bg: '#233325', fg: '#D6F5A3', accent: '#B7FF00' },
  { id: 'pine-core', label: 'Pine Core', bg: '#152418', fg: '#E8F7EA', accent: '#8FE048' },
  { id: 'volt-spark', label: 'Volt Spark', bg: '#2B3B14', fg: '#E2FF7E', accent: '#B7FF00' },
  { id: 'sage-calm', label: 'Sage Calm', bg: '#1E2C22', fg: '#E1F0E2', accent: '#A8D8A6' },
  { id: 'mint-dash', label: 'Mint Dash', bg: '#142921', fg: '#C8F9DE', accent: '#6CE5A8' },
];

export const ALLOWED_AVATAR_IDS = AVATAR_OPTIONS.map((a) => a.id);

export const PROFILE_EDITABLE_FIELDS = [
  'nickname',
  'avatarId',
  'experienceLevel',
  'preferredEnvironment',
  'preferredDuration',
];

export const PROFILE_ALL_FIELDS = [
  'uid',
  ...PROFILE_EDITABLE_FIELDS,
  'createdAt',
  'updatedAt',
];

const NICKNAME_PREFIXES = [
  'Steady',
  'Quiet',
  'Calm',
  'Bright',
  'Fresh',
  'Swift',
  'Kind',
  'Active',
];

const NICKNAME_NOUNS = [
  'Mover',
  'Runner',
  'Walker',
  'Rep',
  'Spark',
  'Sprinter',
  'Crew',
  'Pace',
];

export function getAvatarOption(avatarId) {
  return AVATAR_OPTIONS.find((item) => item.id === avatarId) || AVATAR_OPTIONS[0];
}

export function getInitialsFromNickname(nickname) {
  const clean = String(nickname || '').trim();
  if (!clean) return 'RT';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export function generateGuestNickname(seed = '') {
  const raw = String(seed || '');
  let hash = 0;
  for (let i = 0; i < raw.length; i += 1) {
    hash = (hash * 31 + raw.charCodeAt(i)) >>> 0;
  }
  const source = raw.length > 0 ? hash : Math.floor(Math.random() * 99999);
  const prefix = NICKNAME_PREFIXES[source % NICKNAME_PREFIXES.length];
  const noun = NICKNAME_NOUNS[Math.floor(source / 7) % NICKNAME_NOUNS.length];
  const num = (source % 90) + 10;
  return `${prefix}${noun}${num}`.slice(0, NICKNAME_MAX_LENGTH);
}

export function validateNickname(value) {
  const clean = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (clean.length < NICKNAME_MIN_LENGTH) {
    return { valid: false, value: clean, error: 'Nickname must be at least 2 characters.' };
  }
  if (clean.length > NICKNAME_MAX_LENGTH) {
    return { valid: false, value: clean, error: `Nickname must be ${NICKNAME_MAX_LENGTH} characters or fewer.` };
  }
  if (!NICKNAME_PATTERN.test(clean)) {
    return {
      valid: false,
      value: clean,
      error: 'Start and end with a letter or number. Use letters, numbers, spaces, hyphens, or apostrophes.',
    };
  }
  return { valid: true, value: clean, error: null };
}

export function validateAvatarId(value) {
  if (typeof value !== 'string' || !ALLOWED_AVATAR_IDS.includes(value)) {
    return { valid: false, value: null, error: 'Please pick one of the preset avatars.' };
  }
  return { valid: true, value, error: null };
}

export function validateExperienceLevel(value) {
  if (typeof value !== 'string' || !ALLOWED_EXPERIENCE_LEVELS.includes(value)) {
    return { valid: false, value: null, error: 'Select beginner, intermediate, or experienced.' };
  }
  return { valid: true, value, error: null };
}

export function validateEnvironment(value) {
  if (typeof value !== 'string' || !ALLOWED_ENVIRONMENTS.includes(value)) {
    return { valid: false, value: null, error: 'Select hostel, home, gym, or outdoors.' };
  }
  return { valid: true, value, error: null };
}

export function validateDuration(value) {
  const num = Number(value);
  if (!Number.isInteger(num) || !ALLOWED_DURATIONS.includes(num)) {
    return { valid: false, value: null, error: 'Select 2, 5, 10, or 20 minutes.' };
  }
  return { valid: true, value: num, error: null };
}

export function createDefaultProfileFields(uid) {
  return {
    nickname: generateGuestNickname(uid),
    avatarId: ALLOWED_AVATAR_IDS[0],
    experienceLevel: 'beginner',
    preferredEnvironment: 'hostel',
    preferredDuration: 5,
  };
}

export function validateProfileInput(input = {}) {
  const errors = {};
  const nick = validateNickname(input.nickname);
  if (!nick.valid) errors.nickname = nick.error;

  const avatar = validateAvatarId(input.avatarId);
  if (!avatar.valid) errors.avatarId = avatar.error;

  const exp = validateExperienceLevel(input.experienceLevel);
  if (!exp.valid) errors.experienceLevel = exp.error;

  const env = validateEnvironment(input.preferredEnvironment);
  if (!env.valid) errors.preferredEnvironment = env.error;

  const dur = validateDuration(input.preferredDuration);
  if (!dur.valid) errors.preferredDuration = dur.error;

  const valid = Object.keys(errors).length === 0;
  return {
    valid,
    errors,
    data: valid
      ? {
          nickname: nick.value,
          avatarId: avatar.value,
          experienceLevel: exp.value,
          preferredEnvironment: env.value,
          preferredDuration: dur.value,
        }
      : null,
  };
}

export function sanitizeCreateProfilePayload(uid, input = {}) {
  if (typeof uid !== 'string' || !UID_PATTERN.test(uid)) {
    throw new Error('Invalid guest user identifier.');
  }
  const merged = {
    ...createDefaultProfileFields(uid),
    ...input,
  };
  const checked = validateProfileInput(merged);
  if (!checked.valid) {
    const firstErr = Object.values(checked.errors)[0];
    throw new Error(firstErr || 'Invalid profile fields.');
  }
  // Strict allowlist — no PII, no roles, no progress or reward fields
  return {
    uid,
    nickname: checked.data.nickname,
    avatarId: checked.data.avatarId,
    experienceLevel: checked.data.experienceLevel,
    preferredEnvironment: checked.data.preferredEnvironment,
    preferredDuration: checked.data.preferredDuration,
  };
}

export function sanitizeUpdateProfilePatch(patch = {}) {
  const checked = validateProfileInput(patch);
  if (!checked.valid) {
    const firstErr = Object.values(checked.errors)[0];
    throw new Error(firstErr || 'Invalid profile update.');
  }
  return {
    nickname: checked.data.nickname,
    avatarId: checked.data.avatarId,
    experienceLevel: checked.data.experienceLevel,
    preferredEnvironment: checked.data.preferredEnvironment,
    preferredDuration: checked.data.preferredDuration,
  };
}

export function isValidProfileDocument(doc, expectedUid) {
  if (!doc || typeof doc !== 'object') return false;
  const keys = Object.keys(doc);
  const hasAllRequired = PROFILE_ALL_FIELDS.every((k) => keys.includes(k));
  const hasOnlyAllowed = keys.every((k) => PROFILE_ALL_FIELDS.includes(k));
  if (!hasAllRequired || !hasOnlyAllowed) return false;
  if (typeof doc.uid !== 'string' || !UID_PATTERN.test(doc.uid)) return false;
  if (expectedUid && doc.uid !== expectedUid) return false;
  const checked = validateProfileInput(doc);
  return checked.valid;
}

export function buildRecoveredProfileFields(rawDoc, uid) {
  const fallback = createDefaultProfileFields(uid);
  if (!rawDoc || typeof rawDoc !== 'object') return fallback;

  const nick = validateNickname(rawDoc.nickname);
  const avatar = validateAvatarId(rawDoc.avatarId);
  const exp = validateExperienceLevel(rawDoc.experienceLevel);
  const env = validateEnvironment(rawDoc.preferredEnvironment);
  const dur = validateDuration(rawDoc.preferredDuration);

  return {
    nickname: nick.valid ? nick.value : fallback.nickname,
    avatarId: avatar.valid ? avatar.value : fallback.avatarId,
    experienceLevel: exp.valid ? exp.value : fallback.experienceLevel,
    preferredEnvironment: env.valid ? env.value : fallback.preferredEnvironment,
    preferredDuration: dur.valid ? dur.value : fallback.preferredDuration,
  };
}
