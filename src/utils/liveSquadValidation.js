/**
 * Pure validation, invite-code generation, and schema checks for Live Squads.
 * Zero Firebase SDK dependencies so all helpers are directly unit-testable in Node.
 *
 * Constraints mirror firebase-blueprint.json and firestore.rules verbatim.
 */

import {
  ALLOWED_AVATAR_IDS,
  NICKNAME_PATTERN,
  UID_PATTERN,
  validateNickname,
} from './profileValidation.js';

export const SQUAD_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;
export const MAX_SQUAD_MEMBERS = 6;
export const MIN_WEEKLY_TARGET = 2;
export const MAX_WEEKLY_TARGET = 30;

export const SQUAD_NAME_MIN_LENGTH = 2;
export const SQUAD_NAME_MAX_LENGTH = 30;
export const SQUAD_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _\-'.&]{0,28}[A-Za-z0-9]$/;

// Unambiguous alphabet: excludes 0, O, 1, I
export const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_LENGTH = 8;
export const INVITE_CODE_PATTERN = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;

// Reserved local Demo Mode invite codes must never be accepted in Live Mode
export const DEMO_INVITE_CODES = new Set([
  'HW-2026',
  'HW2026',
  'MORNING7',
  'STEPS12',
  'HOSTEL24',
]);

export const SQUAD_EMBLEM_OPTIONS = [
  { id: 'shield', label: 'Shield' },
  { id: 'flame', label: 'Flame' },
  { id: 'zap', label: 'Pulse' },
  { id: 'compass', label: 'Compass' },
  { id: 'mountain', label: 'Summit' },
  { id: 'sparkles', label: 'Spark' },
];

export const ALLOWED_EMBLEM_IDS = SQUAD_EMBLEM_OPTIONS.map((item) => item.id);

export const SQUAD_ALL_FIELDS = [
  'id',
  'name',
  'emblemId',
  'ownerUid',
  'memberCount',
  'maxMembers',
  'weeklyTarget',
  'status',
  'lastActionUid',
  'createdAt',
  'updatedAt',
];

export const MEMBER_ALL_FIELDS = [
  'uid',
  'squadId',
  'nickname',
  'avatarId',
  'role',
  'joinedInviteCode',
  'joinedAt',
];

export const MEMBERSHIP_ALL_FIELDS = [
  'uid',
  'squadId',
  'role',
  'joinedAt',
  'updatedAt',
];

export const INVITE_ALL_FIELDS = [
  'code',
  'squadId',
  'ownerUid',
  'status',
  'createdAt',
  'updatedAt',
];

export const PRIVATE_INVITE_ALL_FIELDS = [
  'activeInviteCode',
  'status',
  'updatedAt',
];

export function normalizeSquadName(raw) {
  return String(raw ?? '').trim().replace(/\s+/g, ' ');
}

export function validateSquadName(raw) {
  const clean = normalizeSquadName(raw);
  if (clean.length < SQUAD_NAME_MIN_LENGTH) {
    return { valid: false, value: clean, error: 'Squad name must be at least 2 characters.' };
  }
  if (clean.length > SQUAD_NAME_MAX_LENGTH) {
    return {
      valid: false,
      value: clean,
      error: `Squad name must be ${SQUAD_NAME_MAX_LENGTH} characters or fewer.`,
    };
  }
  if (!SQUAD_NAME_PATTERN.test(clean)) {
    return {
      valid: false,
      value: clean,
      error: 'Start and end with a letter or number. Use letters, numbers, spaces, hyphens, &, or apostrophes.',
    };
  }
  return { valid: true, value: clean, error: null };
}

export function validateEmblemId(value) {
  if (typeof value !== 'string' || !ALLOWED_EMBLEM_IDS.includes(value)) {
    return { valid: false, value: null, error: 'Choose one of the squad emblems.' };
  }
  return { valid: true, value, error: null };
}

export function getWeeklyTargetBounds(memberCount = 1) {
  const safeCount = Math.max(1, Math.min(MAX_SQUAD_MEMBERS, Number(memberCount) || 1));
  return {
    min: Math.max(MIN_WEEKLY_TARGET, safeCount * 2),
    max: MAX_WEEKLY_TARGET,
    suggested: Math.min(MAX_WEEKLY_TARGET, Math.max(3, safeCount * 3)),
  };
}

export function validateWeeklyTarget(value) {
  const num = Number(value);
  if (!Number.isInteger(num) || num < MIN_WEEKLY_TARGET || num > MAX_WEEKLY_TARGET) {
    return {
      valid: false,
      value: null,
      error: `Weekly goal must be a whole number between ${MIN_WEEKLY_TARGET} and ${MAX_WEEKLY_TARGET} missions.`,
    };
  }
  return { valid: true, value: num, error: null };
}

