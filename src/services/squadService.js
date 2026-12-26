/**
 * Phase 1 Squad Service Layer.
 *
 * Clean abstraction prepared for a future Firebase Firestore backend.
 * In Phase 1, all operations run locally with localStorage persistence
 * and clearly mark multi-user data as local Demo Squad state.
 */

import { MAX_SQUAD_MEMBERS } from '../constants/designTokens';
import { createInitialDemoState } from '../data/demoData';
import { clampSquadTarget, evaluateUnlockedBadges, generateInviteCode, calculateBatteryPercentage } from '../utils/squadLogic';
import { clearPersistedState, loadPersistedState, savePersistedState } from './storageService';

export const IS_REMOTE_SYNC_ENABLED = false;

const DEMO_SQUAD_CATALOG = {
  'HW-2026': {
    id: 'squad-hostel-warriors',
    name: 'Hostel Warriors',
    weeklyTarget: 12,
    weeklyContributions: 9,
    description: 'Demo Squad · Late-night hostel friends keeping it light.',
    members: [
      { id: 'member-riya', name: 'Riya', role: 'Squad Lead', initials: 'RI', level: 'Intermediate', color: '#233325', textColor: '#D6F5A3', weeklyDone: 3, status: 'Completed 5m reset', isCurrentUser: false },
      { id: 'member-kabir', name: 'Kabir', role: 'Member', initials: 'KA', level: 'Beginner', color: '#1E2C22', textColor: '#E1F0E2', weeklyDone: 2, status: 'Sent you a pulse', isCurrentUser: false },
      { id: 'member-arjun', name: 'Arjun', role: 'Member', initials: 'AJ', level: 'Experienced', color: '#273422', textColor: '#D9FF73', weeklyDone: 2, status: 'Back after break', isCurrentUser: false },
    ],
  },
  MORNING7: {
    id: 'squad-early-risers',
    name: 'Early Risers Lab',
    weeklyTarget: 9,
    weeklyContributions: 5,
    description: 'Local Demo Squad · Short sunrise routines before class.',
    members: [
      { id: 'member-demo-dev', name: 'Dev', role: 'Squad Lead', initials: 'DV', level: 'Intermediate', color: '#233325', textColor: '#D6F5A3', weeklyDone: 3, status: 'Evening walk', isCurrentUser: false },
      { id: 'member-demo-sana', name: 'Sana', role: 'Member', initials: 'SA', level: 'Beginner', color: '#1E2C22', textColor: '#E1F0E2', weeklyDone: 2, status: 'Quiet stretch', isCurrentUser: false },
    ],
  },
  STEPS12: {
    id: 'squad-campus-steps',
    name: 'Campus Step Crew',
    weeklyTarget: 12,
    weeklyContributions: 7,
    description: 'Local Demo Squad · Walking loops between lectures.',
    members: [
      { id: 'member-demo-tara', name: 'Tara', role: 'Squad Lead', initials: 'TA', level: 'Intermediate', color: '#233325', textColor: '#D6F5A3', weeklyDone: 4, status: 'Courtyard walk', isCurrentUser: false },
      { id: 'member-demo-neel', name: 'Neel', role: 'Member', initials: 'NE', level: 'Beginner', color: '#1E2C22', textColor: '#E1F0E2', weeklyDone: 3, status: 'Stair stretch', isCurrentUser: false },
    ],
  },
};

export function isCurrentUserSquadOwner(squad) {
  const me = squad?.members?.find((m) => m.isCurrentUser);
  return me?.role === 'Squad Lead';
}

