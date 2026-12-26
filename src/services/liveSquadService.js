/**
 * Firestore-backed Live Squad service for REPTRIBE Phase 2B.
 *
 * All multi-document mutations execute inside client runTransaction() blocks
 * paired with atomic getAfter()/existsAfter() Firestore security rules.
 * Demo Squad data is never read, uploaded, or mixed into these calls.
 */

import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  getFirebaseDb,
  handleFirestoreError,
  OperationType,
} from '../firebase/firebaseConfig';
import {
  generateInviteCodeSecure,
  generateSquadId,
  MAX_SQUAD_MEMBERS,
  sanitizeMemberDisplay,
  validateCreateSquadInput,
  validateInviteCodeInput,
} from '../utils/liveSquadValidation';
import { getKolkataDateKey, getWeekStartKey } from '../utils/dateUtils';
import { resolveTargetUpdatePolicy } from '../utils/liveFitnessLogic';

const MAX_INVITE_RETRIES = 4;

class LiveSquadUserError extends Error {
  constructor(message, code = 'validation') {
    super(message);
    this.name = 'LiveSquadUserError';
    this.userMessage = message;
    this.code = code;
    this.isUserFacing = true;
  }
}

function normalizeSquadError(error, fallback) {
  if (error?.isUserFacing) return error.userMessage;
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
    // Plain error message
  }
  if (code === 'permission-denied' || /missing or insufficient permissions/i.test(message)) {
    return 'You do not have permission for this squad action, or the squad state just changed. Please refresh and try again.';
  }
  if (code === 'unavailable' || /client is offline|network|failed to fetch/i.test(message)) {
    return 'Unable to reach Cloud Firestore. Check your connection and try again.';
  }
  if (code === 'aborted' || /contention|too many/i.test(message)) {
    return 'Another friend updated this squad at the same moment. Please try again.';
  }
  return fallback;
}

export { normalizeSquadError };

function sortMembers(members) {
  return [...members].sort((a, b) => {
    if (a.role !== b.role) return a.role === 'owner' ? -1 : 1;
    const ta = a.joinedAt?.toMillis ? a.joinedAt.toMillis() : 0;
    const tb = b.joinedAt?.toMillis ? b.joinedAt.toMillis() : 0;
    if (ta !== tb) return ta - tb;
    return String(a.nickname || '').localeCompare(String(b.nickname || ''));
  });
}

export async function createLiveSquad({ uid, profile, name, emblemId, weeklyTarget }) {
  if (!uid) throw new LiveSquadUserError('Guest session is not ready yet.', 'auth');

  const checked = validateCreateSquadInput({ name, emblemId, weeklyTarget });
  if (!checked.valid) {
    throw new LiveSquadUserError(Object.values(checked.errors)[0] || 'Please check your squad details.');
  }

  const db = getFirebaseDb();
  const memberDisplay = sanitizeMemberDisplay(uid, profile);

  for (let attempt = 0; attempt < MAX_INVITE_RETRIES; attempt += 1) {
    const squadId = generateSquadId();
    const inviteCode = generateInviteCodeSecure();

    const squadRef = doc(db, 'squads', squadId);
    const memberRef = doc(db, 'squads', squadId, 'members', uid);
    const privateInviteRef = doc(db, 'squads', squadId, 'private', 'invite');
    const membershipRef = doc(db, 'memberships', uid);
    const inviteRef = doc(db, 'squadInvites', inviteCode);

    try {
      await runTransaction(db, async (tx) => {
        const existingMembership = await tx.get(membershipRef);
        if (existingMembership.exists()) {
          throw new LiveSquadUserError(
            'You are already in an active squad. Leave or close your current squad before creating another.',
            'already-in-squad'
          );
        }

        const existingInvite = await tx.get(inviteRef);
        if (existingInvite.exists()) {
          const err = new Error('INVITE_COLLISION');
          err.code = 'invite-collision';
          throw err;
        }

        const now = serverTimestamp();

        tx.set(squadRef, {
          id: squadId,
          name: checked.data.name,
          emblemId: checked.data.emblemId,
          ownerUid: uid,
          memberCount: 1,
          maxMembers: MAX_SQUAD_MEMBERS,
          weeklyTarget: checked.data.weeklyTarget,
          status: 'active',
          lastActionUid: null,
          createdAt: now,
          updatedAt: now,
        });

        tx.set(memberRef, {
          uid: memberDisplay.uid,
          squadId,
          nickname: memberDisplay.nickname,
          avatarId: memberDisplay.avatarId,
          role: 'owner',
          joinedInviteCode: null,
          joinedAt: now,
        });

        tx.set(privateInviteRef, {
          activeInviteCode: inviteCode,
          status: 'active',
          updatedAt: now,
        });

        tx.set(membershipRef, {
          uid,
          squadId,
          role: 'owner',
          joinedAt: now,
          updatedAt: now,
        });

        tx.set(inviteRef, {
          code: inviteCode,
          squadId,
          ownerUid: uid,
          status: 'active',
          createdAt: now,
          updatedAt: now,
        });
      });

      return { squadId, inviteCode };
    } catch (error) {
      if (error?.code === 'invite-collision' && attempt < MAX_INVITE_RETRIES - 1) {
        continue;
      }
      if (error?.isUserFacing) throw error;
      handleFirestoreError(error, OperationType.WRITE, `squads/${squadId}`);
    }
  }

  throw new LiveSquadUserError('Could not generate a unique invite code. Please try again.');
}

