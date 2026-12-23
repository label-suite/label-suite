/**
 * How long an item was looked at (spec 04-02 §耗時; annotation-submission
 * system-design §時間): the time its page was visible and had the focus, added
 * up. Two moments are never subtracted from each other to get it. The annotator
 * must not learn the number, so it goes into the request and nowhere else: not
 * onto the page, into the address or into the console.
 */
import { useEffect } from "react";

/** The two times that go with every write. */
export interface LeadTime {
  /** When the item was first seen in this opening, in the platform's time. */
  startedAt: string;
  /** For how long, in whole milliseconds; null when that is not known. */
  leadTimeMs: number | null;
}

/** When the platform gave the item. */
export interface ReadAt {
  /** The platform's time in the answer to the reading. */
  timestamp: string;
  /** The computer's time when it came, as `Date.now()` gives it. */
  receivedAt: number;
}

/** The clock of one opening of an item. It outlives the page as long as the answer does. */
export interface LeadClock {
  /** The item is looked at; nothing changes when it was already. */
  run: () => void;
  /** It is not looked at any more. */
  pause: () => void;
  /** What to send now; the start is the same every time. */
  read: () => LeadTime;
}

/** A clock for an item that is opened now; it stands still until it is told to run. */
export function leadClock({ timestamp, receivedAt }: ReadAt): LeadClock {
  const apart = receivedAt - Date.parse(timestamp);
  // An answer is never held back for a time that cannot be read.
  const computerAhead = Number.isFinite(apart) ? apart : 0;
  let startedAt: string | null = null;
  let runningSince: number | null = null;
  // Null until it ran; not a number from the moment on when the computer's clock went wrong.
  let total: number | null = null;

  const firstSeen = () => (startedAt ??= new Date(Date.now() - computerAhead).toISOString());
  const addUp = () => {
    if (runningSince === null) return;
    const now = performance.now();
    const passed = now - runningSince;
    total = (total ?? 0) + (passed >= 0 ? passed : Number.NaN);
    runningSince = now;
  };
  return {
    run: () => {
      if (runningSince !== null) return;
      firstSeen();
      total ??= 0;
      runningSince = performance.now();
    },
    pause: () => {
      addUp();
      runningSince = null;
    },
    read: () => {
      addUp();
      return {
        startedAt: firstSeen(),
        leadTimeMs: total !== null && Number.isFinite(total) ? Math.round(total) : null,
      };
    },
  };
}

/**
 * Runs `clock` while the calling page is visible and its window has the focus.
 *
 * @param clock The clock of the item on the page; null while there is none.
 */
export function useLeadTime(clock: LeadClock | null): void {
  useEffect(() => {
    if (clock === null) return;
    let focused = document.hasFocus();
    const follow = () => {
      if (focused && document.visibilityState === "visible") clock.run();
      else clock.pause();
    };
    const onFocus = () => {
      focused = true;
      follow();
    };
    const onBlur = () => {
      focused = false;
      follow();
    };
    follow();
    document.addEventListener("visibilitychange", follow);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("visibilitychange", follow);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      clock.pause();
    };
  }, [clock]);
}