export function validateCreateSquadInput(input = {}) {
  const errors = {};
  const name = validateSquadName(input.name);
  if (!name.valid) errors.name = name.error;

  const emblem = validateEmblemId(input.emblemId);
  if (!emblem.valid) errors.emblemId = emblem.error;

  const target = validateWeeklyTarget(input.weeklyTarget);
  if (!target.valid) errors.weeklyTarget = target.error;

  const valid = Object.keys(errors).length === 0;
  return {
    valid,
    errors,
    data: valid
      ? {
          name: name.value,
          emblemId: emblem.value,
          weeklyTarget: target.value,
        }
      : null,
  };
}

export function normalizeInviteCode(raw) {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/[\s\-_]+/g, '')
    .trim();
}

export function isDemoInviteCode(raw) {
  const upper = String(raw ?? '').trim().toUpperCase();
  const compact = normalizeInviteCode(raw);
  return DEMO_INVITE_CODES.has(upper) || DEMO_INVITE_CODES.has(compact);
}

export function isValidInviteCode(raw) {
  const normalized = normalizeInviteCode(raw);
  if (!normalized || isDemoInviteCode(normalized)) return false;
  return INVITE_CODE_PATTERN.test(normalized);
}

export function validateInviteCodeInput(raw) {
  const normalized = normalizeInviteCode(raw);
  if (!normalized) {
    return { valid: false, value: '', isDemoCode: false, error: 'Enter an 8-character invite code.' };
  }
  if (isDemoInviteCode(raw)) {
    return {
      valid: false,
      value: normalized,
      isDemoCode: true,
      error: 'That code belongs to Demo Mode. Switch to Demo Mode to try it, or ask a friend for a live invite code.',
    };
  }
  if (!INVITE_CODE_PATTERN.test(normalized)) {
    return {
      valid: false,
      value: normalized,
      isDemoCode: false,
      error: 'Invite codes are 8 characters (letters and numbers, without 0, O, 1, or I).',
    };
  }
  return { valid: true, value: normalized, isDemoCode: false, error: null };
}

function getCryptoBytes(length) {
  const out = new Uint8Array(length);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(out);
    return out;
  }
  throw new Error('Secure random generator is unavailable in this environment.');
}

/**
 * Generates an unpredictable 8-character invite code using rejection sampling
 * to prevent modulo bias over the 32-character unambiguous alphabet.
 * Entropy: 32^8 = 1,099,511,627,776 (~40 bits) + collision retry.
 */
export function generateInviteCodeSecure(randomBytesFn = getCryptoBytes) {
  const alphabetLen = INVITE_ALPHABET.length; // 32
  const maxByte = Math.floor(256 / alphabetLen) * alphabetLen; // 256 (exact multiple)
  let code = '';
  while (code.length < INVITE_CODE_LENGTH) {
    const bytes = randomBytesFn(INVITE_CODE_LENGTH * 2);
    for (let i = 0; i < bytes.length && code.length < INVITE_CODE_LENGTH; i += 1) {
      if (bytes[i] < maxByte) {
        code += INVITE_ALPHABET[bytes[i] % alphabetLen];
      }
    }
  }
  return code;
}

export function generateSquadId(randomBytesFn = getCryptoBytes) {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const limit = Math.floor(256 / chars.length) * chars.length;
  let id = 'sq_';
  while (id.length < 23) {
    const bytes = randomBytesFn(32);
    for (let i = 0; i < bytes.length && id.length < 23; i += 1) {
      if (bytes[i] < limit) {
        id += chars[bytes[i] % chars.length];
      }
    }
  }
  return id;
}

export function buildInviteUrl(inviteCode, origin) {
  const cleanCode = normalizeInviteCode(inviteCode);
  const safeOrigin =
    origin ||
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '');
  if (!safeOrigin || !cleanCode) return '';
  return `${safeOrigin.replace(/\/+$/, '')}/join/${cleanCode}`;
}

export function formatInviteCodeDisplay(code) {
  const clean = normalizeInviteCode(code);
  if (clean.length !== INVITE_CODE_LENGTH) return clean;
  return `${clean.slice(0, 4)}-${clean.slice(4)}`;
}

export function sanitizeMemberDisplay(uid, profile = {}) {
  const nick = validateNickname(profile?.nickname || '');
  const safeNickname = nick.valid && NICKNAME_PATTERN.test(nick.value) ? nick.value : 'Mover';
  const safeAvatarId = ALLOWED_AVATAR_IDS.includes(profile?.avatarId)
    ? profile.avatarId
    : ALLOWED_AVATAR_IDS[0];
  return {
    uid,
    nickname: safeNickname,
    avatarId: safeAvatarId,
  };
}