export async function lookupInviteDetails(rawCode) {
  const checked = validateInviteCodeInput(rawCode);
  if (!checked.valid) {
    return {
      status: checked.isDemoCode ? 'demo-code' : 'invalid-format',
      code: checked.value,
      error: checked.error,
      squad: null,
      invite: null,
    };
  }

  const db = getFirebaseDb();
  const inviteRef = doc(db, 'squadInvites', checked.value);

  try {
    const inviteSnap = await getDoc(inviteRef);
    if (!inviteSnap.exists()) {
      return {
        status: 'not-found',
        code: checked.value,
        error: 'We could not find an active squad for that invite code.',
        squad: null,
        invite: null,
      };
    }

    const invite = inviteSnap.data();
    if (invite.status !== 'active') {
      return {
        status: 'revoked',
        code: checked.value,
        error: 'This invite code has been revoked or refreshed. Ask the Squad Lead for a new link.',
        squad: null,
        invite,
      };
    }

    const squadRef = doc(db, 'squads', invite.squadId);
    let squadSnap;
    try {
      squadSnap = await getDoc(squadRef);
    } catch (squadErr) {
      const errCode = squadErr?.code || '';
      if (errCode === 'permission-denied') {
        return {
          status: 'closed',
          code: checked.value,
          error: 'This squad is no longer open for new members.',
          squad: null,
          invite,
        };
      }
      throw squadErr;
    }

    if (!squadSnap.exists() || squadSnap.data().status !== 'active') {
      return {
        status: 'closed',
        code: checked.value,
        error: 'This squad has been closed and is no longer accepting members.',
        squad: null,
        invite,
      };
    }

    const squad = squadSnap.data();
    if (squad.memberCount >= squad.maxMembers) {
      return {
        status: 'full',
        code: checked.value,
        error: `This squad is already full (${squad.maxMembers}/${squad.maxMembers} members).`,
        squad,
        invite,
      };
    }

    return {
      status: 'active',
      code: checked.value,
      error: null,
      squad,
      invite,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `squadInvites/${checked.value}`);
  }
}

