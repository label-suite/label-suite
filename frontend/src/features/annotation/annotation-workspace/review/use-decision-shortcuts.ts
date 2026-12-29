/**
 * 「A」 and 「B」 (spec 04-02 §決策快捷鍵): one press decides on every output type
 * of the unit, and the same key again takes all of it back. They only work
 * where the unit can be decided on, and leave typing, other keys held down and
 * anything open on top of the page alone.
 */
import { useEffect, useRef } from "react";

import { OVERLAY, isComposing } from "../use-sample-shortcuts";
import { allAre, pressAll, type Decision } from "./review-decisions";
import { canDecide } from "./review-snapshot";
import { changeDecisions, getReview, isSendingReview } from "./unsaved-reviews";

const KEYS: Readonly<Record<string, Decision>> = { a: "accept", b: "bypass" };

/** Where a letter is typed, or picks something. */
const TYPING =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="listbox"], [role="combobox"], [role="menu"]';

/** The decision a press stands for, or null. A layout without Latin letters is read by the key's place. */
function readDecision(event: KeyboardEvent): Decision | null {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return null;
  const isLatin = /^[a-z]$/i.test(event.key);
  const letter = isLatin ? event.key.toLowerCase() : event.code.replace(/^Key/, "").toLowerCase();
  return KEYS[letter] ?? null;
}

/**
 * Registers the two keys while the page is mounted.
 *
 * @param key The unit on the page; null while none is drawn.
 * @param onDecided Told what is decided now: for all, or null for none.
 */
export function useDecisionShortcuts(
  key: string | null,
  onDecided: (decision: Decision | null) => void,
): void {
  const latest = useRef(onDecided);
  latest.current = onDecided;
  useEffect(() => {
    if (key === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || isComposing(event)) return;
      const decision = readDecision(event);
      if (decision === null) return;
      if (event.target instanceof Element && event.target.closest(TYPING) !== null) return;
      if (document.querySelector(OVERLAY) !== null) return;
      const review = getReview(key);
      if (review === null || !canDecide(review) || isSendingReview(key)) return;
      event.preventDefault();
      const outputs = review.outputTypes.map((output) => output.key);
      const isTakenBack = allAre(review.decisions, outputs, decision);
      changeDecisions(key, (now) => pressAll(now, outputs, decision));
      latest.current(isTakenBack ? null : decision);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [key]);
}
