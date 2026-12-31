/** The most characters of a text that are laid out at once; a page of the largest answers has millions. */
export const PIECE = 20_000;

/** Where a text may be cut without tearing a word, the best first. */
const ENDS = [/\n/g, /[\s，。；、！？]/g];

/** How much of a text goes into its first piece: as far as a line ends in its second half. */
function endOf(text: string, from: number): number {
  const half = from + PIECE / 2;
  const late = text.slice(half, from + PIECE);
  for (const end of ENDS) {
    const last = [...late.matchAll(end)].at(-1);
    if (last !== undefined) return half + last.index + 1;
  }
  const to = from + PIECE;
  // Never between the two units of one character.
  const isPair = /[\uD800-\uDBFF]/.test(text.charAt(to - 1));
  return isPair ? to - 1 : to;
}

/** Cuts a text into pieces of at most {@link PIECE} characters, which together are the text. */
export function piecesOf(text: string): string[] {
  const pieces: string[] = [];
  let from = 0;
  while (text.length - from > PIECE) {
    const to = endOf(text, from);
    pieces.push(text.slice(from, to));
    from = to;
  }
  return [...pieces, text.slice(from)];
}
