/**
 * Positions in a text are characters (Unicode code points), as the dataset
 * files and Python count them: that is what is stored, passed on and shown. A
 * JavaScript string index counts UTF-16 units, so an emoji takes two. Convert
 * at the moment a string is cut or a drag is read, and never keep an index.
 */

/** How many characters `text` has. */
export function textLength(text: string): number {
  return indexToPosition(text, text.length);
}

/** The string index of the character at `position`; below 0 is the start, past the end is the end. */
export function positionToIndex(text: string, position: number): number {
  let index = 0;
  let passed = 0;
  for (const character of text) {
    if (passed >= position) break;
    index += character.length;
    passed += 1;
  }
  return index;
}

/** How many characters start before string index `index`; one it cuts into counts as passed. */
export function indexToPosition(text: string, index: number): number {
  let position = 0;
  let at = 0;
  for (const character of text) {
    if (at >= index) break;
    at += character.length;
    position += 1;
  }
  return position;
}
