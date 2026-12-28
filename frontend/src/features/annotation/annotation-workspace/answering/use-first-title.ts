import { useLayoutEffect, type RefObject } from "react";

/**
 * Hands the page the first title of the answers when the question has no card
 * of its own, because a control shows it.
 */
export function useFirstTitle(
  card: RefObject<HTMLElement | null>,
  titleRef: RefObject<HTMLHeadingElement | null> | undefined,
): void {
  useLayoutEffect(() => {
    if (titleRef === undefined || titleRef.current !== null) return;
    const first = card.current?.querySelector<HTMLHeadingElement>("h2, h3") ?? null;
    if (first === null) return;
    first.tabIndex = -1;
    titleRef.current = first;
    return () => {
      titleRef.current = null;
    };
  }, [card, titleRef]);
}
