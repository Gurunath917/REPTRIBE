/**
 * Shared Asia/Kolkata calendar clock hook.
 * Schedules a single timeout to the next IST midnight and re-evaluates on
 * window focus and document visibility changes (handles sleeping/background tabs).
 * Zero polling intervals and strict listener/timer cleanup.
 */

import { useCallback, useEffect, useState } from 'react';
import { getKolkataDateInfo } from '../utils/dateUtils';

const MAX_TIMEOUT_MS = 2_147_483_647;
const MIDNIGHT_SAFETY_BUFFER_MS = 250;

export function useKolkataClock() {
  const [clock, setClock] = useState(() => getKolkataDateInfo(Date.now()));

  const refreshClock = useCallback(() => {
    const next = getKolkataDateInfo(Date.now());
    setClock((prev) => {
      if (prev.todayKey === next.todayKey && prev.weekStartKey === next.weekStartKey) {
        return prev;
      }
      return next;
    });
    return next;
  }, []);

  useEffect(() => {
    const delay = Math.min(
      MAX_TIMEOUT_MS,
      Math.max(1_000, getKolkataDateInfo(Date.now()).msUntilNextMidnight + MIDNIGHT_SAFETY_BUFFER_MS)
    );

    const timerId = window.setTimeout(() => {
      refreshClock();
    }, delay);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshClock();
      }
    };

    const handleFocus = () => {
      refreshClock();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);

    return () => {
      window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, [clock.todayKey, clock.weekStartKey, refreshClock]);

  return {
    todayKey: clock.todayKey,
    weekStartKey: clock.weekStartKey,
    nowMs: clock.nowMs,
    nextMidnightMs: clock.nextMidnightMs,
    nextMondayMidnightMs: clock.nextMondayMidnightMs,
    refreshClock,
  };
}
