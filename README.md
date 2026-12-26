# REPTRIBE

**Different fitness levels. One shared goal.**

> Challenge Theme: **Every rep moves you forward.**  
> Built for the **AI Product Development & Agentic AI Internship — Round 2 Challenge** (SKG Real Estate Developers LLP).

- **Live app:** https://reptribe.ai.studio
- **Source:** https://github.com/Gurunath917/REPTRIBE

---

## Problem Statement

Many beginners stop working out within weeks for three recurring reasons:

1. **They lose the habit** — missing a day turns into guilt and quitting.
2. **It gets boring** — repetitive, generic routines stop feeling rewarding.
3. **They do it alone** — nobody notices when they show up or pause.

## Target Audience

- **Beginner fitness users** starting with short, low-impact movement.
- **College students** living in hostels or small shared spaces needing quiet, zero-equipment routines.
- **Gen Z friend groups** who want supportive, low-pressure accountability beyond a group chat.

## Product Solution

**REPTRIBE** is a mobile-first cooperative fitness web app designed around a **Living Squad Battery**. Instead of competitive leaderboards or calorie pressure, friends contribute **equally (+1 daily squad credit)** whether they complete a 2-minute reset, a 5-minute Hostel Mode flow, or a 20-minute session. Rest days protect personal streaks without guilt, and **Comeback Spark** welcomes returning users after missed days.

> **Important honesty note:** REPTRIBE's runtime mission recommendation engine uses **deterministic rule-based logic and heuristic scoring** — not a trained machine-learning model or an external LLM API. No medical claims or diagnostic advice are made anywhere in the app.

---

## Main Features

- **Living Squad Battery** — shared weekly progress ring (0–100%) unlocked together with equal `+1` daily contributions per member.
- **Personalized Mission Setup** — quick rule-based builder adapting duration (`2/5/10/20 min`), energy (`low/normal/high`), location (`hostel/home/gym/outdoors`), experience (`beginner/intermediate/experienced`), and **Hostel Mode** (quiet, zero-jump, compact floor space, no equipment).
- **Beginner Exercise Safety** — strict filtering excludes moderate-impact, jumping, and non-beginner exercises from Beginner and Low-Energy missions, with concise per-step safety cues and non-medical stop guidance.
- **Mission Player** — wall-clock accurate circular timer, pause/resume, optional rest intervals, step progress bar, and zero-penalty stop confirmation.
- **Rest-Day Protection & Comeback Spark** — log a rest day to preserve streak continuity without guilt; returning after 2+ missed active days unlocks a gentle 90-second Comeback Spark.
- **Pass the Pulse** — send one positive preset encouragement note per credited day to a squad friend (24-hour expiry enforced in client and Firestore rules).
- **Weekly Trophy & Achievements** — deterministic claim tracking prevents duplicate trophy counts; persistent badges celebrate consistency, comebacks, pulses, and squad wins.
- **Shareable Weekly Recap** — privacy-safe summary card (no UIDs, emails, invite codes, or private notes) using the Web Share API with Clipboard API, `execCommand('copy')`, and selectable text fallbacks.
- **Demo Mode & Live Mode Isolation** — instant zero-login Demo Squad stored in `localStorage`, strictly isolated from optional Firebase-backed Live Mode.

---

## Demo Mode vs. Live Mode

### Demo Mode (Default — No Login Required)
- Opens immediately in any browser with the simulated **Hostel Warriors** squad (`9/12` weekly battery, `75%`).
- Persists locally in `localStorage` only — never reads or writes Cloud Firestore.
- Includes a **Try comeback (Demo)** toggle on Progress and a one-tap **Reset Demo** option inside Squad settings.
- Shareable weekly recaps are explicitly labeled **(Demo)**.

### Live Mode (Optional Multiplayer Persistence)
- Switch using the **Live Mode** tab at the top of the app.
- Uses **Firebase Anonymous Authentication** (no password or email registration required) and saves state to Cloud Firestore.
- Supports creating or joining private invite-code squads (2–6 members), atomic daily `+1` credits, mid-week target locking (new goals queue for Monday IST), real-time squad battery sync, 24-hour Pulses, and deterministic Squad Champion trophy claims.
- Operates cleanly in **Solo Mode** if you have not joined a squad yet.