export async function joinLiveSquad({ uid, profile, inviteCode }) {
  if (!uid) throw new LiveSquadUserError('Guest session is not ready yet.', 'auth');

  const checked = validateInviteCodeInput(inviteCode);
  if (!checked.valid) {
    throw new LiveSquadUserError(checked.error, checked.isDemoCode ? 'demo-code' : 'invalid-code');
  }

  const db = getFirebaseDb();
  const memberDisplay = sanitizeMemberDisplay(uid, profile);
  const inviteRef = doc(db, 'squadInvites', checked.value);
  const membershipRef = doc(db, 'memberships', uid);

  try {
    let joinedSquadId = null;

    await runTransaction(db, async (tx) => {
      // Read existing membership first so we never silently replace another squad.
      const membershipSnap = await tx.get(membershipRef);
      const inviteSnap = await tx.get(inviteRef);

      if (!inviteSnap.exists()) {
        throw new LiveSquadUserError('We could not find an active squad for that invite code.', 'not-found');
      }

      const invite = inviteSnap.data();
      if (invite.status !== 'active') {
        throw new LiveSquadUserError('This invite code has been revoked or refreshed.', 'revoked');
      }

      const squadId = invite.squadId;
      if (membershipSnap.exists()) {
        const current = membershipSnap.data();
        if (current.squadId === squadId) {
          throw new LiveSquadUserError('You are already a member of this squad.', 'duplicate-member');
        }
        throw new LiveSquadUserError(
          'You are already in another active squad. Leave it first before joining a new squad.',
          'already-in-squad'
        );
      }

      const squadRef = doc(db, 'squads', squadId);
      const squadSnap = await tx.get(squadRef);
      if (!squadSnap.exists() || squadSnap.data().status !== 'active') {
        throw new LiveSquadUserError('This squad is no longer open for new members.', 'closed');
      }

      const squad = squadSnap.data();
      if (squad.memberCount >= squad.maxMembers) {
        throw new LiveSquadUserError(
          `This squad is full (${squad.maxMembers}/${squad.maxMembers} members).`,
          'full'
        );
      }

      const memberRef = doc(db, 'squads', squadId, 'members', uid);
      const joinEventRef = doc(db, 'squads', squadId, 'activity', `join_${uid}_${Date.now()}`);
      const now = serverTimestamp();

      tx.update(squadRef, {
        memberCount: squad.memberCount + 1,
        updatedAt: now,
      });

      tx.set(memberRef, {
        uid: memberDisplay.uid,
        squadId,
        nickname: memberDisplay.nickname,
        avatarId: memberDisplay.avatarId,
        role: 'member',
        joinedInviteCode: checked.value,
        joinedAt: now,
      });

      tx.set(membershipRef, {
        uid,
        squadId,
        role: 'member',
        joinedAt: now,
        updatedAt: now,
      });

      tx.set(joinEventRef, {
        id: joinEventRef.id,
        squadId,
        type: 'join',
        actorUid: uid,
        actorNickname: memberDisplay.nickname,
        targetNickname: null,
        summary: `${memberDisplay.nickname} joined the squad.`.slice(0, 140),
        createdAt: now,
      });

      joinedSquadId = squadId;
    });

    return { squadId: joinedSquadId };
  } catch (error) {
    if (error?.isUserFacing) throw error;
    handleFirestoreError(error, OperationType.WRITE, `squadInvites/${checked.value}`);
  }
}