export function isValidLiveSquadDoc(doc, expectedSquadId) {
  if (!doc || typeof doc !== 'object') return false;
  const keys = Object.keys(doc);
  if (!SQUAD_ALL_FIELDS.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => SQUAD_ALL_FIELDS.includes(k))) return false;
  if (typeof doc.id !== 'string' || !SQUAD_ID_PATTERN.test(doc.id)) return false;
  if (expectedSquadId && doc.id !== expectedSquadId) return false;
  if (!validateSquadName(doc.name).valid || doc.name !== normalizeSquadName(doc.name)) return false;
  if (!ALLOWED_EMBLEM_IDS.includes(doc.emblemId)) return false;
  if (typeof doc.ownerUid !== 'string' || !UID_PATTERN.test(doc.ownerUid)) return false;
  if (doc.maxMembers !== MAX_SQUAD_MEMBERS) return false;
  if (!Number.isInteger(doc.memberCount) || doc.memberCount < 0 || doc.memberCount > MAX_SQUAD_MEMBERS) return false;
  if (!validateWeeklyTarget(doc.weeklyTarget).valid) return false;
  if (doc.status !== 'active' && doc.status !== 'closed') return false;
  if (doc.status === 'active' && doc.memberCount < 1) return false;
  if (doc.status === 'closed' && doc.memberCount !== 0) return false;
  if (doc.lastActionUid !== null && (typeof doc.lastActionUid !== 'string' || !UID_PATTERN.test(doc.lastActionUid))) {
    return false;
  }
  return true;
}

export function isValidMemberDoc(doc, expectedSquadId, expectedUid) {
  if (!doc || typeof doc !== 'object') return false;
  const keys = Object.keys(doc);
  if (!MEMBER_ALL_FIELDS.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => MEMBER_ALL_FIELDS.includes(k))) return false;
  if (typeof doc.uid !== 'string' || !UID_PATTERN.test(doc.uid)) return false;
  if (expectedUid && doc.uid !== expectedUid) return false;
  if (typeof doc.squadId !== 'string' || !SQUAD_ID_PATTERN.test(doc.squadId)) return false;
  if (expectedSquadId && doc.squadId !== expectedSquadId) return false;
  if (!validateNickname(doc.nickname).valid) return false;
  if (!ALLOWED_AVATAR_IDS.includes(doc.avatarId)) return false;
  if (doc.role !== 'owner' && doc.role !== 'member') return false;
  if (doc.joinedInviteCode !== null && !isValidInviteCode(doc.joinedInviteCode)) return false;
  return true;
}

export function isValidMembershipDoc(doc, expectedUid) {
  if (!doc || typeof doc !== 'object') return false;
  const keys = Object.keys(doc);
  if (!MEMBERSHIP_ALL_FIELDS.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => MEMBERSHIP_ALL_FIELDS.includes(k))) return false;
  if (typeof doc.uid !== 'string' || !UID_PATTERN.test(doc.uid)) return false;
  if (expectedUid && doc.uid !== expectedUid) return false;
  if (typeof doc.squadId !== 'string' || !SQUAD_ID_PATTERN.test(doc.squadId)) return false;
  if (doc.role !== 'owner' && doc.role !== 'member') return false;
  return true;
}

export function isValidInviteDoc(doc, expectedCode) {
  if (!doc || typeof doc !== 'object') return false;
  const keys = Object.keys(doc);
  if (!INVITE_ALL_FIELDS.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => INVITE_ALL_FIELDS.includes(k))) return false;
  if (!isValidInviteCode(doc.code)) return false;
  if (expectedCode && doc.code !== expectedCode) return false;
  if (typeof doc.squadId !== 'string' || !SQUAD_ID_PATTERN.test(doc.squadId)) return false;
  if (typeof doc.ownerUid !== 'string' || !UID_PATTERN.test(doc.ownerUid)) return false;
  if (doc.status !== 'active' && doc.status !== 'revoked') return false;
  return true;
}

export function getSquadRoleLabel(role) {
  return role === 'owner' ? 'Squad Lead' : 'Member';
}

export function canOwnerLeaveDirectly(memberCount) {
  return Number(memberCount) <= 1;
}

export function getNextWeeklyTargetHint(memberCount, weeklyTarget) {
  const safeCount = Math.max(1, Number(memberCount) || 1);
  const perMember = Math.round((Number(weeklyTarget) || 0) / safeCount * 10) / 10;
  return `About ${perMember} mission${perMember === 1 ? '' : 's'} per member each week. Your target stays steady when members join or leave until the Squad Lead adjusts it.`;
}
