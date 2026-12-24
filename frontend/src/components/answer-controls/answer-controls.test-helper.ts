/**
 * What the span controls' tests share: how a title looks, the texts of an item
 * pair, and drags over a text, which select [start, end) of its string and
 * release the mouse.
 */
import { fireEvent, screen, within } from "@testing-library/react";
import { expect } from "vitest";

import { plainClasses } from "@/test/plain-classes";

/**
 * A preview title as the prototype draws it: dark, bold caption text on the
 * body line height (#1177; ui-design §標題). The pixels are measured in e2e.
 */
export function expectPreviewTitle(title: HTMLElement): void {
  expect(plainClasses(title, /^text-/)).toEqual([
    "text-(length:--text-caption)",
    "text-foreground",
  ]);
  expect(plainClasses(title, /^font-/)).toEqual(["font-bold"]);
  expect(plainClasses(title, /^leading-/)).toEqual(["leading-(--leading-body-zh)"]);
}

/** The gap class of the flex column `element` is a direct child of. */
export function gapAround(element: Element | null): string[] {
  const parent = element?.parentElement;
  if (parent == null) throw new Error("no parent");
  expect(parent).toHaveClass("flex", "flex-col");
  return plainClasses(parent, /^gap-/);
}

/** The selectable text of the block at `index`, from 0. */
export function pairText(index: number): HTMLElement {
  const text = screen.getAllByTestId("preview-segment")[index]?.querySelector("p");
  if (text === null || text === undefined) throw new Error(`no text ${String(index)}`);
  return text;
}

/** The three elements of the triple at `index`, each with its place. */
export function tripleEnds(index = 0): string[] {
  const row = screen.getAllByTestId("relation-triple-row")[index];
  if (row === undefined) throw new Error(`no triple ${String(index)}`);
  return within(row)
    .getAllByTestId("relation-triple-end")
    .map((end) => end.textContent);
}

/** The small titles above the texts, in order. */
export function itemTitles(): string[] {
  return screen.queryAllByTestId("preview-item-name").map((node) => node.textContent);
}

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

/** A finger comes down on `target`. */
export function fingerDown(target: Element): void {
  fireEvent.pointerDown(target, { pointerType: "touch" });
  fireEvent.touchStart(target, { touches: [{ identifier: 1, target }] });
}

/** The finger leaves the screen, or the browser takes the gesture over (`touchCancel`). */
export function fingerUp(target: Element, as: "touchEnd" | "touchCancel" = "touchEnd"): void {
  fireEvent[as](target, { touches: [] });
}

/** The browser's selection becomes [start, end) of `container`'s text, `fresh` for a new one. */
export function fingerSelects(
  container: HTMLElement,
  start: number,
  end: number,
  { fresh = false, to = container }: { fresh?: boolean; to?: HTMLElement } = {},
): void {
  if (fresh) fireEvent(container, new Event("selectstart", { bubbles: true }));
  const range = document.createRange();
  range.setStart(...point(container, start));
  range.setEnd(...point(to, end));
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  fireEvent(document, new Event("selectionchange"));
}

/** A long press selects [start, end) of `container` and the finger leaves. */
export function longPress(container: HTMLElement, start: number, end: number): void {
  fingerDown(container);
  fingerSelects(container, start, end, { fresh: true });
  fingerUp(container);
}

/** A finger taps `target`: outside the text the browser drops its selection before the click. */
export function fingerTap(target: Element, { keeps = false } = {}): void {
  fingerDown(target);
  fingerUp(target);
  if (!keeps) {
    window.getSelection()?.removeAllRanges();
    fireEvent(document, new Event("selectionchange"));
  }
  fireEvent.click(target);
}

/**
 * Three clicks in `text` as a browser plays them: the second selects the word
 * [start, end), the third a paragraph that ends at the start of whatever comes
 * after the text, where there is something.
 */
export function tripleClick(text: HTMLElement, start: number, end: number): void {
  fireEvent.mouseUp(text, { detail: 1 });
  const select = (from: [Node, number], to: [Node, number]) => {
    const range = document.createRange();
    range.setStart(...from);
    range.setEnd(...to);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  };
  select(point(text, start), point(text, end));
  fireEvent.mouseUp(text, { detail: 2 });
  const all = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let after: Node | null = null;
  for (let node = all.nextNode(); node !== null && after === null; node = all.nextNode()) {
    if (text.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) {
      if (!text.contains(node)) after = node;
    }
  }
  select(point(text, 0), after === null ? [text, text.childNodes.length] : [after, 0]);
  fireEvent.mouseUp(text, { detail: 3 });
}
