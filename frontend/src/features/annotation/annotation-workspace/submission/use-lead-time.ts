/**
 * How long an item was looked at (spec 04-02 §耗時; annotation-submission
 * system-design §時間): the time its page was visible and had the focus, added
 * up from one heartbeat to the next. Where the browser's steady clock runs on
 * while the computer sleeps, the heartbeat does not, so a long gap between two
 * of them is no time he looked at it. The computer's date is never asked: it
 * may be wrong and somebody may set it. The annotator
 * must not learn the number, so it goes into the request and nowhere else: not
 * onto the page, into the address or into the console.
 */
import { useEffect } from "react";

/** How often a running clock adds up, in milliseconds. */
const HEARTBEAT_MS = 1000;
/** The longest time between two heartbeats that counts: a slow computer is late, a sleeping one silent. */
const LONGEST_GAP_MS = 5000;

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
  /** When it came, as `performance.now()` gives it at that moment. */
  receivedAt: number;
}

/** The clock of one opening of an item. It outlives the page as long as the answer does. */
export interface LeadClock {
  /** The item is looked at. Called again while it is, it is the heartbeat. */
  run: () => void;
  /** It is not looked at any more. */
  pause: () => void;
  /** What to send now; the start is the same every time. */
  read: () => LeadTime;
}

/** A clock for an item that is opened now; it stands still until it is told to run. */
export function leadClock({ timestamp, receivedAt }: ReadAt): LeadClock {
  const platformThen = Date.parse(timestamp);
  let startedAt: string | null = null;
  let lastBeat: number | null = null;
  // Null until it ran; not a number from the moment on when the computer's clock went wrong.
  let total: number | null = null;

  const firstSeen = () => {
    const seen = new Date(platformThen + (performance.now() - receivedAt));
    // An answer is never held back for a time that cannot be read.
    return (startedAt ??= (Number.isNaN(seen.getTime()) ? new Date() : seen).toISOString());
  };
  const beat = () => {
    if (lastBeat === null) return;
    const now = performance.now();
    const passed = now - lastBeat;
    // Written so that a clock that is not a number is not taken for a gap.
    if (!(passed > LONGEST_GAP_MS)) {
      total = (total ?? 0) + (passed >= 0 ? passed : Number.NaN);
    }
    lastBeat = now;
  };
  return {
    run: () => {
      firstSeen();
      total ??= 0;
      beat();
      lastBeat ??= performance.now();
    },
    pause: () => {
      beat();
      lastBeat = null;
    },
    read: () => {
      beat();
      return {
        startedAt: firstSeen(),
        leadTimeMs: total !== null && Number.isFinite(total) ? Math.round(total) : null,
      };
    },
  };
}

/** The focus is, or was when he left the window, inside a frame of the page, such as a PDF's. */
function isInFrame(): boolean {
  return document.activeElement instanceof HTMLIFrameElement;
}

/**
 * Runs `clock` while the calling page is visible and its window has the focus.
 *
 * A PDF of the instructions is a frame of the page: the page hears a blur when
 * the focus goes in there, though he is still here, and hears nothing when he
 * leaves the window from there or comes back. So the document is asked, at
 * every heartbeat, and also while the clock stands still with the focus inside
 * (annotation-workspace-instructions design D12).
 *
 * @param clock The clock of the item on the page; null while there is none.
 */
export function useLeadTime(clock: LeadClock | null): void {
  useEffect(() => {
    if (clock === null) return;
    let heartbeat: number | undefined;
    const stop = () => {
      window.clearInterval(heartbeat);
      heartbeat = undefined;
      clock.pause();
    };
    const follow = () => {
      const isVisible = document.visibilityState === "visible";
      const isLookedAt = isVisible && document.hasFocus();
      if (!isLookedAt && !(isVisible && isInFrame())) {
        stop();
        return;
      }
      if (isLookedAt) clock.run();
      else clock.pause();
      heartbeat ??= window.setInterval(follow, HEARTBEAT_MS);
    };
    follow();
    document.addEventListener("visibilitychange", follow);
    window.addEventListener("focus", follow);
    window.addEventListener("blur", follow);
    return () => {
      document.removeEventListener("visibilitychange", follow);
      window.removeEventListener("focus", follow);
      window.removeEventListener("blur", follow);
      stop();
    };
  }, [clock]);
}
