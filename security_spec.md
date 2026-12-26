# REPTRIBE Security Specification (Phases 2A, 2B, 2C, 2C.2A & 2C.2A.1 Candidate)

## Scope & Infrastructure
- **Firebase Project**: `hale-abacus-76t0w`
- **Named Firestore Enterprise Database**: `ai-studio-reptribe-fca9c3b8-2d20-468e-a7da-d63523693684`
- **Mode**: Client-side Firebase SDK with Firestore Security Rules (no Admin SDK, no Cloud Functions, no paid backend services).
- **Status**: `firestore.rules` holds the **Phase 2C.2A.1 candidate rules** (not yet deployed). `firestore.rules.phase2c.backup` preserves the currently deployed Phase 2C baseline untouched for immediate rollback.

## Collection Paths & Authorization Matrix

| Path | `get` | `list` | `create` | `update` | `delete` |
|---|---|---|---|---|---|
| `/users/{userId}` | Owner | Denied | Owner (strict schema, server timestamps) | Owner (editable preference allowlist only) | Denied |
| `/users/{userId}/dailyActivity/{dateKey}` | Owner | Owner | Owner (`dateKey == IST today`, `weekStartKey == IST Mon`) | Owner (`rest -> completed` or single `pulseSent` flip) | Denied |
| `/users/{userId}/fitnessStats/summary` | Owner | Denied | Owner (bounded initial counters + proof checks) | Owner (monotonic badges, atomic proof checks) | Denied |
| `/users/{userId}/claimedTrophies/{claimId}` | Owner | Owner | Owner (`claimId == squadId_weekStartKey`, member, won week + credit + atomic stats sync) | Denied | Denied |
| `/squads/{squadId}` | Signed-in if `status == 'active'` (closed squads unreadable by all clients) | Denied | Creator (`memberCount == 1`, atomic owner/invite/membership) | Owner settings / atomic join / leave / remove / transfer / close | Denied |
| `/squads/{squadId}/members/{memberUid}` | Current member | Current member | Creator bootstrap or active invite join | Self nickname/avatar or owner role swap | Leave / owner remove / owner close |
| `/squads/{squadId}/private/invite` | Current member | Denied | Creator during atomic create | Owner revoke or regenerate | Denied |
| `/memberships/{userId}` | Owner | Denied | Owner (atomic with member doc) | Owner role swap only | Leave / owner remove / owner close |
| `/squadInvites/{inviteCode}` | Signed-in (8-char code) | Denied | Owner (atomic with private invite) | Owner revoke or ownership transfer sync | Denied |
| `/squads/{squadId}/weeks/{weekStartKey}` | Current member | Current member | Member (`+1` w/ credit) or owner (`0`) | Member (`+1` w/ credit) or owner target update | Denied |
| `/squads/{squadId}/weeks/{weekStartKey}/credits/{creditId}` | Current member | Current member | Current member (`creditId == uid_todayIST`, `durationSec` 60–1800, atomic w/ dailyActivity & week) | Denied | Denied |
| `/squads/{squadId}/pulses/{pulseId}` | Current member | Current member | Current member (`pulseId == uid_todayIST`, preset message pair, 24h `expiresAt` ±5m, atomic w/ dailyActivity) | Recipient only (`sent -> acknowledged`, `request.time < expiresAt`) | Denied |
| `/squads/{squadId}/activity/{eventId}` | Current member | Current member | Verified atomic event linked to fresh credit / pulse / trophy / member doc | Denied | Denied |
| All other paths | Denied | Denied | Denied | Denied | Denied |

## Core Security & Integrity Invariants

### 1. Default Deny & Private Profile Isolation
- Unauthenticated requests and unspecified collections return `PERMISSION_DENIED`.
- `/users/{userId}` contains no PII, roles, streaks, or rewards. Demo Mode (`localStorage`) is strictly isolated from Live Mode (Firestore).

### 2. Squad Membership, Invites & Closed-Squad Privacy
- Zero invite codes and zero member lists live on `/squads/{squadId}`.
- `/squadInvites/{inviteCode}` forbids `list` and uses an 8-character unambiguous alphabet (`32^8 ≈ 1.1T` codes).
- When the last member closes a squad, the final `/members/{uid}` and `/memberships/{uid}` docs are deleted atomically, the squad is marked `closed`, and the invite is revoked. Because no member docs remain, **closed squads are unreadable by all clients**.

