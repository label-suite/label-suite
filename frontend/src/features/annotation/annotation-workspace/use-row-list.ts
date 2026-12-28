/**
 * The scrolling and the keyboard of the left column's rows
 * (annotation-workspace-open ui-design §左欄, §響應式與 a11y). The current row
 * is brought into sight inside the list only, the page never moves with it;
 * rows added above do not push away what is being read.
 */
import { useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from "react";

import type { QueueEdge } from "./workspace-model";

/** How near to an end, in pixels, the list asks for the next page: about three rows. */
const NEAR_END = 200;

/** The rows as the list walks them. */
export interface ListedRows {
  /** What each row is known by, in order. */
  ids: readonly string[];
  /** Reads the page at that end, if there is one; asking twice reads it once. */
  reach: (edge: QueueEdge) => void;
}

/** What {@link useRowList} gives the list. */
export interface RowList {
  /** Goes on the box that scrolls. */
  listRef: RefObject<HTMLDivElement | null>;
  /** Registers the element of a row that takes the focus: a link or a button. */
  rowRef: (id: string) => (row: HTMLElement | null) => void;
  /** Moves the focus with the arrow keys, Home and End. */
  onKeyDown: (event: KeyboardEvent) => void;
  /** Asks for the page at an end the list is scrolled to. */
  onScroll: () => void;
}

/** Where the arrow keys lead from a row; null for any other key. */
function target(key: string, index: number, last: number): number | null {
  if (key === "ArrowDown") return Math.min(last, index + 1);
  if (key === "ArrowUp") return Math.max(0, index - 1);
  if (key === "Home") return 0;
  if (key === "End") return last;
  return null;
}

/** Scrolls the list, not the page, just far enough to show a row. */
function reveal(list: HTMLElement, link: HTMLElement): void {
  const top = link.offsetTop;
  const bottom = top + link.offsetHeight;
  if (top < list.scrollTop) list.scrollTop = top;
  else if (bottom > list.scrollTop + list.clientHeight) {
    list.scrollTop = bottom - list.clientHeight;
  }
}

/**
 * Keeps the rows in place, in sight and within reach of the keyboard.
 *
 * @param rows The rows on the screen.
 * @param current What the current row is known by.
 */
export function useRowList({ ids, reach }: ListedRows, current: string): RowList {
  const listRef = useRef<HTMLDivElement>(null);
  const links = useRef(new Map<string, HTMLElement>());
  // The first row as it was last drawn: what moves it moves everything below it.
  const first = useRef<{ id: string; top: number } | null>(null);
  const shown = useRef<string | null>(null);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (list === null) return;
    const before = first.current;
    const same = before === null ? undefined : links.current.get(before.id);
    if (before !== null && same !== undefined) list.scrollTop += same.offsetTop - before.top;
    const id = ids.at(0);
    const link = id === undefined ? undefined : links.current.get(id);
    first.current = id === undefined || link === undefined ? null : { id, top: link.offsetTop };
  });

  const placed = ids.includes(current);
  useLayoutEffect(() => {
    const list = listRef.current;
    const link = links.current.get(current);
    if (!placed || list === null || link === undefined || shown.current === current) return;
    shown.current = current;
    reveal(list, link);
    const active = document.activeElement;
    if (active !== link && active !== null && [...links.current.values()].some((l) => l === active))
      link.focus({ preventScroll: true });
  }, [current, placed]);

  const focusRow = (index: number) => {
    const id = ids.at(index);
    const link = id === undefined ? undefined : links.current.get(id);
    if (link === undefined || listRef.current === null) return;
    link.focus({ preventScroll: true });
    reveal(listRef.current, link);
    const edge: QueueEdge | null =
      index === ids.length - 1 ? "after" : index === 0 ? "before" : null;
    if (edge !== null) reach(edge);
  };

  return {
    listRef,
    rowRef: (id) => (row) => {
      if (row === null) links.current.delete(id);
      else links.current.set(id, row);
    },
    onKeyDown: (event) => {
      // With Alt an arrow moves to another item, wherever the focus is.
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const at = ids.findIndex((id) => links.current.get(id) === event.target);
      const to = at < 0 ? null : target(event.key, at, ids.length - 1);
      if (to === null) return;
      event.preventDefault();
      focusRow(to);
    },
    onScroll: () => {
      const list = listRef.current;
      if (list === null) return;
      if (list.scrollTop < NEAR_END) reach("before");
      if (list.scrollHeight - list.scrollTop - list.clientHeight < NEAR_END) reach("after");
    },
  };
}
