import { useEffect, useState, type FocusEvent, type KeyboardEvent, type RefObject } from "react";

import type { TextRange } from "./span-rules";
import { boxesIn, type Cursor, moveCursor } from "./text-lines";
import { indexToPosition } from "./text-positions";

/** What {@link useSpanCursor} works on. */
export interface SpanCursorInput {
  /** Whether the text can be selected with the keyboard. */
  enabled: boolean;
  /** The text. */
  text: string;
  /** The element that shows it. */
  element: RefObject<HTMLElement | null>;
  /** Enter was pressed on a selection, in characters. */
  onSelect: (range: TextRange) => void;
}

const START: Cursor = { index: 0, upstream: false, x: null };

/**
 * A cursor in a text that is not edited (ui-design §不用滑鼠圈選): the arrows,
 * Home and End move it, with Shift they select, Enter takes the selection as
 * a released drag would and Esc drops it. Keys with Alt, Ctrl or Command are
 * the page's and the browser's. It shows while the keyboard is used.
 */
export function useSpanCursor({ enabled, text, element, onSelect }: SpanCursorInput) {
  const [shown, setShown] = useState(false);
  const [cursor, setCursor] = useState(START);
  const [anchor, setAnchor] = useState(0);
  const from = Math.min(anchor, cursor.index);
  const to = Math.max(anchor, cursor.index);
  const selects = from < to;

  useEffect(() => {
    if (shown) element.current?.querySelector("[data-side]")?.scrollIntoView({ block: "nearest" });
  }, [shown, cursor, element]);

  const taken = { start: indexToPosition(text, from), end: indexToPosition(text, to) };
  const drop = () => {
    setAnchor(cursor.index);
  };
  const move = (key: string, extend: boolean): boolean => {
    if (element.current === null) return false;
    let next = moveCursor(text, boxesIn(element.current), cursor, key);
    if (next === null) return false;
    // Without Shift, left and right go to the ends of what is selected.
    if (!extend && selects && key === "ArrowLeft") next = { ...START, index: from };
    if (!extend && selects && key === "ArrowRight") next = { ...START, index: to };
    setShown(true);
    setCursor(next);
    if (!extend) setAnchor(next.index);
    return true;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (move(event.key, event.shiftKey)) {
      event.preventDefault();
      return;
    }
    if (!selects || (event.key !== "Enter" && event.key !== "Escape")) return;
    event.preventDefault();
    if (event.key === "Enter") onSelect(taken);
    drop();
  };

  return {
    /** The cursor while it shows. */
    cursor: enabled && shown ? cursor : null,
    /** What is selected and not taken yet, in characters. */
    selected: enabled && shown && selects ? taken : null,
    /** Drops the selection, as another way of selecting does. */
    drop,
    /** The element's handlers. */
    handlers: enabled
      ? {
          onKeyDown,
          onFocus: (event: FocusEvent) => {
            setShown(event.target.matches(":focus-visible"));
          },
          onBlur: () => {
            setShown(false);
            drop();
          },
        }
      : {},
  };
}