### 3. Mission Completion & Credit Immutability
- Completing a mission runs inside `runTransaction()` and creates/updates: `dailyActivity/{todayIST}`, `fitnessStats/summary`, and (when in an active squad) `weeks/{weekStartKey}`, immutable `credits/{uid}_{todayIST}`, `activity/mission_{uid}_{todayIST}`, and (when crossing the threshold) `activity/trophy_{weekStartKey}` and `claimedTrophies/{squadId}_{weekStartKey}`.
- One equal `+1` credit per user per IST day, regardless of mission duration (`durationSec` validated `60–1800`).
- Credits cannot be updated or deleted.

### 4. Activity Event Verification (Phase 2C.2A)
- **`mission` / `comeback`**: Requires current squad membership, `eventId == mission_{uid}_{todayIST}`, `targetNickname == null`, a brand-new credit (`!exists(creditPath)` + `getAfter(creditPath).data.creditedAt == request.time`), matching `uid`/`squadId`/`dateKey`/`weekStartKey`, and `credit.isComeback == (event.type == 'comeback')`.
- **`pulse`**: Requires current squad membership, `eventId == pulse_{uid}_{todayIST}`, a brand-new pulse (`!exists(pulsePath)` + `getAfter(pulsePath).data.createdAt == request.time`), matching `senderUid`/`squadId`/`dateKey`/`senderNickname`/`recipientNickname`.
- **`trophy`**: Requires current squad membership, `eventId == trophy_{weekStartKey}`, `targetNickname == null`, week transitioning from un-won (`!exists || trophyUnlocked == false`) to `trophyUnlocked == true` with `trophyUnlockedAt == request.time` and `updatedAt == request.time`, plus a brand-new credit created by the actor in the same transaction.
- **`join`**: Requires `eventId` matching `^join_{uid}_[0-9]{10,16}$`, `targetNickname == null`, brand-new membership doc (`!exists(memberPath) && existsAfter(memberPath)`), `joinedAt == request.time`, and matching `actorNickname`.
- Historical credits, pulses, weeks, or member docs **cannot** be reused to forge new activity events.

### 5. Secure Squad Champion Trophy Claims & Legacy Reconciliation (Phase 2C.2A.1)
- Deterministic claim document: `/users/{uid}/claimedTrophies/{squadId}_{weekStartKey}` with optional `reconciledLegacy: boolean`.
- Must prove: owner identity, exact `claimId == squadId + '_' + weekStartKey`, current squad membership, `week.trophyUnlocked == true`, an exact matching contribution credit at `/squads/{squadId}/weeks/{weekStartKey}/credits/{uid}_{proofDateKey}`, and atomic `fitnessStats/summary` update (`lastClaimId == claimId`, `'squad-champion'` included in `unlockedBadgeIds`, `updatedAt == request.time`).
- **Normal claim (`reconciledLegacy == false`)**: Checks `!isLegacyThresholdCrosser(uid, squadId, weekStartKey)` (no pre-existing immutable `/squads/{squadId}/activity/trophy_{weekStartKey}` with `actorUid == uid`). Increments `historicalWeeksWon` by `+1`. Fresh threshold-crossers inside `completeLiveMission` pass because `trophy_{weekStartKey}` does not exist prior to the transaction; Phase 2C non-crossing contributors pass because `actorUid != uid`.
- **Legacy threshold-crosser reconciliation (`reconciledLegacy == true`)**: Required whenever an immutable pre-existing `trophy_{weekStartKey}` has `actorUid == uid`. Requires `existing().historicalWeeksWon >= 1` and keeps `historicalWeeksWon` unchanged (`+0`, zero double counting) while writing the deterministic claim marker so the same week can never be claimed again.
- Immutable forever (`allow update, delete: if false`); deterministic ID prevents duplicate claims across reloads, tabs, or concurrent requests.
- Cross-squad or cross-week contribution proof paths cannot resolve because credits live strictly under their own `(squadId, weekStartKey)` path.
- **Honest limitation**: If a corrupted or manually edited pre-2C.2A database record had `trophyUnlocked == true` with **no** `activity/trophy_{weekStartKey}` event document, rules cannot identify the original threshold-crossing winner.