export async function updateLiveSquadSettings({ squadId, name, emblemId, weeklyTarget }) {
  const checked = validateCreateSquadInput({ name, emblemId, weeklyTarget });
  if (!checked.valid) {
    throw new LiveSquadUserError(Object.values(checked.errors)[0] || 'Invalid squad settings.');
  }

  const db = getFirebaseDb();
  const squadRef = doc(db, 'squads', squadId);
  const weekStartKey = getWeekStartKey(getKolkataDateKey());
  const weekRef = doc(db, 'squads', squadId, 'weeks', weekStartKey);

  try {
    let policyResult = {
      mode: 'immediate',
      currentTarget: checked.data.weeklyTarget,
      pendingNextWeekTarget: null,
      weekStartKey,
      message: 'Squad settings updated.',
    };
    await runTransaction(db, async (tx) => {
      const squadSnap = await tx.get(squadRef);
      if (!squadSnap.exists()) {
        throw new LiveSquadUserError('Squad not found.');
      }
      const squad = squadSnap.data();
      const targetChanged = squad.weeklyTarget !== checked.data.weeklyTarget;
      const weekSnap = await tx.get(weekRef);
      const existingWeek = weekSnap.exists() ? weekSnap.data() : null;
      const hasContributions = Boolean(existingWeek && Number(existingWeek.completedContributions) > 0);
      const needsWeekUpdate =
        Boolean(existingWeek) &&
        (targetChanged ||
          (hasContributions && existingWeek.pendingNextWeekTarget !== null && checked.data.weeklyTarget === existingWeek.target));
      const now = serverTimestamp();

      // squad.weeklyTarget is the owner-controlled default/upcoming weekly target enforced by
      // firestore.rules on new week creation (incoming().target == squad.weeklyTarget).
      // When the current week already has contributions, weeks/{weekStartKey}.target stays locked
      // so mid-week changes never game active trophies, and roll over cleanly on Monday (or after
      // any skipped week) with pendingNextWeekTarget initialized back to null.
      tx.update(squadRef, {
        name: checked.data.name,
        emblemId: checked.data.emblemId,
        weeklyTarget: checked.data.weeklyTarget,
        updatedAt: now,
      });

      if (needsWeekUpdate && existingWeek) {
        const policy = resolveTargetUpdatePolicy({
          currentCompleted: existingWeek.completedContributions,
          requestedTarget: checked.data.weeklyTarget,
          memberCount: squad.memberCount,
        });
        if (policy.mode === 'immediate') {
          tx.update(weekRef, {
            target: checked.data.weeklyTarget,
            pendingNextWeekTarget: null,
            updatedAt: now,
          });
          policyResult = {
            ...policy,
            currentTarget: checked.data.weeklyTarget,
            pendingNextWeekTarget: null,
            weekStartKey,
          };
        } else if (policy.mode === 'next-week') {
          const clearedBackToCurrent = checked.data.weeklyTarget === Number(existingWeek.target);
          tx.update(weekRef, {
            pendingNextWeekTarget: clearedBackToCurrent ? null : checked.data.weeklyTarget,
            updatedAt: now,
          });
          policyResult = {
            ...policy,
            currentTarget: Number(existingWeek.target),
            pendingNextWeekTarget: clearedBackToCurrent ? null : checked.data.weeklyTarget,
            weekStartKey,
            message: clearedBackToCurrent
              ? `Next week’s change was cleared — staying at ${existingWeek.target} missions.`
              : `This week stays locked at ${existingWeek.target}. Starting Monday, your goal updates to ${checked.data.weeklyTarget}.`,
          };
        }
      } else if (!existingWeek && targetChanged) {
        policyResult = {
          mode: 'immediate',
          currentTarget: checked.data.weeklyTarget,
          pendingNextWeekTarget: null,
          weekStartKey,
          message: 'Weekly goal updated for this week.',
        };
      } else if (existingWeek && !hasContributions && targetChanged) {
        policyResult = {
          mode: 'immediate',
          currentTarget: checked.data.weeklyTarget,
          pendingNextWeekTarget: null,
          weekStartKey,
          message: 'Weekly goal updated for this week.',
        };
      } else if (existingWeek) {
        policyResult = {
          mode: 'unchanged',
          currentTarget: Number(existingWeek.target),
          pendingNextWeekTarget: existingWeek.pendingNextWeekTarget ?? null,
          weekStartKey,
          message: 'Squad settings updated.',
        };
      }
    });
    return policyResult;
  } catch (error) {
    if (error?.isUserFacing) throw error;
    handleFirestoreError(error, OperationType.UPDATE, `squads/${squadId}`);
  }
}

export async function syncMemberProfileDisplay({ squadId, uid, profile }) {
  if (!squadId || !uid || !profile) return;
  const db = getFirebaseDb();
  const memberDisplay = sanitizeMemberDisplay(uid, profile);
  const memberRef = doc(db, 'squads', squadId, 'members', uid);
  try {
    await updateDoc(memberRef, {
      nickname: memberDisplay.nickname,
      avatarId: memberDisplay.avatarId,
    });
  } catch {
    // Non-fatal best-effort display sync when user edits profile
  }
}

