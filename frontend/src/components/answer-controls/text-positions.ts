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

/**
 * {@link positionToIndex} for many places of one text: it walks the text once,
 * where one walk for each place takes seconds for thousands of marks in a long
 * text. The function given back answers for the `positions` handed in.
 */
export function indexesOf(
  text: string,
  positions: readonly number[],
): (position: number) => number {
  const sorted = [...new Set(positions)].sort((a, b) => a - b);
  const indexes = new Map<number, number>();
  let next = 0;
  let passed = 0;
  let index = 0;
  const reach = () => {
    for (let place = sorted[next]; place !== undefined && place <= passed; place = sorted[next]) {
      indexes.set(place, index);
      next += 1;
    }
  };
  for (const character of text) {
    if (next >= sorted.length) break;
    reach();
    index += character.length;
    passed += 1;
  }
  reach();
  return (position) => indexes.get(position) ?? text.length;
}
