/**
 * Room for what is fixed over the page (annotation-submission ui-design
 * §響應式與 a11y). The window scrolls, so what gets the focus, or is typed into
 * while a phone's keyboard takes half the screen, would come to lie under the
 * breadcrumb or under the row that saves. The browser leaves this room free
 * whenever it brings something into sight; the room goes with the element.
 */
import { useLayoutEffect, type RefObject } from "react";

/** How much of the line with 「上一筆」 stands under the breadcrumb at most, with its progress below. */
const NAVIGATION = 88;

/** Between what is brought into sight and the bar: the browser follows the cursor, not the field round it. */
const GAP = 24;

/**
 * How high over the screen's end the sentences about a selection in a dialogue
 * stand: 8px above the row (`selection-tray.tsx`).
 */
const TRAY = "--selection-tray-bottom";

/** Which end of the screen, and how the element there is measured. */
const ENDS = {
  top: {
    property: "scroll-padding-top",
    measure: (bar: HTMLElement) =>
      bar.getBoundingClientRect().height + stop(bar, "top") + NAVIGATION,
  },
  bottom: {
    property: "scroll-padding-bottom",
    measure: (row: HTMLElement) => row.getBoundingClientRect().height + stop(row, "bottom") + GAP,
  },
} as const;

/** How far from the end of the screen a sticky element stops. */
function stop(element: HTMLElement, end: "top" | "bottom"): number {
  const value = Number.parseFloat(getComputedStyle(element)[end]);
  return Number.isFinite(value) ? value : 0;
}

/**
 * Keeps the room of a sticky element free at its end of the screen.
 *
 * @param ref The element that is always there at that end.
 * @param end Which end.
 */
export function useScrollRoom(ref: RefObject<HTMLElement | null>, end: keyof typeof ENDS): void {
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const { property, measure } = ENDS[end];
    const { style } = document.documentElement;
    const keep = () => {
      style.setProperty(property, `${String(Math.ceil(measure(element)))}px`);
      if (end === "top") return;
      const row = Math.ceil(element.getBoundingClientRect().height + stop(element, end));
      style.setProperty(TRAY, `calc(${String(row)}px + var(--space-sm))`);
    };
    keep();
    const observer = new ResizeObserver(keep);
    observer.observe(element);
    window.addEventListener("resize", keep);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", keep);
      style.removeProperty(property);
      if (end === "bottom") style.removeProperty(TRAY);
    };
  }, [ref, end]);
}
