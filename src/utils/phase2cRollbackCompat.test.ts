import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { createEmptyFitnessStats } from './liveFitnessLogic.js';

/**
 * Local compatibility tests for firestore.rules.phase2c.compatible-rollback
 * vs firestore.rules.phase2c.backup.
 *
 * Category: [STATIC RULE AUDIT + IN-MEMORY POLICY MODEL]
 * Live Firestore execution remains PENDING until approved rules deployment.
 */

const UID = 'guestRecovery001';
const SQUAD = 'sq_rollbackTest0001';
const CLAIM_ID = `${SQUAD}_2026-12-21`;
const PULSE_ID = `${UID}_2026-12-25`;
const NOW = 1_798_171_200_000;

const REQUIRED_STATS_KEYS = [
  'uid',
  'currentStreak',
  'longestStreak',
  'lastActiveDateKey',
  'lastCompletedDateKey',
  'totalCompletedMissions',
  'totalSquadContributions',
  'pulsesSent',
  'pulsesReceived',
  'comebacks',
  'historicalWeeksWon',
  'unlockedBadgeIds',
  'updatedAt',
];

const OPTIONAL_PROOF_KEYS = ['lastAckSquadId', 'lastAckPulseId', 'lastClaimId'];

function validateCompatRulesStats(
  mode: 'backup' | 'compatible-rollback',
  op: 'create' | 'update',
  existing: Record<string, any> | null,
  incoming: Record<string, any>
): { ok: boolean; reason?: string } {
  const keys = Object.keys(incoming);
  for (const req of REQUIRED_STATS_KEYS) {
    if (!keys.includes(req)) return { ok: false, reason: `missing required key: ${req}` };
  }
  const allowedKeys =
    mode === 'backup'
      ? REQUIRED_STATS_KEYS
      : [...REQUIRED_STATS_KEYS, ...OPTIONAL_PROOF_KEYS];
  for (const k of keys) {
    if (!allowedKeys.includes(k)) return { ok: false, reason: `disallowed key: ${k}` };
  }

  if (mode === 'compatible-rollback') {
    const laSq = incoming.lastAckSquadId ?? null;
    if (laSq !== null && (typeof laSq !== 'string' || laSq.length < 8 || laSq.length > 64)) {
      return { ok: false, reason: 'invalid lastAckSquadId' };
    }
    const laPu = incoming.lastAckPulseId ?? null;
    if (laPu !== null && (typeof laPu !== 'string' || laPu.length < 12 || laPu.length > 160)) {
      return { ok: false, reason: 'invalid lastAckPulseId' };
    }
    const lc = incoming.lastClaimId ?? null;
    if (lc !== null && (typeof lc !== 'string' || lc.length < 1 || lc.length > 80)) {
      return { ok: false, reason: 'invalid lastClaimId' };
    }

    if (op === 'create') {
      if (keys.some((k) => OPTIONAL_PROOF_KEYS.includes(k))) {
        return { ok: false, reason: 'cannot create proof fields in recovery mode' };
      }
    } else if (existing) {
      for (const pk of OPTIONAL_PROOF_KEYS) {
        const had = Object.prototype.hasOwnProperty.call(existing, pk);
        const has = Object.prototype.hasOwnProperty.call(incoming, pk);
        if (had !== has || (had && existing[pk] !== incoming[pk])) {
          return { ok: false, reason: `proof field ${pk} cannot be added, modified, or removed` };
        }
      }
    }
  }

  return { ok: true };
}

test('[STATIC AUDIT] compatible rollback rules preserve backup invariants and lock proof fields', () => {
  const backup = fs.readFileSync('firestore.rules.phase2c.backup', 'utf8');
  const compat = fs.readFileSync('firestore.rules.phase2c.compatible-rollback', 'utf8');

  assert.equal(backup.includes('lastClaimId'), false, 'backup must stay untouched');
  assert.equal(backup.includes('claimedTrophies'), false, 'backup must stay untouched');

  assert.equal(compat.includes("'lastAckSquadId', 'lastAckPulseId', 'lastClaimId'"), true);
  assert.equal(
    compat.includes("!incoming().keys().hasAny(['lastAckSquadId', 'lastAckPulseId', 'lastClaimId'])"),
    true
  );
  assert.equal(
    compat.includes("!incoming().diff(existing()).affectedKeys().hasAny(['lastAckSquadId', 'lastAckPulseId', 'lastClaimId'])"),
    true
  );
  assert.match(
    compat,
    /match \/users\/\{userId\}\/claimedTrophies\/\{claimId\}\s*\{\s*allow read, write: if false;\s*\}/
  );
});

test('[POLICY MODEL] backup rejects candidate-touched docs while compatible rollback retains them safely', () => {
  const baseStats = {
    ...createEmptyFitnessStats(UID),
    totalCompletedMissions: 2,
    totalSquadContributions: 2,
    pulsesReceived: 1,
    historicalWeeksWon: 1,
    unlockedBadgeIds: ['first-step', 'squad-champion'],
    updatedAt: NOW - 10_000,
  };

  const candidateDoc = {
    ...baseStats,
    lastAckSquadId: SQUAD,
    lastAckPulseId: PULSE_ID,
    lastClaimId: CLAIM_ID,
  };

  const recoveryUpdateKeepingProofs = {
    ...candidateDoc,
    totalCompletedMissions: 3,
    totalSquadContributions: 3,
    updatedAt: NOW,
  };

  // Unmodified Phase 2C backup rules REJECT updates to candidate-touched docs
  assert.equal(
    validateCompatRulesStats('backup', 'update', candidateDoc, recoveryUpdateKeepingProofs).ok,
    false
  );

  // Compatible rollback rules ALLOW updating counters while retaining exact proof fields
  assert.equal(
    validateCompatRulesStats('compatible-rollback', 'update', candidateDoc, recoveryUpdateKeepingProofs).ok,
    true
  );

  // Compatible rollback rules ALLOW clean legacy 13-key creates & updates
  const legacyCreate = { ...createEmptyFitnessStats(UID), updatedAt: NOW };
  assert.equal(
    validateCompatRulesStats('compatible-rollback', 'create', null, legacyCreate).ok,
    true
  );

  // FORBIDDEN: creating proof fields on a new doc in recovery mode
  assert.equal(
    validateCompatRulesStats('compatible-rollback', 'create', null, {
      ...legacyCreate,
      lastClaimId: CLAIM_ID,
    }).ok,
    false
  );

  // FORBIDDEN: adding, modifying, or removing proof fields on update in recovery mode
  assert.equal(
    validateCompatRulesStats('compatible-rollback', 'update', baseStats, {
      ...baseStats,
      lastClaimId: CLAIM_ID,
      updatedAt: NOW,
    }).ok,
    false
  );
  assert.equal(
    validateCompatRulesStats('compatible-rollback', 'update', candidateDoc, {
      ...candidateDoc,
      lastClaimId: `${SQUAD}_2026-12-28`,
      updatedAt: NOW,
    }).ok,
    false
  );
  const removedProof = { ...candidateDoc, updatedAt: NOW };
  delete (removedProof as any).lastClaimId;
  assert.equal(
    validateCompatRulesStats('compatible-rollback', 'update', candidateDoc, removedProof).ok,
    false
  );

  // FORBIDDEN: invalid type/bounds even if kept
  const invalidExisting = { ...candidateDoc, lastAckSquadId: 'short' };
  assert.equal(
    validateCompatRulesStats('compatible-rollback', 'update', invalidExisting, {
      ...invalidExisting,
      updatedAt: NOW,
    }).ok,
    false
  );
});
