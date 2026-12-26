# REPTRIBE — AI Usage Notes

This document records honestly how AI tools were used while designing, building, debugging, and verifying **REPTRIBE**, clearly separating human decisions from AI-generated implementation.

> **Runtime Transparency:** The submitted REPTRIBE application does **not** call an external LLM, Gemini API, or autonomous agent at runtime. Mission recommendations, safety filtering, streak protection, trophy eligibility, and weekly recaps use **deterministic rule-based logic and heuristic scoring** verified by 63 automated unit tests.

---

## Roles & Workflow

| Participant | Actual Role |
|---|---|
| **Human Developer (Gurunath Eknath Lohar)** | Defined product vision and scope, approved each development phase, set constraints (no billing, no public launch until approved, feature freeze), reviewed reports and screenshots, ran external console checks (rules hash verification and sharing settings), handles demo video recording, and owns the final submission. |
| **ChatGPT** | Assisted with product planning, translating the Round 2 PDF brief into phased engineering specifications, architecture reviews, drafting implementation and verification prompts, and independently reviewing audit reports and checksums. |
| **Google AI Studio / Gemini** | Generated and edited application code, UI screens, Firestore security rules, pure business-logic modules, unit tests, and submission documentation; ran local build, lint, Playwright CLI visual checks, and controlled Firestore verification tests. |

No multi-agent autonomous debate framework or unmentioned external AI services were used.

---

## Representative Prompt Themes

1. **Cooperative fitness product design:** Framing a guilt-free beginner companion around the *Living Squad Battery*, equal `+1` contributions, *Comeback Spark*, and Hostel Mode.
2. **Mobile-first UI & theme:** Applying the exact Round 2 dark-green and `#B7FF00` palette with Manrope typography, centered `max-w-[430px]` phone frame, rounded cards, glass bottom navigation, and one primary action per screen.
3. **Firebase auth & squad system:** Adding optional Live Mode with Firebase Anonymous Authentication, isolated Demo Mode persistence, private invite codes, and 2–6 member squad lifecycle transactions.
4. **Multiplayer fitness logic:** Implementing IST (`Asia/Kolkata`) day/week boundaries, idempotent daily `+1` credits, rest-day streak continuity, 24-hour Pulses, and mid-week goal locking (queueing target edits for Monday).
5. **Firestore security hardening:** Writing atomic `getAfter()`/`existsAfter()` rules, PII isolation (`private/invite`), strict payload validation, and ESLint security-rule checks.
6. **Trophy double-counting prevention:** Designing deterministic `claimedTrophies/{squadId}_{weekStartKey}` markers and safe reconciliation of earlier threshold-crossing events so `historicalWeeksWon` cannot be incremented twice.
7. **IST rollover & Pulse reliability:** Hardening `pendingNextWeekTarget == null` on week creation, bounded 35-day streak anchoring for streaks > 35 days, and exact `expiresAt` Pulse expiry scheduling.
8. **Beginner exercise safety:** Adding per-exercise `impactLevel` and `safetyCue` metadata, strictly filtering Beginner/Low-Energy/Hostel missions, and adding non-medical stop guidance.
9. **Final testing & submission compliance:** Running targeted live regression QA, Demo/Live weekly recap verification, compliance review against the original PDF, and creating accurate submission docs.

---

## Specific Defects Identified & Corrected

| Defect / Finding | How Caught | Fix Applied |
|---|---|---|
| **Legacy trophy double-counting risk** | Phase 2C.2A review | Added deterministic `claimedTrophies` markers and immutable `activity/trophy_{weekStartKey}` event verification (`reconciledLegacy: true`, `+0` increment) so prior winners cannot double-count a won week. |
| **Missing `pendingNextWeekTarget == null` guard on week doc creation** | Phase 2C.2B rules hardening | Tightened `firestore.rules` week `allow create` rule (deployed & verified live with `permission-denied` negative test). |
| **Beginner & Low-Energy missions allowed moderate/jumping moves when Hostel Mode was OFF** | Phase 2C.2C safety audit | Replaced permissive non-hostel filter in `missionEngine.js` with `getSafeEligibleExercises()`, enforcing beginner, zero-jump, no-equipment, low-impact, and location constraints unconditionally. |
| **TypeScript `checkJs` parameter inference errors in `recapShare.js`** | `npm run lint` (`tsc --noEmit`) | Added explicit JSDoc `@param` types and default values for `title` and `text` so both JS and TS callers type-check cleanly. |
| **Recurring `lastActionUid` error during test-only squad closure** | Phase 2D/3A diagnosis & live QA | Verified `src/services/liveSquadService.js` (`closeLiveSquad`) matches `firestore.rules` exactly (`['status', 'memberCount', 'updatedAt']`); fixed disposable test script to stop sending extra `lastActionUid`, confirming 13/13 live regression passes. |
| **8-character invite code mismatch in live QA script** | Phase 3A live QA run | Fixed test script generator from 6 chars to the app's required 8-character alphabet matching `firestore.rules`. |

---

## Attribution & Honesty Statement

- Application code, tests, Firestore rules, and initial documentation drafts were **AI-generated under human direction and phase-by-phase approval**.
- Product decisions, trade-offs (including choosing deterministic safety over an optional runtime LLM), security gate approvals, and final QA review were **human-directed**.
- Verification results reported in `README.md` reflect **actually executed commands** (`63/63` unit tests, `tsc --noEmit`, `vite build`, `eslint firestore.rules`, Playwright browser checks, and controlled Firestore live regression tests).
- No passwords, API keys, private tokens, or personal emails are included in these notes.