### 6. Personal Fitness Statistics Validation (Phase 2C.2A.1)
- **`pulsesReceived`**: Every increment (`0 -> 1` on create, `n -> n + 1` on update) requires `lastAckSquadId` and `lastAckPulseId` referencing a squad Pulse transitioning atomically from `status == 'sent'` to `status == 'acknowledged'` with `recipientUid == userId`, `request.time < expiresAt`, and `acknowledgedAt == request.time`. Replaying an already acknowledged Pulse is blocked.
- **`historicalWeeksWon`**: `+1` requires `isValidClaimLink` (new `claimedTrophies` doc with `reconciledLegacy == false`). `0` with `lastClaimId` update is allowed only when `existing().historicalWeeksWon >= 1` and `isValidLegacyReconcileLink` points to a new `claimedTrophies` doc with `reconciledLegacy == true`.
- **`totalCompletedMissions`**: Increment requires `dailyActivity/{todayIST}` transitioning to `'completed'`, setting `lastCompletedDateKey = todayIST`.
- **`totalSquadContributions`**: Increment requires `totalCompletedMissions + 1` AND `dailyActivity/{todayIST}.squadCreditGranted == true`.
- **`pulsesSent`**: Increment requires `dailyActivity/{todayIST}.pulseSent` transitioning `false -> true`.
- **`comebacks`**: Must be `0` on `create`. On `update`, requires `totalCompletedMissions + 1`, `dailyActivity/{todayIST}.isComeback == true`, prior `totalCompletedMissions >= 1`, `lastCompletedDateKey <= today - 3 days`, and:
  - Gap `== 3 days` (`lastCompleted == y3`): exact (`!exists(y1) && !exists(y2)`).
  - Gap `== 4 days` (`lastCompleted == y4`): exact (`missingCount(y1, y2, y3) >= 2`, blocking `-4, rest, rest, missed`).
  - Gap `>= 5 days` (`lastCompleted < y4`): allowed so legitimate multi-rest-day comebacks (e.g., `-6, missed, missed, rest, rest, rest`) are never falsely denied; exact interleaving beyond 4 days is **client-derived**.
- **`currentStreak` & `longestStreak`**: On `create`, `(0, 0)` without a completed mission or `(1, 1)` with a completed mission today. On `update`, `longestStreak` is locked strictly to `max(existing.longestStreak, incoming.currentStreak)` (**zero cap in rules** — works for 7, 30, 365+ day streaks). Increasing `currentStreak` above `1` requires `totalCompletedMissions + 1`, `currentStreak == existing.currentStreak + 1`, AND `dailyActivity/{yesterdayIST}` existing with `status in ['completed', 'rest']`. Note: the UI subscription `subscribeDailyHistory` currently fetches the most recent 35 days (`limit(35)`) for display — that is a **UI query cap**, separate from rule validation.
- **`unlockedBadgeIds`**: Monotonic (`hasAll(existing)`), capped at 5 allowed IDs, each strictly gated by its verified counter (`first-step`, `first-pulse`, `seven-day-consistency`, `comeback-champion`, `squad-champion`).

### 7. Legacy Data Compatibility & Rollback Plan
- New proof fields (`lastAckSquadId`, `lastAckPulseId`, `lastClaimId` on `fitnessStats/summary`, and `reconciledLegacy` on `claimedTrophies`) are **optional** so all existing Phase 2C user records remain readable and writable without migration.
- Existing `historicalWeeksWon` and `unlockedBadgeIds` are never revoked or decremented.
- **Rules rollback**: `firestore.rules.phase2c.backup` (49,323 bytes) preserves the exact deployed Phase 2C rules untouched. Re-deploying that file restores the previous server policy immediately without deleting any user records or `claimedTrophies` markers.
- **Client rollback**: This container has **no `.git` repository**, and the Phase 2C client JS modules modified during Phase 2C.2A do not have verbatim backup files inside the workspace. If rollback is needed after live activation, restore the Phase 2C client revision via AI Studio version history or revert the targeted Phase 2C.2A/2C.2A.1 client changes (keeping `claimedTrophies` documents intact; never delete user markers on rollback).
- **Lockstep requirement**: Candidate client code writes `lastAckSquadId`, `lastAckPulseId`, `lastClaimId`, and `claimedTrophies/{claimId}` (`reconciledLegacy`), which require candidate `firestore.rules` to be activated in lockstep.

