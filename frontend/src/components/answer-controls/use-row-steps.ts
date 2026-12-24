import { useEffect, useRef, useState } from "react";

/** How many rows are drawn at first, and again each time their end comes near. */
const STEP = 200;
/** How near, in pixels. */
const NEAR = "400px";

/** What tells a screen reader a row's place in the whole list. */
export interface RowPlace {
  /** Its number, from 1. */
  "aria-posinset": number;
  /** How many rows the list has. */
  "aria-setsize": number;
}

/** Which rows are drawn. */
interface Steps {
  /** How many rows there were when this was worked out. */
  count: number;
  /** The rows before this one are drawn, as far as the list was scrolled. */
  shown: number;
  /** The rows from this one on are drawn too: the ones added since the list was there. */
  added: number;
}

/** The steps once there are `count` rows. */
function stepsFor(count: number, steps: Steps): Steps {
  if (count === steps.count) return steps;
  // More than one at once is another list, such as a prefill that came back.
  if (count > steps.count + 1) return { count, shown: STEP, added: count };
  // Fewer rows move an added one up; one row too many drawn does no harm.
  const gone = Math.max(0, steps.count - count);
  return { count, shown: steps.shown, added: Math.max(0, steps.added - gone) };
}

/**
 * Draws a long list in steps (#778 review): thousands of rows at once take
 * seconds and most of the memory. The first {@link STEP} are drawn, the next
 * when their end comes near while scrolling, and always the ones added since.
 * Up to {@link STEP} rows everything is drawn and nothing is different.
 */
export function useRowSteps(count: number) {
  const [held, setSteps] = useState<Steps>({ count, shown: STEP, added: count });
  const steps = stepsFor(count, held);
  if (steps !== held) setSteps(steps);
  const end = useRef<HTMLLIElement>(null);
  const long = count > STEP;
  const shown = Math.min(steps.shown, count);
  const more = shown < Math.min(steps.added, count);

  useEffect(() => {
    if (!more || end.current === null || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting))
          setSteps((now) => ({ ...now, shown: now.shown + STEP }));
      },
      { rootMargin: NEAR, root: scrollerOf(end.current) },
    );
    observer.observe(end.current);
    return () => {
      observer.disconnect();
    };
  }, [more, shown]);

  const rows = Array.from({ length: shown }, (_, index) => index);
  for (let index = Math.max(shown, steps.added); index < count; index += 1) rows.push(index);
  return {
    /** The places of the rows to draw, in order. */
    rows,
    /** After which place the end to watch stands; null when every row is drawn. */
    endAfter: more ? shown - 1 : null,
    /** The end to watch. */
    end,
    /** A row's place, for a list so long that some may not be drawn. */
    placeOf: (index: number): RowPlace | undefined =>
      long ? { "aria-posinset": index + 1, "aria-setsize": count } : undefined,
  };
}

/** The element `row` is scrolled in, whose edge is what counts; null for the window. */
function scrollerOf(row: Element): Element | null {
  for (let at = row.parentElement; at !== null && at !== document.body; at = at.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  }
  return null;
}
