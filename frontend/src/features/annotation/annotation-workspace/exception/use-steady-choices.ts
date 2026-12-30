/**
 * Keeps the four decisions where they are on the screen while the question
 * above them leaves or comes back and the answer controls under them open or
 * close (spec 04-02 §例外處置畫面的外殼 第 15 條; final-exceptions ui-design §中間).
 * It is done before the browser paints, without any motion, and never touches
 * the focus.
 */
import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";

/** Where the decisions were and are, with no room added at either end. */
export interface Measured {
  /** Their distance from the top of the window before. */
  before: number;
  /** The same now. */
  now: number;
  /** How far the page is scrolled now. */
  scrolled: number;
  /** How far it can be. */
  most: number;
}

/**
 * Where to scroll to, and what no scrolling can make up for: room above when the
 * page is at its top already, room below when it has become too short.
 */
export function steadied({ before, now, scrolled, most }: Measured): {
  to: number;
  above: number;
  below: number;
} {
  const wanted = scrolled + (now - before);
  return {
    to: Math.max(0, wanted),
    above: Math.max(0, -wanted),
    below: Math.max(0, wanted - most),
  };
}

/** What {@link useSteadyChoices} gives the middle column. */
export interface SteadyChoices {
  /** Goes on the element around the question and the card; the room is left in it. */
  area: RefObject<HTMLDivElement | null>;
  /** Goes on the group of the four decisions. */
  choices: RefObject<HTMLDivElement | null>;
  /** Called right before something is chosen. */
  hold: () => void;
}

/**
 * Wires the four decisions to the page's scrolling. The room that is left stays
 * until another exception takes the place of this one, which draws anew.
 *
 * @param chosen What is chosen; a change of it is what may move them.
 */
export function useSteadyChoices(chosen: unknown): SteadyChoices {
  const area = useRef<HTMLDivElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  const before = useRef<number | null>(null);
  const hold = useCallback(() => {
    before.current = choices.current?.getBoundingClientRect().top ?? null;
  }, []);
  useLayoutEffect(() => {
    const was = before.current;
    before.current = null;
    if (was === null || area.current === null || choices.current === null) return;
    const { style } = area.current;
    style.paddingTop = "";
    style.paddingBottom = "";
    const page = document.documentElement;
    const { to, above, below } = steadied({
      before: was,
      now: choices.current.getBoundingClientRect().top,
      scrolled: window.scrollY,
      most: page.scrollHeight - page.clientHeight,
    });
    if (above > 0) style.paddingTop = `${String(above)}px`;
    if (below > 0) style.paddingBottom = `${String(below)}px`;
    if (to !== window.scrollY) window.scrollTo({ top: to, behavior: "instant" });
  }, [chosen]);
  return { area, choices, hold };
}
