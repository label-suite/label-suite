import { useEffect, useRef, type RefObject } from "react";

/**
 * Moves focus to the page's main title when the page turns locked while it is
 * on screen (ui-design §畫面狀態 從「可編輯」變成鎖住): the button the person
 * pressed is gone, and focus must not stay on an element that no longer exists.
 * A page that opens locked, or stays locked, takes no focus.
 *
 * @param locked Whether the page is locked now, or null while it has no profile to judge by.
 * @param heading The page's h1.
 */
export function useFocusHeadingWhenLocked(
  locked: boolean | null,
  heading: RefObject<HTMLHeadingElement | null>,
): void {
  const wasLocked = useRef<boolean | null>(null);

  useEffect(() => {
    if (locked === true && wasLocked.current === false) heading.current?.focus();
    if (locked !== null) wasLocked.current = locked;
  }, [locked, heading]);
}