export async function regenerateSquadInvite({ squadId, ownerUid, currentInviteCode }) {
  const db = getFirebaseDb();

  for (let attempt = 0; attempt < MAX_INVITE_RETRIES; attempt += 1) {
    const newCode = generateInviteCodeSecure();
    if (newCode === currentInviteCode) continue;

    const privateInviteRef = doc(db, 'squads', squadId, 'private', 'invite');
    const newInviteRef = doc(db, 'squadInvites', newCode);
    const oldInviteRef = currentInviteCode ? doc(db, 'squadInvites', currentInviteCode) : null;

    try {
      await runTransaction(db, async (tx) => {
        const privateSnap = await tx.get(privateInviteRef);
        const newSnap = await tx.get(newInviteRef);
        if (newSnap.exists()) {
          const err = new Error('INVITE_COLLISION');
          err.code = 'invite-collision';
          throw err;
        }

        const existingCode = privateSnap.exists() ? privateSnap.data().activeInviteCode : null;
        const resolvedOldRef = existingCode ? doc(db, 'squadInvites', existingCode) : oldInviteRef;
        const oldSnap = resolvedOldRef ? await tx.get(resolvedOldRef) : null;

        const now = serverTimestamp();

        if (oldSnap && oldSnap.exists() && oldSnap.data().status === 'active') {
          tx.update(resolvedOldRef, {
            status: 'revoked',
            updatedAt: now,
          });
        }

        tx.set(newInviteRef, {
          code: newCode,
          squadId,
          ownerUid,
          status: 'active',
          createdAt: now,
          updatedAt: now,
        });

        tx.update(privateInviteRef, {
          activeInviteCode: newCode,
          status: 'active',
          updatedAt: now,
        });
      });

      return { inviteCode: newCode };
    } catch (error) {
      if (error?.code === 'invite-collision' && attempt < MAX_INVITE_RETRIES - 1) {
        continue;
      }
      if (error?.isUserFacing) throw error;
      handleFirestoreError(error, OperationType.WRITE, `squads/${squadId}/private/invite`);
    }
  }

  throw new LiveSquadUserError('Could not refresh invite code. Please try again.');
}

export async function revokeSquadInvite({ squadId }) {
  const db = getFirebaseDb();
  const privateInviteRef = doc(db, 'squads', squadId, 'private', 'invite');

  try {
    await runTransaction(db, async (tx) => {
      const privateSnap = await tx.get(privateInviteRef);
      if (!privateSnap.exists()) {
        throw new LiveSquadUserError('Invite settings could not be found.');
      }
      const existingCode = privateSnap.data().activeInviteCode;
      if (!existingCode) return;

      const oldInviteRef = doc(db, 'squadInvites', existingCode);
      const oldSnap = await tx.get(oldInviteRef);
      const now = serverTimestamp();

      if (oldSnap.exists() && oldSnap.data().status === 'active') {
        tx.update(oldInviteRef, {
          status: 'revoked',
          updatedAt: now,
        });
      }

      tx.update(privateInviteRef, {
        activeInviteCode: null,
        status: 'revoked',
        updatedAt: now,
      });
    });
  } catch (error) {
    if (error?.isUserFacing) throw error;
    handleFirestoreError(error, OperationType.UPDATE, `squads/${squadId}/private/invite`);
  }
}

