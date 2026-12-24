/** A text cut into the stretches that are drawn alike. */
import type { TextRange } from "./span-rules";

/** A mark with where it is in the string. */
export interface PlacedMark<Mark> {
  /** The mark. */
  mark: Mark;
  /** Its string indexes. */
  at: TextRange;
}

/** A stretch of the text that is drawn alike. */
export interface Piece<Mark> {
  /** Its first string index. */
  start: number;
  /** One past its last. */
  end: number;
  /** The mark on top of it, the last given; null for none. */
  mark: Mark | null;
}

/**
 * The text cut wherever a mark or one of `edges` starts or ends. The marks are
 * laid from the last to the first, each only where nothing lies yet, and what
 * is laid is stepped over: marks inside each other cost no more than others.
 */
export function piecesOf<Mark>(
  length: number,
  marks: readonly PlacedMark<Mark>[],
  edges: readonly number[],
): Piece<Mark>[] {
  const points = [
    ...new Set([0, length, ...edges, ...marks.flatMap(({ at }) => [at.start, at.end])]),
  ];
  points.sort((a, b) => a - b);
  const pieces = points
    .slice(0, -1)
    .map((start, index): Piece<Mark> => ({ start, end: points[index + 1] ?? start, mark: null }));
  const pieceAt = new Map(points.map((point, index) => [point, index]));
  /** For each piece the next one, itself included, that nothing lies on yet. */
  const free = points.map((_, index) => index);
  const freeFrom = (index: number): number => {
    let found = index;
    while (free[found] !== undefined && free[found] !== found) found = free[found] ?? found;
    for (let at = index; at !== found;) {
      const next = free[at] ?? found;
      free[at] = found;
      at = next;
    }
    return found;
  };
  for (const { mark, at } of [...marks].reverse()) {
    const end = pieceAt.get(at.end) ?? 0;
    for (let index = freeFrom(pieceAt.get(at.start) ?? 0); index < end; index = freeFrom(index)) {
      const piece = pieces[index];
      if (piece !== undefined) piece.mark = mark;
      free[index] = index + 1;
    }
  }
  return pieces;
}
