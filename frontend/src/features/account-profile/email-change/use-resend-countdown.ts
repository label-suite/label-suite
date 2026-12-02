/**
 * The resend cooldown as a per-second countdown (ui-design.md §狀態管理 逐秒倒數;
 * design decision 13). The backend's remaining seconds are the source: the
 * profile's `pendingEmailChange.resendAvailableInSeconds` whenever a newer
 * read arrives, and the seconds a submit or a resend answered with through
 * {@link ResendCountdown.start}. The countdown runs against a deadline, so a
 * throttled background tab does not slow it down; it is only for display,
 * because the backend refuses an early resend anyway.
 */
import { useCallback, useEffect, useState } from "react";

import type { PendingEmailChangeData } from "@/api/generated/label-suite.schemas";

/** How often the shown number is brought up to date, in milliseconds. */
const TICK_MS = 1000;

/** What the countdown shows and how to restart it. */
export interface ResendCountdown {
  /** Whole seconds until a resend is allowed; 0 when it is. */
  seconds: number;
  /** Restarts the countdown from `seconds` (a submit or resend answer). */
  start: (seconds: number) => void;
}

/** Whole seconds left until `deadline` (a `Date.now()` value), never below 0. */
function secondsUntil(deadline: number): number {
  return Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
}

/**
 * Counts the resend cooldown down.
 *
 * @param pending The profile's pending Email change; a new value restarts the
 *   countdown from its seconds, and none sets it to 0.
 */
export function useResendCountdown(
  pending: PendingEmailChangeData | null | undefined,
): ResendCountdown {
  const fromProfile = pending?.resendAvailableInSeconds ?? 0;
  const [deadline, setDeadline] = useState(() => Date.now() + fromProfile * 1000);
  const [seconds, setSeconds] = useState(fromProfile);

  const start = useCallback((from: number) => {
    setDeadline(Date.now() + from * 1000);
    setSeconds(Math.max(0, from));
  }, []);

  useEffect(() => {
    start(fromProfile);
    // A newer read of the profile is a new object even when the seconds repeat.
  }, [pending, fromProfile, start]);

  useEffect(() => {
    if (secondsUntil(deadline) === 0) return undefined;
    const timer = window.setInterval(() => {
      const left = secondsUntil(deadline);
      setSeconds(left);
      if (left === 0) window.clearInterval(timer);
    }, TICK_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [deadline]);

  return { seconds, start };
}
