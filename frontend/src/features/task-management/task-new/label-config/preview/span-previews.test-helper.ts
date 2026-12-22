/**
 * What the span previews' tests share: drags over a text, which select
 * characters [start, end) and release the mouse, and an item pair's record.
 */
import { fireEvent, screen, within } from "@testing-library/react";
import { expect } from "vitest";

import { plainClasses } from "@/test/plain-classes";

import { previewRecord } from "../label-config.test-helper";

/** An item pair: `premise` is 王小明睡著了 and `hypothesis` 小明今天住在台北. */
export const PAIR_RECORD = previewRecord(
  { premise: "王小明睡著了", hypothesis: "小明今天住在台北" },
  { premise: "input", hypothesis: "input" },
);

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
