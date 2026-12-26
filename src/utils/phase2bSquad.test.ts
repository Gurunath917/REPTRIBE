import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALLOWED_EMBLEM_IDS,
  buildInviteUrl,
  canOwnerLeaveDirectly,
  formatInviteCodeDisplay,
  generateInviteCodeSecure,
  generateSquadId,
  getWeeklyTargetBounds,
  INVITE_ALPHABET,
  INVITE_CODE_LENGTH,
  isDemoInviteCode,
  isValidInviteCode,
  isValidInviteDoc,
  isValidLiveSquadDoc,
  isValidMemberDoc,
  isValidMembershipDoc,
  MAX_SQUAD_MEMBERS,
  normalizeInviteCode,
  normalizeSquadName,
  sanitizeMemberDisplay,
  validateCreateSquadInput,
  validateInviteCodeInput,
  validateSquadName,
  validateWeeklyTarget,
} from './liveSquadValidation.js';

describe('Phase 2B Live Squad validation & invariants', () => {
  it('generates unambiguous 8-character invite codes with secure randomness and zero ambiguous chars', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 60; i += 1) {
      const code = generateInviteCodeSecure();
      assert.equal(code.length, INVITE_CODE_LENGTH);
      assert.equal(isValidInviteCode(code), true);
      assert.equal(/[0O1I]/.test(code), false, `Found ambiguous character in ${code}`);
      for (const ch of code) {
        assert.equal(INVITE_ALPHABET.includes(ch), true);
      }
      seen.add(code);
    }
    assert.ok(seen.size >= 59, 'Invite codes must be collision-resistant');
  });

  it('normalizes pasted invite codes and rejects Demo Mode codes in Live Mode', () => {
    assert.equal(normalizeInviteCode('  ab cd-ef 23 '), 'ABCDEF23');
    assert.equal(formatInviteCodeDisplay('k7mp4x2n'), 'K7MP-4X2N');
    assert.equal(isDemoInviteCode('HW-2026'), true);
    assert.equal(isDemoInviteCode('hw 2026'), true);
    assert.equal(isDemoInviteCode('MORNING7'), true);

    const demoRes = validateInviteCodeInput('HW-2026');
    assert.equal(demoRes.valid, false);
    assert.equal(demoRes.isDemoCode, true);

    const ambiguousRes = validateInviteCodeInput('AB01OIX2');
    assert.equal(ambiguousRes.valid, false);
    assert.equal(ambiguousRes.isDemoCode, false);

    const shortRes = validateInviteCodeInput('ABC23');
    assert.equal(shortRes.valid, false);

    const validRes = validateInviteCodeInput('k7mp-4x2n');
    assert.equal(validRes.valid, true);
    assert.equal(validRes.value, 'K7MP4X2N');
  });

  it('validates and trims squad names strictly (2-30 chars)', () => {
    assert.equal(normalizeSquadName('   Morning   Movers  '), 'Morning Movers');
    assert.equal(validateSquadName('A').valid, false);
    assert.equal(validateSquadName('   ').valid, false);
    assert.equal(validateSquadName('X'.repeat(31)).valid, false);
    assert.equal(validateSquadName('-BadStart').valid, false);

    const ok = validateSquadName("  Hostel & Co's Crew  ");
    assert.equal(ok.valid, true);
    assert.equal(ok.value, "Hostel & Co's Crew");
  });

  it('validates emblem enums, weekly targets, and create-squad payloads', () => {
    for (const id of ALLOWED_EMBLEM_IDS) {
      assert.equal(validateCreateSquadInput({ name: 'Dawn Crew', emblemId: id, weeklyTarget: 6 }).valid, true);
    }
    assert.equal(validateCreateSquadInput({ name: 'Dawn Crew', emblemId: 'dragon', weeklyTarget: 6 }).valid, false);
    assert.equal(validateWeeklyTarget(1).valid, false);
    assert.equal(validateWeeklyTarget(31).valid, false);
    assert.equal(validateWeeklyTarget(3.5).valid, false);
    assert.equal(validateWeeklyTarget(12).valid, true);

    const bounds = getWeeklyTargetBounds(4);
    assert.equal(bounds.min, 8);
    assert.equal(bounds.max, 30);
    assert.equal(bounds.suggested, 12);
  });

  it('builds shareable join URLs using provided origin and generates valid squad IDs', () => {
    assert.equal(buildInviteUrl('k7mp-4x2n', 'https://reptribe.example/'), 'https://reptribe.example/join/K7MP4X2N');
    const id = generateSquadId();
    assert.match(id, /^sq_[a-zA-Z0-9]{20}$/);
  });

  it('enforces exact schema validation for squads, members, memberships, and invites', () => {
    const now = new Date();
    const validSquad = {
      id: 'sq_AbCdEfGhIjKlMnOpQrSt',
      name: 'Morning Crew',
      emblemId: 'flame',
      ownerUid: 'uidOwner123',
      memberCount: 1,
      maxMembers: MAX_SQUAD_MEMBERS,
      weeklyTarget: 6,
      status: 'active',
      lastActionUid: null,
      createdAt: now,
      updatedAt: now,
    };
    assert.equal(isValidLiveSquadDoc(validSquad, validSquad.id), true);
    assert.equal(isValidLiveSquadDoc({ ...validSquad, activeInviteCode: 'K7MP4X2N' }), false);
    assert.equal(isValidLiveSquadDoc({ ...validSquad, maxMembers: 10 }), false);
    assert.equal(isValidLiveSquadDoc({ ...validSquad, memberCount: 7 }), false);
    assert.equal(isValidLiveSquadDoc({ ...validSquad, status: 'closed', memberCount: 1 }), false);
    assert.equal(isValidLiveSquadDoc({ ...validSquad, status: 'closed', memberCount: 0 }), true);

    const validMember = {
      uid: 'uidOwner123',
      squadId: validSquad.id,
      nickname: 'QuietMover24',
      avatarId: 'lime-pulse',
      role: 'owner',
      joinedInviteCode: null,
      joinedAt: now,
    };
    assert.equal(isValidMemberDoc(validMember, validSquad.id, validMember.uid), true);
    assert.equal(isValidMemberDoc({ ...validMember, role: 'admin' }), false);
    assert.equal(isValidMemberDoc({ ...validMember, email: 'x@y.com' }), false);
    assert.equal(isValidMemberDoc({ ...validMember, joinedInviteCode: 'HW-2026' }), false);

    const validMembership = {
      uid: 'uidOwner123',
      squadId: validSquad.id,
      role: 'owner',
      joinedAt: now,
      updatedAt: now,
    };
    assert.equal(isValidMembershipDoc(validMembership, validMembership.uid), true);
    assert.equal(isValidMembershipDoc({ ...validMembership, extra: true }), false);

    const validInvite = {
      code: 'K7MP4X2N',
      squadId: validSquad.id,
      ownerUid: 'uidOwner123',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    assert.equal(isValidInviteDoc(validInvite, 'K7MP4X2N'), true);
    assert.equal(isValidInviteDoc({ ...validInvite, status: 'expired' }), false);
    assert.equal(isValidInviteDoc({ ...validInvite, code: 'HW-2026' }), false);
  });

  it('guards owner leave behavior and sanitizes member display fields', () => {
    assert.equal(canOwnerLeaveDirectly(1), true);
    assert.equal(canOwnerLeaveDirectly(2), false);

    const clean = sanitizeMemberDisplay('u123', { nickname: 'A', avatarId: 'unknown' });
    assert.equal(clean.uid, 'u123');
    assert.equal(clean.nickname, 'Mover');
    assert.equal(clean.avatarId, 'lime-pulse');
  });
});