export async function leaveLiveSquad({ squadId, uid }) {
  const db = getFirebaseDb();
  const squadRef = doc(db, 'squads', squadId);
  const memberRef = doc(db, 'squads', squadId, 'members', uid);
  const membershipRef = doc(db, 'memberships', uid);

  try {
    await runTransaction(db, async (tx) => {
      const squadSnap = await tx.get(squadRef);
      if (!squadSnap.exists()) {
        throw new LiveSquadUserError('Squad no longer exists.');
      }
      const squad = squadSnap.data();
      if (squad.ownerUid === uid) {
        if (squad.memberCount > 1) {
          throw new LiveSquadUserError(
            'Transfer ownership to another member before leaving this squad.',
            'owner-must-transfer'
          );
        }
        throw new LiveSquadUserError(
          'You are the last member. Use Close Squad to wrap up this squad safely.',
          'owner-must-close'
        );
      }

      const now = serverTimestamp();
      tx.update(squadRef, {
        memberCount: squad.memberCount - 1,
        updatedAt: now,
      });
      tx.delete(memberRef);
      tx.delete(membershipRef);
    });
  } catch (error) {
    if (error?.isUserFacing) throw error;
    handleFirestoreError(error, OperationType.DELETE, `squads/${squadId}/members/${uid}`);
  }
}

export async function removeSquadMember({ squadId, ownerUid, targetUid }) {
  if (!targetUid || targetUid === ownerUid) {
    throw new LiveSquadUserError('You cannot remove yourself as Squad Lead.');
  }

  const db = getFirebaseDb();
  const squadRef = doc(db, 'squads', squadId);
  const targetMemberRef = doc(db, 'squads', squadId, 'members', targetUid);
  const targetMembershipRef = doc(db, 'memberships', targetUid);

  try {
    await runTransaction(db, async (tx) => {
      const squadSnap = await tx.get(squadRef);
      if (!squadSnap.exists()) {
        throw new LiveSquadUserError('Squad not found.');
      }
      const squad = squadSnap.data();
      if (squad.ownerUid !== ownerUid) {
        throw new LiveSquadUserError('Only the Squad Lead can remove members.');
      }
      const targetSnap = await tx.get(targetMemberRef);
      if (!targetSnap.exists()) {
        throw new LiveSquadUserError('That member is no longer in the squad.');
      }

      const now = serverTimestamp();
      tx.update(squadRef, {
        memberCount: squad.memberCount - 1,
        lastActionUid: targetUid,
        updatedAt: now,
      });
      tx.delete(targetMemberRef);
      // Do not read target's private membership doc; rules enforce deletion directly.
      tx.delete(targetMembershipRef);
    });
  } catch (error) {
    if (error?.isUserFacing) throw error;
    handleFirestoreError(error, OperationType.DELETE, `squads/${squadId}/members/${targetUid}`);
  }
}

export async function transferSquadOwnership({ squadId, currentOwnerUid, newOwnerUid }) {
  if (!newOwnerUid || newOwnerUid === currentOwnerUid) {
    throw new LiveSquadUserError('Select another squad member to transfer ownership.');
  }

  const db = getFirebaseDb();
  const squadRef = doc(db, 'squads', squadId);
  const oldMemberRef = doc(db, 'squads', squadId, 'members', currentOwnerUid);
  const newMemberRef = doc(db, 'squads', squadId, 'members', newOwnerUid);
  const oldMembershipRef = doc(db, 'memberships', currentOwnerUid);
  const newMembershipRef = doc(db, 'memberships', newOwnerUid);
  const privateInviteRef = doc(db, 'squads', squadId, 'private', 'invite');

  try {
    await runTransaction(db, async (tx) => {
      const squadSnap = await tx.get(squadRef);
      if (!squadSnap.exists()) {
        throw new LiveSquadUserError('Squad not found.');
      }
      const squad = squadSnap.data();
      if (squad.ownerUid !== currentOwnerUid) {
        throw new LiveSquadUserError('Only the current Squad Lead can transfer ownership.');
      }

      const newMemberSnap = await tx.get(newMemberRef);
      if (!newMemberSnap.exists()) {
        throw new LiveSquadUserError('The selected member is no longer in this squad.');
      }

      const privateSnap = await tx.get(privateInviteRef);
      const activeCode = privateSnap.exists() ? privateSnap.data().activeInviteCode : null;
      const activeInviteRef = activeCode ? doc(db, 'squadInvites', activeCode) : null;
      const activeInviteSnap = activeInviteRef ? await tx.get(activeInviteRef) : null;

      const now = serverTimestamp();

      tx.update(squadRef, {
        ownerUid: newOwnerUid,
        updatedAt: now,
      });

      tx.update(oldMemberRef, { role: 'member' });
      tx.update(newMemberRef, { role: 'owner' });

      tx.update(oldMembershipRef, { role: 'member', updatedAt: now });
      tx.update(newMembershipRef, { role: 'owner', updatedAt: now });

      if (activeInviteSnap && activeInviteSnap.exists()) {
        tx.update(activeInviteRef, {
          ownerUid: newOwnerUid,
          updatedAt: now,
        });
      }
    });
  } catch (error) {
    if (error?.isUserFacing) throw error;
    handleFirestoreError(error, OperationType.UPDATE, `squads/${squadId}`);
  }
}