## Residual Starter Tier Trust Limitations (Honest Disclosure)
Because REPTRIBE runs purely client-side with Firestore Security Rules (no Cloud Functions, Admin SDK, or App Check on Starter Tier):
1. **Self-reported physical exercise**: Completing the mission timer cannot prove real-world physical activity.
2. **Bounded multi-day streak lookback**: Rules verify `yesterday` (`completed` or `rest`) without walking arbitrary historical chains. A direct API client with a stale stored `currentStreak` could theoretically keep incrementing after a gap 2+ days earlier bridged by a rest day. The UI recomputes `currentStreak` directly from `dailyActivity` (currently queried with a 35-day UI window).
3. **Comeback Spark boundary beyond 4-day gaps**: Gaps of 0–4 days are **100% rule-exact** (`y3` and `y4`). For gaps `>= 5` days (`lastCompletedKey < y4`), rules allow the claim to avoid false denials on legitimate multi-rest-day comebacks, so exact interleaving (such as `-10, rest × 8, missed`) is **client-derived** via `isComebackEligibleFromHistory`.
4. **Missing legacy trophy event edge case**: Pre-2C.2A threshold-crossing reconciliation relies on immutable `/squads/{squadId}/activity/trophy_{weekStartKey}`. A corrupted/manually-edited DB record lacking that event doc cannot be automatically distinguished as a legacy threshold-crosser.
5. **Active squad metadata lookup**: Any signed-in user who learns an active random `squadId` (~120-bit entropy) can read non-sensitive squad metadata (`name`, `emblemId`, `ownerUid`, `memberCount`, `weeklyTarget`, `status`, `lastActionUid`). No invite codes or member lists are exposed.
6. **No App Check / server rate limiting**: Invite-code lookups rely on `32^8` keyspace entropy and `allow list: if false`.
7. **Closed squad / departed member claims**: Closed squads and removed/departed members lose read access to squad weeks/credits, so unclaimed trophies cannot be claimed after leaving a squad or after a squad is closed without weakening closed-squad privacy.
8. **Authoritative vs derived stats**: Mission credits, deterministic daily/pulse/claim IDs, server timestamps, invite revocation, membership caps, legacy trophy reconciliation (when `activity/trophy_{weekStartKey}` exists), 0–4 day comeback gaps, and atomic trophy/pulse proofs are **rule-enforced**. Physical exercise completion, 5+ day comeback interleaving, and multi-week historical streak chains beyond `yesterday` remain **client-derived / self-reported**.

## Adversarial Verification Checklist (Candidate Rules)
1. Unauthenticated access to any collection.
2. Cross-user reads/writes on `/users/{otherUid}/*` and `/memberships/{otherUid}`.
3. Fake `mission` / `comeback` / `pulse` / `trophy` / `join` activity events without atomic supporting docs.
4. Reusing an existing historical credit or Pulse to fabricate a new activity event.
5. Forged `historicalWeeksWon` increment without a new `claimedTrophies` doc.
6. Forged `pulsesReceived` increment without a live `sent -> acknowledged` Pulse transition.
7. Forged `comebacks` on create or after a 0–1 day gap / rest-covered gap.
8. Forged `currentStreak` or `longestStreak` jump after a missed yesterday.
9. Unsupported badge unlock (`squad-champion`, `comeback-champion`, `seven-day-consistency`, `first-pulse`, `first-step`).
10. Duplicate trophy claim or concurrent duplicate trophy claims for the same `(squadId, weekStartKey)`.
11. Claim for an unfinished weekly goal (`trophyUnlocked == false`).
12. Claim without contributing to the referenced week, or using a credit from a different squad or different week.
13. Unauthorized cross-user trophy claim, update, or deletion.
14. Unauthorized access to closed squad metadata, weeks, or credits.
