/** About how many characters of a text are laid out at once; the largest answers have millions. */
export const PIECE = 20_000;

/**
 * Cuts a text into pieces of about {@link PIECE} characters, which together are the
 * text. It is only cut after a line break it has, for an answer is shown and copied
 * as it was written: a stretch without any stays whole, however long. CR LF is one
 * break, because its LF is what ends a line.
 */
export function piecesOf(text: string): string[] {
  const pieces: string[] = [];
  let from = 0;
  while (text.length - from > PIECE) {
    const near = text.lastIndexOf("\n", from + PIECE - 1);
    const at = near < from ? text.indexOf("\n", from + PIECE) : near;
    // After the last break nothing is left to cut off.
    if (at < 0 || at + 1 === text.length) break;
    pieces.push(text.slice(from, at + 1));
    from = at + 1;
  }
  return [...pieces, text.slice(from)];
}
