export const TIMEZONE = 'Asia/Kolkata';

export const COLORS = {
  bg: '#050706',
  glow: '#101A10',
  cardStart: '#0E1410',
  cardEnd: '#151F16',
  lime: '#B7FF00',
  text: '#F4F7F2',
  muted: '#A4AEA5',
  buttonText: '#101800',
};

export const MISSION_DURATION_OPTIONS = [
  { value: 2, label: '2 min', subtitle: 'Quick reset' },
  { value: 5, label: '5 min', subtitle: 'Daily sweet spot' },
  { value: 10, label: '10 min', subtitle: 'Steady flow' },
  { value: 20, label: '20 min', subtitle: 'Full session' },
];

export const ENERGY_OPTIONS = [
  { value: 'low', label: 'Low', subtitle: 'Gentle & steady' },
  { value: 'normal', label: 'Normal', subtitle: 'Balanced pace' },
  { value: 'high', label: 'High', subtitle: 'Ready to push' },
];

export const LOCATION_OPTIONS = [
  { value: 'hostel', label: 'Hostel', subtitle: 'Small floor space' },
  { value: 'home', label: 'Home', subtitle: 'Room to stretch' },
  { value: 'gym', label: 'Gym', subtitle: 'Open mat & gear' },
  { value: 'outdoors', label: 'Outdoors', subtitle: 'Fresh air move' },
];

export const EXPERIENCE_OPTIONS = [
  { value: 'beginner', label: 'Beginner', subtitle: 'Simple & clear' },
  { value: 'intermediate', label: 'Intermediate', subtitle: 'Confident form' },
  { value: 'experienced', label: 'Experienced', subtitle: 'Stronger rhythm' },
];

export const BADGE_DEFINITIONS = [
  {
    id: 'first-step',
    title: 'First Step',
    description: 'Completed your first REPTRIBE mission.',
    ruleLabel: '1 mission completed',
  },
  {
    id: 'first-pulse',
    title: 'First Pulse',
    description: 'Passed encouragement to a squad friend.',
    ruleLabel: '1 pulse sent',
  },
  {
    id: 'seven-day-consistency',
    title: 'Seven-Day Consistency',
    description: 'Showed up for seven active or rest-protected days.',
    ruleLabel: '7-day streak',
  },
  {
    id: 'comeback-champion',
    title: 'Comeback Champion',
    description: 'Returned after a break with a small, gentle step.',
    ruleLabel: '1 comeback mission',
  },
  {
    id: 'squad-champion',
    title: 'Squad Champion',
    description: 'Helped your squad charge the weekly battery to 100%.',
    ruleLabel: 'Full weekly battery',
  },
];

export const MIN_SQUAD_MEMBERS = 2;
export const MAX_SQUAD_MEMBERS = 6;
