import { useRef, type MouseEvent, type RefObject } from "react";

import { offsetIn } from "./finger-selection";
import type { TextRange } from "./span-rules";
import { textLength } from "./text-positions";

/** What {@link useMouseSelection} works on. */
export interface MouseSelectionInput {
  /** The text. */
  text: string;
  /** The element that shows it. */
  element: RefObject<HTMLElement | null>;
  /**
   * The mouse was released on a non-empty range of the text; `again` when a third
   * click took the whole text in place of the word of the second. Absent, the
   * selection is the browser's own.
   */
  onSelect?: (range: TextRange, again?: boolean) => void;
  /** Drops what the keyboard was selecting. */
  drop: () => void;
}

/**
 * Selecting with the mouse: a released drag is the browser's selection inside
 * the text. Three clicks take the whole text (dialogue-answering design D7):
 * the browser's own selection stops at a line break, or ends at the start of
 * what comes after the text. The second click already took a word, which the
 * third replaces.
 *
 * @returns The element's `mouseup` handler.
 */
export function useMouseSelection({ text, element, onSelect, drop }: MouseSelectionInput) {
  const wordTaken = useRef(false);
  return ({ detail: clicks }: MouseEvent) => {
    const container = element.current;
    const selection = window.getSelection();
    if (onSelect === undefined || container === null || selection === null) return;
    const replaces = wordTaken.current;
    wordTaken.current = false;
    if (clicks >= 3) {
      selection.removeAllRanges();
      drop();
      const whole = { start: 0, end: textLength(text) };
      if (clicks > 3 || whole.end === 0) return;
      if (replaces) onSelect(whole, true);
      else onSelect(whole);
      return;
    }
    if (selection.rangeCount === 0 || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    if (!container.contains(range.startContainer) || !container.contains(range.endContainer))
      return;
    const start = offsetIn(container, range.startContainer, range.startOffset);
    const end = offsetIn(container, range.endContainer, range.endOffset);
    selection.removeAllRanges();
    drop();
    if (end <= start) return;
    wordTaken.current = clicks === 2;
    onSelect({ start, end });
  };
}
