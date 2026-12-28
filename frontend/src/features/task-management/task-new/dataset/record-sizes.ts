/**
 * How large each record is in the file's own writing (spec 03-02 §上傳資料集
 * 第 8 條). The platform measures a record's bytes in the source file, and a
 * parsed record has lost its spaces and escapes, so the text is walked once
 * more: brackets and strings only, since it is known to parse.
 */
import type { SourcePath } from "./record-source";

/** The most bytes one UTF-16 unit takes in UTF-8. */
const BYTES_PER_UNIT = 3;

const [QUOTE, COMMA, OPEN_LIST, CLOSE_LIST, OPEN_OBJECT, CLOSE_OBJECT] = [
  0x22, 0x2c, 0x5b, 0x5d, 0x7b, 0x7d,
];

/** JSON's spaces, and the others a line may have around its value. */
function isSpace(code: number): boolean {
  return code <= 0x20 || code === 0xa0 || code === 0xfeff || (code >= 0x2000 && code <= 0x3000);
}

function skipSpaces(text: string, from: number): number {
  let at = from;
  while (at < text.length && isSpace(text.charCodeAt(at))) at += 1;
  return at;
}

/** True when the quote at `at` belongs to the string: an odd run of backslashes is before it. */
function isEscaped(text: string, at: number): boolean {
  let before = at - 1;
  while (text.charAt(before) === "\\") before -= 1;
  return (at - before) % 2 === 0;
}

/** Past the string that starts at `from`. */
function stringEnd(text: string, from: number): number {
  let end = text.indexOf('"', from + 1);
  while (end !== -1 && isEscaped(text, end)) end = text.indexOf('"', end + 1);
  return end === -1 ? text.length : end + 1;
}

/** Past the value that starts at `from`. */
function valueEnd(text: string, from: number): number {
  let depth = 0;
  let at = from;
  while (at < text.length) {
    const code = text.charCodeAt(at);
    if (code === QUOTE) {
      at = stringEnd(text, at);
      if (depth === 0) return at;
      continue;
    }
    if (code === OPEN_LIST || code === OPEN_OBJECT) depth += 1;
    else if (code === CLOSE_LIST || code === CLOSE_OBJECT) {
      depth -= 1;
      if (depth <= 0) return depth === 0 ? at + 1 : at;
    } else if (depth === 0 && (code === COMMA || isSpace(code))) return at;
    at += 1;
  }
  return at;
}

/** Where each value of the list at `from` starts and ends. */
function* listItems(text: string, from: number): Generator<[start: number, end: number]> {
  if (text.charCodeAt(from) !== OPEN_LIST) return;
  let at = skipSpaces(text, from + 1);
  while (at < text.length && text.charCodeAt(at) !== CLOSE_LIST) {
    const end = valueEnd(text, at);
    yield [at, end];
    at = skipSpaces(text, end);
    if (text.charCodeAt(at) === COMMA) at = skipSpaces(text, at + 1);
  }
}

/** Where each value of a text with one value per line starts and ends. */
function* lineItems(text: string): Generator<[start: number, end: number]> {
  let at = skipSpaces(text, 0);
  while (at < text.length) {
    const end = valueEnd(text, at);
    yield [at, end];
    at = skipSpaces(text, end);
  }
}

/** Where the value of `key` starts in the object at `from`; null without one. */
function memberAt(text: string, from: number, key: string): number | null {
  if (text.charCodeAt(from) !== OPEN_OBJECT) return null;
  let at = skipSpaces(text, from + 1);
  while (text.charCodeAt(at) === QUOTE) {
    const nameEnd = stringEnd(text, at);
    const name: unknown = JSON.parse(text.slice(at, nameEnd));
    const value = skipSpaces(text, skipSpaces(text, nameEnd) + 1);
    if (name === key) return value;
    at = skipSpaces(text, valueEnd(text, value));
    if (text.charCodeAt(at) === COMMA) at = skipSpaces(text, at + 1);
  }
  return null;
}

/** Where the item at `index` starts; null past the last one. */
function itemAt(items: Generator<[number, number]>, index: number): number | null {
  let position = 0;
  for (const [start] of items) {
    if (position === index) return start;
    position += 1;
  }
  return null;
}

/** The items of the record list at `path`; null when it is not there. */
function recordItems(text: string, path: SourcePath): Generator<[number, number]> | null {
  const start = skipSpaces(text, 0);
  const isDocument = skipSpaces(text, valueEnd(text, start)) >= text.length;
  if (!isDocument && path.length === 0) return lineItems(text);
  let at: number | null = start;
  for (const [depth, step] of path.entries()) {
    if (typeof step === "string") at = memberAt(text, at, step);
    else at = itemAt(depth === 0 && !isDocument ? lineItems(text) : listItems(text, at), step);
    if (at === null) return null;
  }
  return listItems(text, at);
}

/**
 * The position, from 1 over every item of the list, of the first record that
 * takes more than `maxBytes` in the text; null when none does. An item that is
 * no object is skipped, as the platform skips it.
 */
export function firstRecordOver(text: string, path: SourcePath, maxBytes: number): number | null {
  if (text.length * BYTES_PER_UNIT <= maxBytes) return null;
  const encoder = new TextEncoder();
  let position = 0;
  for (const [start, end] of recordItems(text, path) ?? []) {
    position += 1;
    if (text.charCodeAt(start) !== OPEN_OBJECT) continue;
    if ((end - start) * BYTES_PER_UNIT <= maxBytes) continue;
    if (encoder.encode(text.slice(start, end)).length > maxBytes) return position;
  }
  return null;
}
