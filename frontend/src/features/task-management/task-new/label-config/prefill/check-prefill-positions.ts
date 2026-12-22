/**
 * The position check of the preview record's pre-annotations (design D7;
 * system-design §從資料集帶入的資料從哪裡來 第 3 條; clarification Q12, Q19;
 * pair-segment-positions design D1, D2). A pure function on the main thread
 * and the only place that decides which annotation is left out; the Worker
 * reads positions without judging them.
 *
 * An input type with more than one input field needs every position to say
 * which text it is in: none is `missingSegment`, one that is not the index of
 * an input field `unknownSegment`. With one field the segment is ignored and
 * dropped. Then, whatever the cell, a position that is not an integer, a
 * negative start, or a start not below the end is `outOfRange`, and so is an
 * end past the length L of that text, when its cell has one: a `text` cell's
 * full length before the cut, 0 for `empty`; `raw` (dialogue included),
 * `omitted` and a missing view have no L, so only that check is skipped. A
 * triple is left out whole for the first bad place among its first end, its
 * relation (when it has one) and its second end. A rejected annotation leaves
 * the rest as they are, and never carries its label or text (Hard Rule 6).
 */
import type {
  PrefillFirstRecord,
  PrefillPosition,
  PrefillSegment,
  PrefillTriple,
  PrefillValue,
} from "../../dataset/prefill-scan";
import type { FirstRecordCell } from "../../dataset/record-views";
import { columnsWithRole } from "../../field-role";
import type { PreviewRecord } from "../preview-text";

/** Why a pre-annotation is left out. */
export type RejectionReason = "missingSegment" | "unknownSegment" | "outOfRange";

/** One rejected pre-annotation: its column, the position shown in the error list and why. */
export interface RejectedAnnotation {
  /** The output column. */
  column: string;
  /** Which input column's text it says it is in; null for one text or when it does not say. */
  segment: PrefillSegment;
  /** The offending start. */
  start: number;
  /** The offending end. */
  end: number;
  /** Why it is left out. */
  reason: RejectionReason;
}

/** The checked first record. */
export interface CheckedPrefill {
  /** The first record without the rejected annotations; null when there was none. */
  accepted: PrefillFirstRecord | null;
  /** The rejected annotations, in order. */
  rejected: RejectedAnnotation[];
}

/** One input field's cell; null when its content was not brought back. */
type InputCell = FirstRecordCell | null;

/** The text length the end is checked against; null when the cell has none. */
function lengthOf(cell: InputCell): number | null {
  if (cell === null) return null;
  if (cell.kind === "text") return cell.length;
  return cell.kind === "empty" ? 0 : null;
}

/** Why `position` is refused among the texts of `cells`; null when it is legal. */
function reasonOf(
  position: PrefillPosition,
  fieldCount: number,
  cells: readonly InputCell[],
): RejectionReason | null {
  const { segment, start, end } = position;
  let index = 0;
  if (fieldCount > 1) {
    if (segment === null) return "missingSegment";
    if (segment === "invalid" || !Number.isInteger(segment)) return "unknownSegment";
    if (segment < 0 || segment >= fieldCount) return "unknownSegment";
    index = segment;
  }
  if (!Number.isInteger(start) || !Number.isInteger(end)) return "outOfRange";
  if (start < 0 || start >= end) return "outOfRange";
  const length = lengthOf(cells[index] ?? null);
  return length === null || end <= length ? null : "outOfRange";
}

/** The positions of a triple in the order they are checked. */
function positionsOf({ e1, rel, e2 }: PrefillTriple): PrefillPosition[] {
  return rel.position === null ? [e1, e2] : [e1, rel.position, e2];
}

/** The triple with `place` applied to each of its positions. */
function placeTriple(
  triple: PrefillTriple,
  place: <T extends PrefillPosition>(position: T) => T,
): PrefillTriple {
  const { e1, rel, e2 } = triple;
  const position = rel.position === null ? null : place(rel.position);
  return { ...triple, e1: place(e1), rel: { ...rel, position }, e2: place(e2) };
}

/**
 * Checks the preview record's spans and triples.
 *
 * @param firstRecord the merged prefill's first record, positions unchecked
 * @param inputFieldCount the chosen input type's field count; more than one
 *   makes every position name its text
 * @param cells each input column's cell (`inputCells`); a missing one has no
 *   length to compare
 */
export function checkPrefillPositions(
  firstRecord: PrefillFirstRecord | null,
  inputFieldCount: number,
  cells: readonly InputCell[],
): CheckedPrefill {
  if (firstRecord === null) return { accepted: null, rejected: [] };
  const rejected: RejectedAnnotation[] = [];
  /** An accepted position's segment is an index, or null with one text. */
  const place = <T extends PrefillPosition>(position: T): T =>
    inputFieldCount > 1 ? position : { ...position, segment: null };
  const legal = (column: string, positions: readonly PrefillPosition[]): boolean => {
    for (const position of positions) {
      const reason = reasonOf(position, inputFieldCount, cells);
      if (reason === null) continue;
      const { segment, start, end } = place(position);
      rejected.push({ column, segment, start, end, reason });
      return false;
    }
    return true;
  };
  const check = (column: string, value: PrefillValue | null): PrefillValue | null => {
    if (value?.shape === "spans") {
      const kept = value.value.filter((span) => legal(column, [span]));
      return { shape: "spans", value: kept.map(place) };
    }
    if (value?.shape === "triples") {
      const kept = value.value.filter((triple) => legal(column, positionsOf(triple)));
      return { shape: "triples", value: kept.map((triple) => placeTriple(triple, place)) };
    }
    return value;
  };
  const values = firstRecord.values.map(([column, value]): [string, PrefillValue | null] => [
    column,
    check(column, value),
  ]);
  return { accepted: { values }, rejected };
}

/**
 * Each input column's cell in #760's first-record view, in the columns' order:
 * the texts the span previews mark up, a segment being the index in this list.
 * Empty without a dataset or when the view is missing, so nothing has a length
 * to compare; one `empty` cell when there is no input column.
 */
export function inputCells(record: PreviewRecord | null): FirstRecordCell[] {
  if (record === null || record.firstRecord.view === null) return [];
  const { cells } = record.firstRecord.view;
  const inputs = columnsWithRole(record.columns, record.roles, "input");
  if (inputs.length === 0) return [{ kind: "empty" }];
  return inputs.map((column) => {
    const index = record.firstRecord.columns.indexOf(column);
    return index < 0 ? { kind: "empty" } : (cells[index] ?? { kind: "empty" });
  });
}
