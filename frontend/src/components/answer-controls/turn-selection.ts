/**
 * What the browser has selected in a dialogue (dialogue-answering ui-design
 * §選到兩則): characters of one turn, something that crosses, or nothing. It
 * only reads the page; what is said about it is the caller's.
 */
import { offsetIn } from "./finger-selection";
import type { SpanRange, TextRange } from "./span-rules";
import { indexToPosition, positionToIndex, textLength } from "./text-positions";

/** A selection inside the text of one turn. */
export interface TurnRange extends SpanRange {
  /** Which turn it is, from 0. */
  segment: number;
  /** The words the browser had selected. */
  said: string;
}

/**
 * The selection: in one turn; `crossing`, when it has characters of two turns
 * or of an avatar, a name, a number or a reply; null for none that counts.
 */
export type TurnSelection = TurnRange | "crossing" | null;

/** The part of `range` that is in `element`; empty when there is none. */
function partIn(range: Range, element: Element): Range {
  const part = document.createRange();
  part.selectNodeContents(element);
  if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0)
    part.setStart(range.startContainer, range.startOffset);
  if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0)
    part.setEnd(range.endContainer, range.endOffset);
  return part;
}

/** How many characters that can be seen are selected in `element`; none where there is no element. */
function seenIn(range: Range, element: Element | null): number {
  return element === null ? 0 : partIn(range, element).toString().trim().length;
}

/** The row the selection begins in, or the first one when it begins above them. */
function firstRow(root: HTMLElement, range: Range): Element | null {
  const { startContainer: node, startOffset } = range;
  const at = node instanceof Element && node.matches("ol") ? node.children[startOffset] : node;
  const element = at instanceof Element ? at : (at?.parentElement ?? null);
  const row = element?.closest("li") ?? null;
  if (row !== null && root.contains(row)) return row;
  const first = root.querySelector("li");
  return first !== null && range.comparePoint(first, 0) === 0 ? first : null;
}

/** Whether characters below the dialogue are selected too, as when a drag is let go there. */
function goesOnBelow(root: HTMLElement, range: Range): boolean {
  if (root.contains(range.endContainer)) return false;
  const below = range.cloneRange();
  below.setStartAfter(root);
  return below.toString().trim() !== "";
}

/** What `range` has of the rows of `root`. */
function inRows(root: HTMLElement, range: Range): TurnSelection {
  let found: TurnRange | null = null;
  // Two rows tell already: with the second one, its number at least is selected.
  for (
    let row = firstRow(root, range);
    row !== null && range.comparePoint(row, 0) <= 0;
    row = row.nextElementSibling
  ) {
    const text = row.querySelector<HTMLElement>("[data-span-text]");
    const own = text === null ? null : partIn(range, text);
    const said = own?.toString() ?? "";
    const others = seenIn(range, row) - seenIn(range, text ?? row.querySelector("[data-empty]"));
    if (others > 0) return "crossing";
    if (text === null || own === null || said === "") continue;
    if (found !== null) return "crossing";
    const start = offsetIn(text, own.startContainer, own.startOffset);
    found = { segment: Number(text.dataset.segment), start, end: start + textLength(said), said };
  }
  return found;
}

/** The browser's selection in the dialogue drawn in `root`. */
export function turnSelectionIn(root: HTMLElement): TurnSelection {
  const selection = window.getSelection();
  if (selection === null || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  const found = inRows(root, range);
  return found !== null && goesOnBelow(root, range) ? "crossing" : found;
}

/**
 * Where in `text` a selection is: at its place when the text says the same
 * there, else where it says that and nowhere else. Null when it does not say
 * it, or says it more than once: which one was meant cannot be told, and the
 * first is not taken for it (04-02 §對話串資料的整合預覽 第 8 條). A page that the
 * browser has translated shows other words than the text has.
 */
export function placeIn(
  text: string,
  { start, end, said }: TextRange & { said: string },
): TextRange | null {
  if (text.slice(positionToIndex(text, start), positionToIndex(text, end)) === said)
    return { start, end };
  const index = text.indexOf(said);
  if (said === "" || index < 0 || text.includes(said, index + 1)) return null;
  const from = indexToPosition(text, index);
  return { start: from, end: from + textLength(said) };
}
