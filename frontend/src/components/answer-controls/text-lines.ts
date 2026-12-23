/**
 * Where a key takes the cursor of a text (ui-design §不用滑鼠圈選), the way a
 * read-only text box does it. Lines are the ones on the screen, so they are
 * read from where the browser drew the characters. Everything here is in
 * string indexes, always between two characters, never inside one.
 */

/** Where a character is drawn. */
export interface CharacterBox {
  /** Its left edge. */
  left: number;
  /** Its right edge. */
  right: number;
  /** Its upper edge. */
  top: number;
  /** Its lower edge. */
  bottom: number;
}

/** Where a character is drawn by its index; null where nothing is drawn, as without a layout. */
export type BoxOf = (index: number) => CharacterBox | null;

/** A place between two characters. */
export interface Cursor {
  /** The index of the character after it. */
  index: number;
  /** It stands after the character before it: the end of a wrapped line, whose next starts at the same index. */
  upstream: boolean;
  /** Where up and down aim at; null until one of them is pressed. */
  x: number | null;
}

function nextIndex(text: string, index: number): number {
  return index + ((text.codePointAt(index) ?? 0) > 0xffff ? 2 : 1);
}

function previousIndex(text: string, index: number): number {
  const pair = index >= 2 && (text.codePointAt(index - 2) ?? 0) > 0xffff;
  return index - (pair ? 2 : 1);
}

function sameLine(a: CharacterBox | null, b: CharacterBox | null): boolean {
  if (a === null || b === null) return true;
  const middle = (b.top + b.bottom) / 2;
  return a.top < middle && middle < a.bottom;
}

/** The character the cursor stands beside: the one after it, or the one before it at a line's end. */
export function besideOf(text: string, { index, upstream }: Omit<Cursor, "x">): number {
  return (upstream || index >= text.length) && index > 0 ? previousIndex(text, index) : index;
}

/** The first and the last character of the line `at` is in. */
function lineOf(text: string, box: BoxOf, at: number): { first: number; last: number } {
  const own = box(at);
  let first = at;
  while (first > 0 && text[first - 1] !== "\n") {
    const previous = previousIndex(text, first);
    if (!sameLine(own, box(previous))) break;
    first = previous;
  }
  let last = at;
  while (text[last] !== "\n") {
    const next = nextIndex(text, last);
    if (next >= text.length || !sameLine(own, box(next))) break;
    last = next;
  }
  return { first, last };
}

/** The place after `last`, or before it for a line break, which ends its line. */
function lineEnd(text: string, last: number): Omit<Cursor, "x"> {
  if (text[last] === "\n") return { index: last, upstream: false };
  const index = nextIndex(text, last);
  return { index, upstream: index < text.length };
}

/** The place in the line of `at` that is nearest to `x`. */
function nearestIn(text: string, box: BoxOf, at: number, x: number): Omit<Cursor, "x"> {
  const { first, last } = lineOf(text, box, at);
  let best: Omit<Cursor, "x"> = { index: first, upstream: false };
  let distance = Math.abs((box(first)?.left ?? x) - x);
  const offer = (place: Omit<Cursor, "x">, edge: number | undefined) => {
    if (edge === undefined || Math.abs(edge - x) >= distance) return;
    best = place;
    distance = Math.abs(edge - x);
  };
  for (let index = first; index < last;) {
    index = nextIndex(text, index);
    offer({ index, upstream: false }, box(index)?.left);
  }
  if (text[last] !== "\n") offer(lineEnd(text, last), box(last)?.right);
  return best;
}

function vertical(text: string, box: BoxOf, cursor: Cursor, direction: 1 | -1): Cursor {
  const beside = besideOf(text, cursor);
  const own = box(beside);
  const x = cursor.x ?? (beside < cursor.index ? own?.right : own?.left) ?? 0;
  const { first, last } = lineOf(text, box, beside);
  if (direction === -1) {
    if (first === 0) return { index: 0, upstream: false, x };
    return { ...nearestIn(text, box, previousIndex(text, first), x), x };
  }
  const next = nextIndex(text, last);
  if (next >= text.length) return { index: text.length, upstream: false, x };
  return { ...nearestIn(text, box, next, x), x };
}

/** Where `key` takes the cursor; null for a key that does not move it. */
export function moveCursor(text: string, box: BoxOf, cursor: Cursor, key: string): Cursor | null {
  const { index } = cursor;
  const place = (at: number): Cursor => ({ index: at, upstream: false, x: null });
  switch (key) {
    case "ArrowLeft":
      return place(index === 0 ? 0 : previousIndex(text, index));
    case "ArrowRight":
      return place(index >= text.length ? text.length : nextIndex(text, index));
    case "ArrowUp":
      return vertical(text, box, cursor, -1);
    case "ArrowDown":
      return vertical(text, box, cursor, 1);
    case "Home":
      return place(lineOf(text, box, besideOf(text, cursor)).first);
    case "End":
      return { ...lineEnd(text, lineOf(text, box, besideOf(text, cursor)).last), x: null };
    default:
      return null;
  }
}

/** Where the characters of the text in `container` are drawn. */
export function boxesIn(container: HTMLElement): BoxOf {
  const nodes: { node: Node; start: number }[] = [];
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let length = 0;
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    nodes.push({ node, start: length });
    length += node.nodeValue?.length ?? 0;
  }
  const range = document.createRange();
  return (index) => {
    let low = 0;
    let high = nodes.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if ((nodes[middle]?.start ?? 0) <= index) low = middle;
      else high = middle - 1;
    }
    const found = nodes[low];
    // jsdom draws nothing and has no such method.
    if (found === undefined || index >= length || !("getClientRects" in range)) return null;
    const text = found.node.nodeValue ?? "";
    range.setStart(found.node, index - found.start);
    range.setEnd(found.node, nextIndex(text, index - found.start));
    const rects = range.getClientRects();
    // Of a break or a hanging space there may be two; the last is on its line.
    return rects[rects.length - 1] ?? null;
  };
}
