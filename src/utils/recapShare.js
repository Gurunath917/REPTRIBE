/**
 * Pure weekly recap formatting and sharing helper (zero React / Firebase deps).
 * Privacy-safe: never includes UIDs, emails, invite codes, or private notes.
 */

/**
 * @param {object} [params]
 * @param {string} [params.mode]
 * @param {string} [params.weekLabel]
 * @param {string | null} [params.squadName]
 * @param {number} [params.weekCompleted]
 * @param {number} [params.weekTarget]
 * @param {number} [params.batteryPercentage]
 * @param {boolean} [params.trophyUnlocked]
 * @param {number} [params.currentStreak]
 * @param {number} [params.completedThisWeek]
 * @param {number} [params.restThisWeek]
 * @param {number} [params.badgesUnlockedCount]
 * @param {number} [params.totalBadges]
 */
export function buildWeeklyRecapShareData({
  mode = 'live',
  weekLabel = 'This Week',
  squadName = null,
  weekCompleted = 0,
  weekTarget = 0,
  batteryPercentage = 0,
  trophyUnlocked = false,
  currentStreak = 0,
  completedThisWeek = 0,
  restThisWeek = 0,
  badgesUnlockedCount = 0,
  totalBadges = 5,
} = {}) {
  const isDemo = mode === 'demo';
  const hasSquad = Boolean(squadName && Number(weekTarget) > 0);
  const safeCompleted = Math.max(0, Number(weekCompleted) || 0);
  const safeTarget = Math.max(0, Number(weekTarget) || 0);
  const safeBattery = Math.min(100, Math.max(0, Number(batteryPercentage) || 0));
  const safeStreak = Math.max(0, Number(currentStreak) || 0);
  const safeActiveDays = Math.max(0, Number(completedThisWeek) || 0);
  const safeRestDays = Math.max(0, Number(restThisWeek) || 0);
  const safeBadges = Math.max(0, Number(badgesUnlockedCount) || 0);
  const safeTotalBadges = Math.max(1, Number(totalBadges) || 5);

  const title = hasSquad
    ? `REPTRIBE Weekly Recap — ${squadName}`
    : 'REPTRIBE Weekly Recap';

  const summaryLines = hasSquad
    ? [
        `${squadName}: ${safeCompleted}/${safeTarget} squad missions (${safeBattery}%)${trophyUnlocked ? ' — Trophy unlocked!' : ''}`,
        `My week: ${safeActiveDays} active day${safeActiveDays === 1 ? '' : 's'} · ${safeRestDays} protected rest day${safeRestDays === 1 ? '' : 's'}`,
        `Personal streak: ${safeStreak} day${safeStreak === 1 ? '' : 's'} · Badges: ${safeBadges}/${safeTotalBadges}`,
      ]
    : [
        `Solo week: ${safeActiveDays} active day${safeActiveDays === 1 ? '' : 's'} · ${safeRestDays} protected rest day${safeRestDays === 1 ? '' : 's'}`,
        `Personal streak: ${safeStreak} day${safeStreak === 1 ? '' : 's'} · Badges: ${safeBadges}/${safeTotalBadges}`,
      ];

  const headerLine = isDemo
    ? `REPTRIBE Weekly Recap (Demo) · ${weekLabel}`
    : `REPTRIBE Weekly Recap · ${weekLabel}`;

  const shareText = [
    headerLine,
    '',
    ...summaryLines,
    '',
    'Different fitness levels. One shared goal.',
  ].join('\n');

  return {
    title,
    weekLabel,
    isDemo,
    isSolo: !hasSquad,
    hasSquad,
    squadName: hasSquad ? squadName : null,
    weekCompleted: safeCompleted,
    weekTarget: safeTarget,
    batteryPercentage: safeBattery,
    trophyUnlocked: Boolean(trophyUnlocked),
    currentStreak: safeStreak,
    completedThisWeek: safeActiveDays,
    restThisWeek: safeRestDays,
    badgesUnlockedCount: safeBadges,
    totalBadges: safeTotalBadges,
    summaryLines,
    shareText,
  };
}

/**
 * Shares recap text using the Web Share API when available, falling back
 * cleanly to Clipboard API and execCommand('copy'). Never throws on user cancel.
 * @param {object} [params]
 * @param {string} [params.title]
 * @param {string} [params.text]
 * @param {boolean} [params.preferClipboardOnly]
 * @param {Navigator | null} [params.nav]
 * @param {Document | null} [params.doc]
 */
export async function shareWeeklyRecapText({
  title = '',
  text = '',
  preferClipboardOnly = false,
  nav = typeof navigator !== 'undefined' ? navigator : null,
  doc = typeof document !== 'undefined' ? document : null,
} = {}) {
  const safeText = String(text || '').trim();
  if (!safeText) return { ok: false, method: 'unavailable' };

  if (!preferClipboardOnly && nav && typeof nav.share === 'function') {
    try {
      await nav.share({ title: title || 'REPTRIBE Weekly Recap', text: safeText });
      return { ok: true, method: 'share' };
    } catch (err) {
      if (err?.name === 'AbortError') {
        return { ok: false, method: 'cancelled' };
      }
      // Fall through to clipboard fallback when share is unsupported/blocked in iframe
    }
  }

  if (nav?.clipboard && typeof nav.clipboard.writeText === 'function') {
    try {
      await nav.clipboard.writeText(safeText);
      return { ok: true, method: 'clipboard' };
    } catch {
      // Fall through to execCommand fallback
    }
  }

  if (doc && typeof doc.createElement === 'function' && typeof doc.execCommand === 'function') {
    try {
      const textarea = doc.createElement('textarea');
      textarea.value = safeText;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      doc.body.appendChild(textarea);
      textarea.select();
      const copied = doc.execCommand('copy');
      doc.body.removeChild(textarea);
      if (copied) return { ok: true, method: 'fallback' };
    } catch {
      // Fall through to unavailable
    }
  }

  return { ok: false, method: 'unavailable' };
}
