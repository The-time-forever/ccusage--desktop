import type { WindowResumedReason } from '../shared/types';

/** Collapse duplicate activation notifications from one show/restore burst. */
export const RESUME_DEDUPE_WINDOW_MS = 250;

export interface ResumeNotificationState {
  /** Timestamp of the last emitted activation notification; null = none/reset. */
  lastActivationAt: number | null;
}

export interface ResumeNotificationDecision {
  notify: boolean;
  state: ResumeNotificationState;
}

/**
 * Decide whether a window-resumed notification should be forwarded.
 *
 * - `system-resume` is always forwarded and resets the activation burst: it is
 *   never suppressed by a nearby show/restore, and it never suppresses a later
 *   independent show/restore event.
 * - `show` / `window-show` / `restore` are collapsed when they belong to the
 *   same short activation burst (e.g. restore -> window-show -> explicit show
 *   emitted by showMainWindow).
 */
export function decideResumeNotification(
  state: ResumeNotificationState,
  reason: WindowResumedReason,
  now: number,
  dedupeWindowMs: number = RESUME_DEDUPE_WINDOW_MS
): ResumeNotificationDecision {
  if (reason === 'system-resume') {
    return { notify: true, state: { lastActivationAt: null } };
  }

  if (state.lastActivationAt !== null) {
    const elapsed = now - state.lastActivationAt;
    if (elapsed >= 0 && elapsed < dedupeWindowMs) {
      return { notify: false, state };
    }
  }

  return { notify: true, state: { lastActivationAt: now } };
}
