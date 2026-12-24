/**
 * The marks of a dialogue, sorted out by turn once (dialogue-answering design
 * D5). Looking through all marks for every turn takes seconds in a dialogue of
 * 20,000 turns, and a turn whose marks are the same array is not drawn again.
 */
import type { SourceMark } from "./span-sources";

/** Each turn's marks by which turn it is, from 0; a turn without marks is not in it. */
export type TurnMarks = ReadonlyMap<number, readonly SourceMark[]>;

/** No marks at all, which is also what comes before the first ones. */
export const NO_TURN_MARKS: TurnMarks = new Map();

/** The two lists are drawn the same. */
function sameMarks(a: readonly SourceMark[], b: readonly SourceMark[]): boolean {
  return (
    a.length === b.length &&
    a.every((mark, index) => {
      const other = b[index];
      return (
        other !== undefined &&
        mark.start === other.start &&
        mark.end === other.end &&
        mark.label === other.label &&
        mark.color === other.color &&
        (mark.outlined ?? false) === (other.outlined ?? false)
      );
    })
  );
}

/**
 * `marks` by turn, in the order of the list. A turn whose marks are drawn as
 * they were in `before` keeps that array. A mark without a turn is in none.
 */
export function turnMarks(marks: readonly SourceMark[], before: TurnMarks): TurnMarks {
  const byTurn = new Map<number, SourceMark[]>();
  for (const mark of marks) {
    const { segment } = mark;
    if (segment === null) continue;
    const turn = byTurn.get(segment);
    if (turn === undefined) byTurn.set(segment, [mark]);
    else turn.push(mark);
  }
  return new Map(
    Array.from(byTurn, ([segment, turn]) => {
      const last = before.get(segment);
      return [segment, last !== undefined && sameMarks(last, turn) ? last : turn];
    }),
  );
}
