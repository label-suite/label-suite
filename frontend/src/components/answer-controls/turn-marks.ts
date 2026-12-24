/**
 * The marks of a dialogue, sorted out by turn once (dialogue-answering design
 * D5). Looking through all marks for every turn takes seconds in a dialogue of
 * 20,000 turns, and a turn whose marks are the same array is not drawn again.
 */
import type { CursorEntry } from "./use-span-cursor";
import type { SourceHighlight, SourceMark } from "./span-sources";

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

/** The turn Tab stops at. */
export interface TurnStop {
  /** Which turn it is. */
  turn: number;
  /** The cursor comes from the turn beside, and with it the focus; null when it does not. */
  entry: CursorEntry | null;
}

/** What one turn is drawn with. */
export interface TurnDrawing {
  /** Its marks. */
  marks: readonly SourceMark[];
  /** The selection in it; null for none. */
  highlight: SourceHighlight | null;
  /** Tab stops at it; absent, at another turn or at none. */
  stop?: TurnStop;
}

/** What each turn is drawn with, by which turn it is; a plain one is not in it. */
export type TurnDrawings = ReadonlyMap<number, TurnDrawing>;

/** Every turn is plain. */
export const NO_TURN_DRAWINGS: TurnDrawings = new Map();

const NO_MARKS: readonly SourceMark[] = [];

/** What a dialogue draws over its turns. */
export interface DialogueDrawing {
  /** The marks of every turn. */
  marks: readonly SourceMark[];
  /** The selection; null for none. */
  highlight: SourceHighlight | null;
  /** The turn Tab stops at; null for none. */
  stop: TurnStop | null;
}

function sameHighlight(a: SourceHighlight | null, b: SourceHighlight | null): boolean {
  if (a === null || b === null) return a === b;
  return a.start === b.start && a.end === b.end && a.tone === b.tone;
}

function sameStop(a: TurnStop | undefined, b: TurnStop | undefined): boolean {
  return (a === undefined) === (b === undefined) && a?.entry === b?.entry;
}

function sameDrawing(a: TurnDrawing, b: TurnDrawing): boolean {
  return (
    sameMarks(a.marks, b.marks) &&
    sameHighlight(a.highlight, b.highlight) &&
    sameStop(a.stop, b.stop)
  );
}

/**
 * What each turn is drawn with. A turn drawn as in `before` keeps that very
 * drawing, and when all are, `before` itself is given back.
 */
export function turnDrawings(
  { marks, highlight, stop }: DialogueDrawing,
  before: TurnDrawings,
): TurnDrawings {
  const own = turnMarks(marks, new Map(Array.from(before, ([turn, each]) => [turn, each.marks])));
  const turns = new Set(own.keys());
  const lit = highlight?.segment ?? null;
  if (lit !== null) turns.add(lit);
  if (stop !== null) turns.add(stop.turn);
  let changed = turns.size !== before.size;
  const now = new Map<number, TurnDrawing>();
  for (const turn of turns) {
    const next: TurnDrawing = {
      marks: own.get(turn) ?? NO_MARKS,
      highlight: turn === lit ? highlight : null,
      ...(turn === stop?.turn ? { stop } : {}),
    };
    const last = before.get(turn);
    const isSame = last !== undefined && sameDrawing(last, next);
    if (!isSame) changed = true;
    now.set(turn, isSame ? last : next);
  }
  return changed ? now : before;
}
