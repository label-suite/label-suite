import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

import { useRequestListFocus, useRestoreListFocus } from "@/lib/list-focus";

import { LIST_FOCUS_KEY } from "./list-focus-key";
import { isRetryTarget } from "./pagination-focus";

/** What an error with a retry button needs for its focus. */
export interface RetryFocus {
  /** Goes on the retry button. */
  ref: RefObject<HTMLButtonElement | null>;
  /** Asks for the focus to go to `target` once the retry has worked, and stay on the button if it has not. */
  ask: () => void;
}

/**
 * The focus of a retry (ui-design §響應式與 a11y 焦點): the retry asks for `target`, which the part
 * that comes back with the data takes; when the read fails again the new error takes it
 * itself and the focus stays on 「重試」, though the error was taken down and put up again.
 *
 * @param target Where the focus goes when the retry works.
 * @param retrying A retry is under way: the button is busy and the request waits.
 */
export function useRetryFocus(target: string, retrying: boolean): RetryFocus {
  const ref = useRef<HTMLButtonElement>(null);
  const request = useRequestListFocus(LIST_FOCUS_KEY);
  const find = useCallback(() => ref.current, []);
  // Asked, and the retry has not been seen to start yet: the button must not take its own request.
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (asked && retrying) setAsked(false);
  }, [asked, retrying]);
  useRestoreListFocus({
    key: LIST_FOCUS_KEY,
    accepts: isRetryTarget,
    find,
    ready: !retrying && !asked,
  });
  const ask = useCallback(() => {
    setAsked(true);
    request(target, { stay: true });
  }, [request, target]);
  return { ref, ask };
}