export async function closeLiveSquad({ squadId, ownerUid }) {
  const db = getFirebaseDb();
  const squadRef = doc(db, 'squads', squadId);
  const privateInviteRef = doc(db, 'squads', squadId, 'private', 'invite');
  const ownerMemberRef = doc(db, 'squads', squadId, 'members', ownerUid);
  const ownerMembershipRef = doc(db, 'memberships', ownerUid);

  try {
    await runTransaction(db, async (tx) => {
      const squadSnap = await tx.get(squadRef);
      if (!squadSnap.exists()) {
        throw new LiveSquadUserError('Squad not found.');
      }
      const squad = squadSnap.data();
      if (squad.ownerUid !== ownerUid) {
        throw new LiveSquadUserError('Only the Squad Lead can close this squad.');
      }
      if (squad.memberCount !== 1) {
        throw new LiveSquadUserError('Transfer ownership first while other members are still in the squad.');
      }

      const privateSnap = await tx.get(privateInviteRef);
      const activeCode = privateSnap.exists() ? privateSnap.data().activeInviteCode : null;
      const activeInviteRef = activeCode ? doc(db, 'squadInvites', activeCode) : null;
      const activeInviteSnap = activeInviteRef ? await tx.get(activeInviteRef) : null;

      const now = serverTimestamp();

      if (activeInviteSnap && activeInviteSnap.exists() && activeInviteSnap.data().status === 'active') {
        tx.update(activeInviteRef, {
          status: 'revoked',
          updatedAt: now,
        });
      }

      if (privateSnap.exists()) {
        tx.update(privateInviteRef, {
          activeInviteCode: null,
          status: 'revoked',
          updatedAt: now,
        });
      }

      tx.update(squadRef, {
        status: 'closed',
        memberCount: 0,
        updatedAt: now,
      });

      tx.delete(ownerMemberRef);
      tx.delete(ownerMembershipRef);
    });
  } catch (error) {
    if (error?.isUserFacing) throw error;
    handleFirestoreError(error, OperationType.UPDATE, `squads/${squadId}`);
  }
}

// ---------- Real-time Listeners with Clean Unsubscribe ----------

export function subscribeToMembership(uid, { onData, onError }) {
  const db = getFirebaseDb();
  const ref = doc(db, 'memberships', uid);
  return onSnapshot(
    ref,
    (snap) => {
      onData(snap.exists() ? snap.data() : null);
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export function subscribeToSquad(squadId, { onData, onError }) {
  const db = getFirebaseDb();
  const ref = doc(db, 'squads', squadId);
  return onSnapshot(
    ref,
    (snap) => {
      onData(snap.exists() ? snap.data() : null);
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export function subscribeToSquadMembers(squadId, { onData, onError }) {
  const db = getFirebaseDb();
  const ref = collection(db, 'squads', squadId, 'members');
  return onSnapshot(
    ref,
    (snap) => {
      const list = snap.docs.map((d) => d.data());
      onData(sortMembers(list));
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export function subscribeToSquadInvite(squadId, { onData, onError }) {
  const db = getFirebaseDb();
  const ref = doc(db, 'squads', squadId, 'private', 'invite');
  return onSnapshot(
    ref,
    (snap) => {
      onData(snap.exists() ? snap.data() : null);
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}
