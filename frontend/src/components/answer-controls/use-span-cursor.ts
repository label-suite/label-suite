import { useEffect, useState, type FocusEvent, type KeyboardEvent, type RefObject } from "react";

import type { TextRange } from "./span-rules";
import {
  type BoxOf,
  boxesIn,
  type Cursor,
  enterAt,
  isLeavingKey,
  type LeavingKey,
  leavesAt,
  moveCursor,
} from "./text-lines";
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
  /** The texts above and below it in a dialogue; absent for a text of its own. */
  among?: CursorAmong;
}

/** Where a text of a dialogue is entered from the one beside it. */
export interface CursorEntry {
  /** The key that brought the cursor there. */
  key: LeavingKey;
  /** What up and down aim at. */
  x: number;
}

/** What a text's cursor has to do with the texts above and below it. */
export interface CursorAmong {
  /** The cursor comes from the text beside, and with it the focus; null when it does not. */
  entry: CursorEntry | null;
  /** Up or down leaves the text; false when there is no other to go to. */
  onLeave: (entry: CursorEntry) => boolean;
  /** The text has the focus, by the keyboard or not; false, it has lost it. */
  onFocus: (focus: "keyboard" | "mouse" | false) => void;
}

const START: Cursor = { index: 0, upstream: false, x: null };

/**
 * A cursor in a text that is not edited (ui-design §不用滑鼠圈選): the arrows,
 * Home and End move it, with Shift they select, Enter takes the selection as
 * a released drag would and Esc drops it. Keys with Alt, Ctrl or Command are
 * the page's and the browser's. It shows while the keyboard is used.
 */
export function useSpanCursor(input: SpanCursorInput) {
  const { enabled, text, element, onSelect, among } = input;
  const entry = among?.entry ?? null;
  const [shown, setShown] = useState(false);
  const [cursor, setCursor] = useState(START);
  const [anchor, setAnchor] = useState(0);
  const from = Math.min(anchor, cursor.index);
  const to = Math.max(anchor, cursor.index);
  const selects = from < to;

  useEffect(() => {
    if (shown) element.current?.querySelector("[data-side]")?.scrollIntoView({ block: "nearest" });
  }, [shown, cursor, element]);

  useEffect(() => {
    if (entry !== null) element.current?.focus();
  }, [entry, element]);

  const show = (next: boolean) => {
    setShown(next);
    among?.onFocus(next ? "keyboard" : "mouse");
  };
  const taken = { start: indexToPosition(text, from), end: indexToPosition(text, to) };
  const drop = () => {
    setAnchor(cursor.index);
  };
  /** Up or down goes on to the text beside, where there is one. */
  const leaves = (boxes: BoxOf, key: string): boolean => {
    if (among === undefined || !isLeavingKey(key)) return false;
    const x = leavesAt(text, boxes, cursor, key);
    return x !== null && among.onLeave({ key, x });
  };
  const move = (key: string, extend: boolean): boolean => {
    if (element.current === null) return false;
    const boxes = boxesIn(element.current);
    if (!extend && leaves(boxes, key)) return true;
    let next = moveCursor(text, boxes, cursor, key);
    if (next === null) return false;
    // Without Shift, left and right go to the ends of what is selected.
    if (!extend && selects && key === "ArrowLeft") next = { ...START, index: from };
    if (!extend && selects && key === "ArrowRight") next = { ...START, index: to };
    if (!shown) show(true);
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
            if (entry !== null && element.current !== null) {
              const place = enterAt(text, boxesIn(element.current), entry.key, entry.x);
              setCursor(place);
              setAnchor(place.index);
            }
            show(entry !== null || event.target.matches(":focus-visible"));
          },
          onBlur: () => {
            setShown(false);
            among?.onFocus(false);
            drop();
          },
        }
      : {},
  };
}
