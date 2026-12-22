/** Drags over a span preview's text: selects characters [start, end) and releases the mouse. */
import { fireEvent } from "@testing-library/react";

function point(container: HTMLElement, offset: number): [Node, number] {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let left = offset;
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0;
    if (left <= length) return [node, left];
    left -= length;
  }
  return [container, container.childNodes.length];
}

/** Selects [start, end) of `container`'s text and fires the mouseup a drag ends with. */
export function dragSelect(container: HTMLElement, start: number, end: number): void {
  const range = document.createRange();
  range.setStart(...point(container, start));
  range.setEnd(...point(container, end));
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  fireEvent.mouseUp(container);
}

/**
 * Drags from character `start` of `from` to character `end` of `to` and
 * releases the mouse on `to`, as a drag across two blocks does.
 */
export function dragAcross(from: HTMLElement, start: number, to: HTMLElement, end: number): void {
  const range = document.createRange();
  range.setStart(...point(from, start));
  range.setEnd(...point(to, end));
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  fireEvent.mouseUp(to);
}