export const squadService = {
  getInitialState() {
    const saved = loadPersistedState();
    return saved || createInitialDemoState();
  },

  persistState(state) {
    return savePersistedState(state);
  },

  resetDemoData() {
    clearPersistedState();
    return createInitialDemoState();
  },

  createLocalSquad(currentState, { name, weeklyTarget }) {
    const cleanName = String(name || '').trim();
    if (cleanName.length < 2) {
      throw new Error('Please enter a squad name (at least 2 characters).');
    }

    const memberCount = 2; // You (Squad Lead) + 1 sample friend slot kept within 2-6 limits
    const safeTarget = clampSquadTarget(weeklyTarget || 6, memberCount);

    return {
      ...currentState,
      squad: {
        ...currentState.squad,
        id: `squad-local-${Date.now()}`,
        name: cleanName.slice(0, 28),
        inviteCode: generateInviteCode(cleanName),
        description: 'Local Demo Squad · Invite codes work locally in Phase 1.',
        weeklyTarget: safeTarget,
        weeklyContributions: currentState.dailyLog.missionCredited ? 1 : 0,
        trophyUnlockedWeekKey: null,
        members: [
          {
            id: currentState.user.id,
            name: currentState.user.name,
            role: 'Squad Lead',
            initials: currentState.user.initials,
            level: currentState.user.level,
            color: '#B7FF00',
            textColor: '#101800',
            weeklyDone: currentState.dailyLog.missionCredited ? 1 : 0,
            status: currentState.dailyLog.missionCredited ? 'Mission done today' : 'Ready today',
            isCurrentUser: true,
          },
          {
            id: 'member-demo-mira',
            name: 'Mira (Demo)',
            role: 'Member',
            initials: 'MI',
            level: 'Beginner',
            color: '#213023',
            textColor: '#D6F5A3',
            weeklyDone: 0,
            status: 'Sample friend slot',
            isCurrentUser: false,
          },
        ].slice(0, MAX_SQUAD_MEMBERS),
      },
      activityFeed: [
        {
          id: `act-create-${Date.now()}`,
          type: 'squad',
          actor: currentState.user.name,
          text: `${currentState.user.name} created local squad “${cleanName.slice(0, 28)}”.`,
          timeLabel: 'Just now',
          simulated: true,
        },
        ...currentState.activityFeed,
      ].slice(0, 20),
    };
  },

  joinLocalSquad(currentState, inviteCode) {
    const cleanCode = String(inviteCode || '').trim().toUpperCase();
    if (!cleanCode) {
      throw new Error('Enter a demo invite code (HW-2026, MORNING7, or STEPS12).');
    }

    if (cleanCode === currentState.squad.inviteCode?.toUpperCase()) {
      throw new Error(`You are already a member of ${currentState.squad.name}.`);
    }

    const preset = DEMO_SQUAD_CATALOG[cleanCode];
    if (!preset) {
      throw new Error('Invalid demo code. Try HW-2026, MORNING7, or STEPS12.');
    }

    const userCreditToday = currentState.dailyLog.missionCredited ? 1 : 0;
    const otherMembers = preset.members
      .filter((m) => m.id !== currentState.user.id)
      .slice(0, MAX_SQUAD_MEMBERS - 1);

    const joinedMembers = [
      {
        id: currentState.user.id,
        name: currentState.user.name,
        role: 'Member',
        initials: currentState.user.initials,
        level: currentState.user.level,
        color: '#B7FF00',
        textColor: '#101800',
        weeklyDone: userCreditToday,
        status: currentState.dailyLog.missionCredited ? 'Mission done today' : 'Joined locally',
        isCurrentUser: true,
      },
      ...otherMembers,
    ];

    // Preserve user streak, personalHistory, unlocked badges, and dailyLog — zero duplicate credit!
    return {
      ...currentState,
      squad: {
        ...currentState.squad,
        id: preset.id,
        name: preset.name,
        inviteCode: cleanCode,
        description: preset.description,
        weeklyTarget: preset.weeklyTarget,
        weeklyContributions: preset.weeklyContributions + userCreditToday,
        trophyUnlockedWeekKey: null,
        members: joinedMembers,
      },
      activityFeed: [
        {
          id: `act-join-${Date.now()}`,
          type: 'squad',
          actor: currentState.user.name,
          text: `${currentState.user.name} joined ${preset.name} (local demo ${cleanCode}).`,
          timeLabel: 'Just now',
          simulated: true,
        },
        ...currentState.activityFeed,
      ].slice(0, 20),
    };
  },

  updateSquadSettings(currentState, { name, weeklyTarget }) {
    if (!isCurrentUserSquadOwner(currentState.squad)) {
      throw new Error('Only the Squad Lead can update squad settings.');
    }
    const cleanName = String(name || '').trim();
    if (cleanName.length < 2) {
      throw new Error('Squad name must be at least 2 characters.');
    }
    const safeTarget = clampSquadTarget(weeklyTarget, currentState.squad.members.length);
    const updatedSquad = {
      ...currentState.squad,
      name: cleanName.slice(0, 28),
      weeklyTarget: safeTarget,
    };

    // Changing weekly target cannot repeatedly award historical trophies
    const alreadyWonThisWeek = currentState.squad.trophyUnlockedWeekKey === currentState.squad.weekStartKey;
    const nowFull = calculateBatteryPercentage(updatedSquad.weeklyContributions, updatedSquad.weeklyTarget) >= 100;
    const updatedUser = { ...currentState.user };
    if (nowFull && !alreadyWonThisWeek) {
      updatedSquad.trophyUnlockedWeekKey = updatedSquad.weekStartKey;
      updatedUser.historicalWeeksWon = (updatedUser.historicalWeeksWon || 0) + 1;
    }
    updatedUser.unlockedBadgeIds = evaluateUnlockedBadges(updatedUser, updatedSquad);

    return {
      ...currentState,
      user: updatedUser,
      squad: updatedSquad,
    };
  },

  leaveSquad(currentState) {
    return {
      ...currentState,
      squad: {
        ...currentState.squad,
        id: 'squad-solo',
        name: 'Solo Mode',
        inviteCode: generateInviteCode('SOLO'),
        description: 'You left the previous demo squad. Create or join anytime.',
        weeklyTarget: 3,
        weeklyContributions: currentState.dailyLog.missionCredited ? 1 : 0,
        trophyUnlockedWeekKey: null,
        members: [
          {
            id: currentState.user.id,
            name: currentState.user.name,
            role: 'Squad Lead',
            initials: currentState.user.initials,
            level: currentState.user.level,
            color: '#B7FF00',
            textColor: '#101800',
            weeklyDone: currentState.dailyLog.missionCredited ? 1 : 0,
            status: 'Solo focus',
            isCurrentUser: true,
          },
        ],
      },
      activityFeed: [
        {
          id: `act-leave-${Date.now()}`,
          type: 'squad',
          actor: currentState.user.name,
          text: `${currentState.user.name} stepped out of the previous squad.`,
          timeLabel: 'Just now',
          simulated: false,
        },
        ...currentState.activityFeed,
      ].slice(0, 20),
    };
  },
};
