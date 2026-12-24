import { useRef, type MouseEvent, type RefObject } from "react";

import { offsetIn } from "./finger-selection";
import type { TextRange } from "./span-rules";
import { textLength } from "./text-positions";

/** What a released mouse button may have selected. */
export interface MouseTakes<Place> {
  /** The whole text under the mouse, and drops the browser's selection; null for none. */
  whole: () => Place | null;
  /** What was dragged over or clicked twice; null for nothing that counts. */
  dragged: () => Place | null;
}

/**
 * Three clicks take the whole text (dialogue-answering design D7): the
 * browser's own selection stops at a line break, or ends at the start of what
 * comes after the text. The second click already took a word, which the third
 * replaces, and `onSelect` is told so with `again`.
 *
 * @returns Takes the clicks of one `mouseup` and what they may have selected.
 */
export function useClicks<Place>(onSelect: (place: Place, again?: boolean) => void) {
  const wordTaken = useRef(false);
  return (clicks: number, { whole, dragged }: MouseTakes<Place>) => {
    const replaces = wordTaken.current;
    wordTaken.current = false;
    if (clicks >= 3) {
      const place = whole();
      if (place === null || clicks > 3) return;
      if (replaces) onSelect(place, true);
      else onSelect(place);
      return;
    }
    const place = dragged();
    if (place === null) return;
    wordTaken.current = clicks === 2;
    onSelect(place);
  };
}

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
 * Selecting in one text with the mouse: a released drag is the browser's
 * selection inside the text.
 *
 * @returns The element's `mouseup` handler.
 */
export function useMouseSelection({ text, element, onSelect, drop }: MouseSelectionInput) {
  const clicked = useClicks<TextRange>((range, again) => {
    if (again === true) onSelect?.(range, true);
    else onSelect?.(range);
  });
  return ({ detail }: MouseEvent) => {
    const container = element.current;
    const selection = window.getSelection();
    if (onSelect === undefined || container === null || selection === null) return;
    const clear = () => {
      selection.removeAllRanges();
      drop();
    };
    clicked(detail, {
      whole: () => {
        clear();
        const end = textLength(text);
        return end === 0 ? null : { start: 0, end };
      },
      dragged: () => {
        if (selection.rangeCount === 0 || selection.isCollapsed) return null;
        const range = selection.getRangeAt(0);
        if (!container.contains(range.startContainer) || !container.contains(range.endContainer))
          return null;
        const start = offsetIn(container, range.startContainer, range.startOffset);
        const end = offsetIn(container, range.endContainer, range.endOffset);
        clear();
        return end > start ? { start, end } : null;
      },
    });
  };
}