---

## Technology Stack

- **Frontend:** React 19, Vite 8, Tailwind CSS v4, React Router v7
- **UI & Motion:** Lucide React icons, Framer Motion, **Manrope** web font (via Google Fonts)
- **Backend / Sync (Live Mode):** Firebase Auth (Anonymous) & Cloud Firestore (Enterprise edition, named database)
- **Validation & Security:** Firestore Security Rules + `@firebase/eslint-plugin-security-rules`
- **Testing & Tooling:** Node.js built-in test runner (`node:test`) via `tsx`, TypeScript (`tsc --noEmit`), ESLint

*(Note: `express`, `dotenv`, and `@google/genai` are present in `package.json` from the starter workspace template but are not used at runtime in REPTRIBE.)*

---

## Architecture & Data Flow

```text
React Screens (Mobile-first max-w-[430px] shell)
  ├── Demo Mode  ──► useRepTribe.jsx ──► squadService.js / storageService.js ──► localStorage
  └── Live Mode  ──► useAuth.jsx / useLiveSquad.jsx / useLiveFitness.jsx
                         ├── Pure Logic (Node-testable, zero SDK deps)
                         │     ├── missionEngine.js     (rule-based + safety filtering)
                         │     ├── liveFitnessLogic.js  (streaks, credits, trophies, pulses)
                         │     ├── liveSquadValidation.js / profileValidation.js
                         │     ├── recapShare.js        (privacy-safe formatting & share)
                         │     └── dateUtils.js         (Asia/Kolkata IST boundaries)
                         └── Firebase Services (atomic runTransaction)
                               ├── authService.js / profileService.js
                               ├── liveSquadService.js
                               └── liveFitnessService.js ──► Cloud Firestore + firestore.rules
```

---

## Project Folder Structure

```text
├── index.html                      # Entry HTML + Manrope font + meta tags
├── package.json                    # Scripts and dependencies
├── bun.lock                        # Dependency lockfile
├── tsconfig.json                   # TypeScript configuration
├── vite.config.ts                  # Vite configuration
├── eslint.config.js                # ESLint + Firestore security rules plugin
├── firestore.rules                 # Active hardened Firestore security rules
├── firebase-blueprint.json         # Documented Firestore schema blueprint
├── security_spec.md                # Security invariants and access matrix
├── .env.example                    # Placeholder environment variable reference
├── README.md                       # Project overview & setup guide
├── docs/
│   ├── ONE_PAGE_NOTE.md            # Concise 1-page product summary
│   ├── AI_NOTES.md                 # Honest AI-assisted development log
│   └── DEMO_VIDEO_SCRIPT.md        # Timed walkthrough script (under 3 minutes)
└── src/
    ├── main.tsx                    # App bootstrap
    ├── App.jsx                     # Router & centered max-w-[430px] mobile shell
    ├── index.css                   # Tailwind v4 imports & dark/lime design tokens
    ├── constants/designTokens.js   # Exact color tokens, options, badge metadata
    ├── data/
    │   ├── demoData.js             # Fictional Demo Squad state
    │   └── exerciseLibrary.js      # Exercises with impactLevel & safetyCue
    ├── firebase/firebaseConfig.js  # Firebase singleton init (named DB)
    ├── hooks/                      # Auth, Clock (IST), Demo, Live Squad, Live Fitness
    ├── services/                   # localStorage & atomic Firestore services
    ├── utils/                      # Pure rules, validation, sharing & *.test.ts suites
    ├── components/                 # Battery, BottomNav, BottomSheet, ShareRecapSheet, etc.
    └── screens/                    # Home, Squad, Progress, Setup, Player, Join (Demo & Live)
```

---

## Local Setup & Commands

Prerequisites: **Node.js 20+** and **npm**.

