# REPTRIBE — One-Page Product Note

**Author:** Gurunath Eknath Lohar  
**Project:** REPTRIBE — *Different fitness levels. One shared goal.*  
**Challenge Theme:** *Every rep moves you forward.*  
**Internship:** AI Product Development & Agentic AI Internship  
**Organizer:** SKG Real Estate Developers LLP  

---

## A. Target User

- **Fitness beginners** who feel intimidated by gyms or overwhelmed by complex routines.
- **College students** living in hostels or small shared rooms without equipment.
- **Gen Z friend groups** who want a light, encouraging shared routine instead of silent solo tracking or noisy group chats.

## B. Core Problem

Starting a fitness routine is easy; staying consistent is hard. Beginners commonly quit because:
1. **Intimidating workouts** make day one feel too hard, and missing a day triggers guilt.
2. **Boredom** sets in when every plan looks generic and disconnected from energy or space.
3. **Lack of social support** means nobody notices small wins or welcomes them back after a pause.

## C. Product Solution

**REPTRIBE** is a mobile-first cooperative fitness companion built around a **Living Squad Battery**. Friends share one weekly target together (2–6 members), and **every completed daily mission counts equally (+1)** regardless of length or intensity. Zero-login **Demo Mode** lets anyone experience the core loop immediately; **Live Mode** adds real-time multiplayer sync via Firebase Anonymous Auth and hardened Cloud Firestore rules.

## D. Key Product Decisions

1. **Equal contributions across fitness levels:** A beginner's 2-minute quiet stretch charges the squad battery by the exact same `+1` as a friend's 20-minute workout — removing comparison and pressure.
2. **Short, personalized missions (`2/5/10/20 min`):** Simple inputs (time, energy, location, experience) produce an immediate plan matched to real daily life without blank-page fatigue.
3. **Hostel-friendly mode:** One toggle restricts exercises strictly to quiet, zero-jump, compact, no-equipment movements suited for dorms and shared apartments.
4. **Comeback Spark:** After 2+ missed active days, the app greets the user with a gentle 90-second restart mission — normalizing breaks instead of shaming them.
5. **Rest-day protection:** Logging a rest day keeps personal streak continuity intact without inflating squad points, encouraging sustainable habits.
6. **Pass the Pulse:** Completing today's mission unlocks one positive preset encouragement note (24-hour TTL) to a squad friend, turning progress into shared warmth.
7. **Privacy-safe shareable recap:** Users can share weekly progress via Web Share API or clipboard copy with zero UIDs, emails, invite codes, or private notes included.
8. **Deterministic exercise safety over guesswork:** Mission selection uses audited rule-based filtering (not an unconstrained LLM) so beginners and low-energy users never receive jumping, moderate-impact, or equipment-bound moves. Clear non-medical comfort and stop cues accompany every step.

## E. Future Improvements

- **Optional server-side AI weekly reflection:** A read-only 2-sentence encouraging reflection generated from aggregate weekly stats via a backend proxy, with deterministic offline fallback and zero control over exercise safety or scores.
- **Scheduled rest days:** Let users pre-plan recovery days each week without manual daily logging.
- **Moderated squad discovery:** Carefully safeguarded small-group matching for solo beginners without an existing friend circle.
- **Longer-term real-user validation:** Run structured student/beginner usability sessions to measure day-7 and day-30 retention, mission length preferences, and pulse engagement *(no user interviews or production metrics are claimed in this submission)*.

---

*Design follows the Round 2 dark/lime system (`#050706`, `#101A10`, `#0E1410–#151F16`, `#B7FF00`, `#F4F7F2`, `#A4AEA5`) with Manrope typography in a centered mobile-only frame (`max-w-[430px]`).*
