/**
 * Local calendar "today" that stays fresh while the app is left running in
 * the tray or across system sleep.
 *
 * Recomputed on:
 * - a timer scheduled for the next local midnight (rescheduled after firing),
 * - window focus / visibility becoming visible (date check only; an unchanged
 *   date returns the same string, keeping query keys stable so no fetch runs),
 * - the main-process `window:resumed` event (show/restore/system resume),
 * - explicit `recheckToday()` (used by manual refresh before any fetch).
 *
 * Focus/visibility only detects real local-day rollover; automatic data
 * refresh on tray/system resume lives in useCachedReport's `window.onResumed`
 * listener. When the date does change, new query keys trigger the fetch.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getTodayLocalDate, nextMidnightTimerDelay } from '@renderer/utils/date-range';

export interface UseLocalTodayResult {
  today: string;
  /** Re-read the local date now and return the fresh value. */
  recheckToday: () => string;
}

export function useLocalToday(): UseLocalTodayResult {
  const [today, setToday] = useState<string>(() => getTodayLocalDate());
  const todayRef = useRef(today);
  const timerRef = useRef<number | null>(null);

  const recheckToday = useCallback((): string => {
    const next = getTodayLocalDate();
    if (todayRef.current !== next) {
      todayRef.current = next;
      setToday(next);
    }
    return next;
  }, []);

  useEffect(() => {
    let disposed = false;

    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const scheduleMidnightCheck = () => {
      clearTimer();
      if (disposed) return;
      const delay = nextMidnightTimerDelay(new Date());
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        recheckToday();
        // Re-arm for the following local midnight (including DST/sleep drift).
        scheduleMidnightCheck();
      }, delay);
    };

    scheduleMidnightCheck();

    const handleFocus = () => {
      recheckToday();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') recheckToday();
    };
    const offResumed = window.electronAPI?.window?.onResumed?.(() => {
      recheckToday();
    });

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      disposed = true;
      clearTimer();
      offResumed?.();
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [recheckToday]);

  return { today, recheckToday };
}
