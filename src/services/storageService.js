/**
 * Browser storage layer with strict Demo vs Live key isolation.
 *
 * Clearing Demo Mode data NEVER touches the experience mode selection
 * or any live Firebase Auth / Firestore records.
 */

const DEMO_STORAGE_KEY = 'reptribe_phase1_state_v1';
const MODE_STORAGE_KEY = 'reptribe_experience_mode_v1';
const PENDING_INVITE_STORAGE_KEY = 'reptribe_pending_invite_v1';

function isValidPersistedState(parsed) {
  if (!parsed || typeof parsed !== 'object') return false;
  if (parsed.schemaVersion !== 1) return false;
  if (!parsed.user || typeof parsed.user !== 'object' || typeof parsed.user.id !== 'string') return false;
  if (!parsed.squad || typeof parsed.squad !== 'object' || !Array.isArray(parsed.squad.members) || parsed.squad.members.length === 0) return false;
  if (!parsed.dailyLog || typeof parsed.dailyLog !== 'object' || typeof parsed.dailyLog.dateKey !== 'string') return false;
  if (!parsed.currentMission || typeof parsed.currentMission !== 'object' || !Array.isArray(parsed.currentMission.steps) || parsed.currentMission.steps.length === 0) return false;
  if (!parsed.preferences || typeof parsed.preferences !== 'object') return false;
  if (!Array.isArray(parsed.activityFeed) || !Array.isArray(parsed.notifications)) return false;
  if (!parsed.personalHistory || typeof parsed.personalHistory !== 'object') return false;
  if (!parsed.weeklyRecap || typeof parsed.weeklyRecap !== 'object') return false;
  return true;
}

export function loadPersistedState() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(DEMO_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!isValidPersistedState(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function savePersistedState(state) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function clearPersistedState() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.removeItem(DEMO_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

export function loadExperienceMode() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'demo';
    const raw = window.localStorage.getItem(MODE_STORAGE_KEY);
    return raw === 'live' ? 'live' : 'demo';
  } catch {
    return 'demo';
  }
}

export function saveExperienceMode(mode) {
  const safeMode = mode === 'live' ? 'live' : 'demo';
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(MODE_STORAGE_KEY, safeMode);
    return true;
  } catch {
    return false;
  }
}

export function savePendingInviteCode(code) {
  const clean = String(code ?? '').trim().toUpperCase();
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return false;
    if (!clean) {
      window.sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
      return true;
    }
    window.sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, clean);
    return true;
  } catch {
    return false;
  }
}

export function loadPendingInviteCode() {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY);
    return raw ? raw.trim().toUpperCase() : null;
  } catch {
    return null;
  }
}

export function clearPendingInviteCode() {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return false;
    window.sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