```bash
# 1. Install dependencies
npm install

# 2. Start local development server (port 3000)
npm run dev

# 3. TypeScript check
npm run lint

# 4. Production build (outputs dist/)
npm run build

# 5. Preview production build locally
npm run preview
```

### Verification Tests

```bash
# Run all 63 unit tests (mission engine, safety, IST rollover, streaks, trophies, pulses, recap privacy)
npx tsx --test src/utils/*.test.ts

# Lint Firestore security rules
npx eslint firestore.rules
```

---

## Firebase Configuration (For Live Mode on Your Own Project)

Demo Mode works out of the box with **zero Firebase setup**. To run Live Mode against your own Firebase project:

1. Create a Firebase project and enable **Authentication → Anonymous**.
2. Create a Cloud Firestore database and copy your web app config into `firebase-applet-config.json` (include `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`, and `firestoreDatabaseId`).
3. Deploy `firestore.rules` to that Firestore database and verify rules linting passes (`npx eslint firestore.rules`).
4. Never commit private service account keys, Admin SDK credentials, or secret `.env` files.

---

## Security & Privacy Design

- **Default-deny Firestore rules:** Every collection explicitly validates auth identity, document schema, field bounds, immutability, and atomic `getAfter()`/`existsAfter()` state transitions.
- **No PII in shared squad documents:** Squad rosters store only nickname, avatar ID, and role; invite codes live in a restricted owner-readable subcollection (`private/invite`) and exact-lookup registry.
- **Replay & double-count protection:** Daily credit documents (`{uid}_{dateKey}`), immutable trophy claims (`{squadId}_{weekStartKey}`), and once-per-day Pulses prevent duplicate increments.
- **Mid-week goal lock:** Once contributions exist in a week, changing the weekly target queues for next Monday (IST) to prevent lowering goals to trigger instant trophies.
- **Privacy-safe sharing:** Weekly recap text never includes UIDs, emails, invite codes, or private notes.
- **Rule-based safety:** Exercise recommendations cannot be bypassed by user input or external API responses; all screens display clear non-medical guidance.

---

## Known Limitations

- **Runtime AI:** Mission planning and recaps are deterministic rule-based templates (no external LLM or camera form-check model).
- **Real-time calendar soak:** Multi-day streak progression, Monday rollover, and 24-hour Pulse expiry are thoroughly verified by unit tests and rules assertions; multi-day wall-clock live soak tests have not been run continuously over multiple days.
- **Legacy reconciliation live sample:** Legacy Phase 2C trophy reconciliation is verified via unit tests and rule inspection rather than modifying genuine legacy user records.
- **Share sheet inside iframes:** In embedded previews where `navigator.share` is restricted, the app automatically falls back to Clipboard copy / selectable text.
- **Synthetic test artifacts:** Three isolated synthetic diagnostic squads created during earlier rules verification exist under ephemeral test accounts and do not affect Demo Mode or genuine users.

---

## Future Improvements

- Optional server-side **AI Weekly Reflection** (read-only encouragement grounded in aggregate stats, keeping deterministic safety rules untouched).
- Scheduled rest days and gentle reminder preferences.
- Moderated small-group discovery for beginners without friends already on the app.
- Multi-week trend views and real-user pilot validation.

---

## Open-Source Library & Template Credits

- [React](https://react.dev/) & [React Router](https://reactrouter.com/)
- [Vite](https://vite.dev/) & [Tailwind CSS](https://tailwindcss.com/)
- [Framer Motion](https://www.framer.com/motion/)
- [Lucide Icons](https://lucide.dev/)
- [Firebase Web SDK](https://firebase.google.com/docs/web/setup) & [`@firebase/eslint-plugin-security-rules`](https://github.com/firebase/eslint-plugin-security-rules)
- [Manrope](https://fonts.google.com/specimen/Manrope) font (Google Fonts)
- [TypeScript](https://www.typescriptlang.org/), [tsx](https://github.com/privatenumber/tsx), and [ESLint](https://eslint.org/)
- Built inside Google AI Studio using the React + Vite starter template.

---

*Move at your own comfort. REPTRIBE does not provide medical advice, diagnosis, or treatment.*
