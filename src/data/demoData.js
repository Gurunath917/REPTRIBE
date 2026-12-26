import { getKolkataDateKey, getWeekDays, getWeekStartKey, shiftDateKey } from '../utils/dateUtils';
import { DEFAULT_TODAY_MISSION } from './exerciseLibrary';

export const DEMO_USER_ID = 'member-arya';

export function createInitialDemoState(now = new Date()) {
  const todayKey = getKolkataDateKey(now);
  const weekStartKey = getWeekStartKey(todayKey);
  const weekDays = getWeekDays(weekStartKey);

  // Mark earlier days in the current week as active so the user sees a warm, lived-in Demo Squad
  const pastKeysInWeek = weekDays
    .map((d) => d.key)
    .filter((key) => key < todayKey);

  const initialPersonalHistory = {};
  const recentContributionKeys = pastKeysInWeek.length > 0
    ? pastKeysInWeek.slice(-2)
    : [shiftDateKey(todayKey, -1), shiftDateKey(todayKey, -2)];

  // Ensure at most 2 completed days in this week before today so streak feels realistic
  recentContributionKeys.forEach((key) => {
    initialPersonalHistory[key] = 'completed';
  });

  // Also include a rest day marker if earlier day exists in week
  const earlierKey = pastKeysInWeek.length >= 3 ? pastKeysInWeek[0] : null;
  if (earlierKey && !initialPersonalHistory[earlierKey]) {
    initialPersonalHistory[earlierKey] = 'rest';
  }

  return {
    schemaVersion: 1,
    isDemoMode: true,
    user: {
      id: DEMO_USER_ID,
      name: 'Arya',
      initials: 'AR',
      avatarColor: '#B7FF00',
      avatarTextColor: '#101800',
      level: 'Beginner',
      personalStreak: 4,
      totalCompletedMissions: 11,
      totalSquadContributions: 11,
      pulsesSent: 3,
      pulsesReceived: 4,
      comebacks: 1,
      lastActiveDateKey: pastKeysInWeek[pastKeysInWeek.length - 1] || shiftDateKey(todayKey, -1),
      unlockedBadgeIds: ['first-step', 'first-pulse', 'comeback-champion'],
      historicalWeeksWon: 1,
    },
    squad: {
      id: 'squad-hostel-warriors',
      name: 'Hostel Warriors',
      inviteCode: 'HW-2026',
      description: 'Demo Squad · Late-night hostel friends keeping it light.',
      weeklyTarget: 12,
      // 9/12 charged by default so finishing today's mission jumps clearly to 10/12 (83%)
      weeklyContributions: 9,
      weekStartKey,
      members: [
        {
          id: DEMO_USER_ID,
          name: 'Arya',
          role: 'You',
          initials: 'AR',
          level: 'Beginner',
          color: '#B7FF00',
          textColor: '#101800',
          weeklyDone: 2,
          status: 'Ready today',
          isCurrentUser: true,
        },
        {
          id: 'member-riya',
          name: 'Riya',
          role: 'Squad Lead',
          initials: 'RI',
          level: 'Intermediate',
          color: '#233325',
          textColor: '#D6F5A3',
          weeklyDone: 3,
          status: 'Completed 5m reset',
          isCurrentUser: false,
        },
        {
          id: 'member-kabir',
          name: 'Kabir',
          role: 'Member',
          initials: 'KA',
          level: 'Beginner',
          color: '#1E2C22',
          textColor: '#E1F0E2',
          weeklyDone: 2,
          status: 'Sent you a pulse',
          isCurrentUser: false,
        },
        {
          id: 'member-arjun',
          name: 'Arjun',
          role: 'Member',
          initials: 'AJ',
          level: 'Experienced',
          color: '#273422',
          textColor: '#D9FF73',
          weeklyDone: 2,
          status: 'Back after break',
          isCurrentUser: false,
        },
      ],
    },
    dailyLog: {
      dateKey: todayKey,
      missionCredited: false,
      restDayTaken: false,
      pulseSentToday: false,
      pulseRecipientId: null,
      creditedMissionTitle: null,
    },
    personalHistory: initialPersonalHistory,
    currentMission: DEFAULT_TODAY_MISSION,
    preferences: {
      durationMinutes: 5,
      energy: 'low',
      location: 'hostel',
      experience: 'beginner',
      hostelMode: true,
    },
    comebackDemoActive: false,
    incomingPulse: {
      id: 'pulse-demo-kabir-1',
      fromMemberId: 'member-kabir',
      fromName: 'Kabir',
      note: 'Two quiet minutes counts. Keeping the battery glowing with you!',
      createdAtLabel: '18 min ago',
      acknowledged: false,
      simulated: true,
    },
    activityFeed: [
      {
        id: 'act-1',
        type: 'mission',
        actor: 'Riya',
        text: 'Riya completed a 5-minute mission.',
        timeLabel: '12m ago',
        simulated: true,
      },
      {
        id: 'act-2',
        type: 'pulse',
        actor: 'Kabir',
        text: 'Kabir passed you a pulse.',
        timeLabel: '18m ago',
        simulated: true,
      },
      {
        id: 'act-3',
        type: 'badge',
        actor: 'Arjun',
        text: 'Arjun unlocked a comeback badge.',
        timeLabel: '2h ago',
        simulated: true,
      },
    ],
    notifications: [
      {
        id: 'notif-pulse-kabir',
        kind: 'pulse',
        title: 'Pulse from Kabir',
        body: '“Two quiet minutes counts. Keeping the battery glowing with you!”',
        timeLabel: '18m ago',
        read: false,
        simulated: true,
      },
      {
        id: 'notif-squad-battery',
        kind: 'squad',
        title: 'Hostel Warriors at 75%',
        body: '3 more missions unlock this week’s trophy for everyone.',
        timeLabel: '1h ago',
        read: false,
        simulated: true,
      },
      {
        id: 'notif-badge-arjun',
        kind: 'badge',
        title: 'Arjun made a comeback',
        body: 'Cheer on Arjun’s return with no pressure.',
        timeLabel: '2h ago',
        read: true,
        simulated: true,
      },
    ],
    weeklyRecap: {
      weekLabel: `${weekDays[0].shortLabel} – ${weekDays[6].shortLabel}`,
      highlightText: 'You kept showing up through gentle hostel sessions and encouraged your squad.',
      topMoment: 'Unlocked Comeback Champion after returning calmly.',
    },
  };
}
