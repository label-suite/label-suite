import { useEffect, useRef, type RefObject } from "react";

/**
 * Moves focus to the returned ref's element once, right after mount, when
 * `enabled` is true (dashboard-shell design D9; app-shell-review-findings
 * design D6). The caller decides when: the dashboard moves focus only on a
 * retry, never on a first load, and the blocked screen on arrival. Turning
 * `enabled` on after mount does nothing, so a block that is already showing
 * never takes focus twice.
 *
 * @param enabled Whether this mount should take focus; read on mount only.
 * @returns A ref to attach to the element that should receive focus.
 */
export function useFocusOnMount<Element extends HTMLElement>(
  enabled: boolean,
): RefObject<Element | null> {
  const ref = useRef<Element>(null);
  const shouldFocus = useRef(enabled);

  useEffect(() => {
    if (shouldFocus.current) {
      ref.current?.focus();
    }
  }, []);

  return ref;
}
