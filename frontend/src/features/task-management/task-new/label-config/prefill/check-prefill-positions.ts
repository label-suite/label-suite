/**
 * The position check of the preview record's pre-annotations (design D7;
 * system-design §從資料集帶入的資料從哪裡來 第 3 條; clarification Q12, Q19).
 * A pure function on the main thread; the Worker never checks positions.
 *
 * Every span and every triple end is checked against the first input column's
 * cell of #760's first-record view (an item pair too). Whatever the cell, a
 * position that is not an integer, a negative start, or a start not below the
 * end is rejected. The end is also checked against the text length L when the
 * cell has one: a `text` cell's full length before the cut, 0 for `empty`;
 * `raw` (dialogue included), `omitted` and a missing view have no L, so only
 * that check is skipped. A rejected annotation leaves the rest as they are.
 */
import type { PrefillEnd, PrefillFirstRecord, PrefillValue } from "../../dataset/prefill-scan";
import type { FirstRecordCell } from "../../dataset/record-views";
import { columnsWithRole } from "../../field-role";
import type { PreviewRecord } from "../preview-text";

/** One rejected pre-annotation: its column and the positions shown in the error list. */
export interface RejectedAnnotation {
  /** The output column. */
  column: string;
  /** The offending start. */
  start: number;
  /** The offending end. */
  end: number;
}

/** The checked first record. */
export interface CheckedPrefill {
  /** The first record without the rejected annotations; null when there was none. */
  accepted: PrefillFirstRecord | null;
  /** The rejected annotations, in order. */
  rejected: RejectedAnnotation[];
}

/** The text length the end is checked against; null when the cell has none. */
function lengthOf(cell: FirstRecordCell | null): number | null {
  if (cell === null) return null;
  if (cell.kind === "text") return cell.length;
  return cell.kind === "empty" ? 0 : null;
}

function valid(position: Pick<PrefillEnd, "start" | "end">, length: number | null): boolean {
  const { start, end } = position;
  if (!Number.isInteger(start) || !Number.isInteger(end)) return false;
  if (start < 0 || start >= end) return false;
  return length === null || end <= length;
}

function checkValue(
  column: string,
  value: PrefillValue | null,
  length: number | null,
  rejected: RejectedAnnotation[],
): PrefillValue | null {
  if (value?.shape === "spans") {
    const kept = value.value.filter((span) => {
      if (valid(span, length)) return true;
      rejected.push({ column, start: span.start, end: span.end });
      return false;
    });
    return { shape: "spans", value: kept };
  }
  if (value?.shape === "triples") {
    const kept = value.value.filter((triple) => {
      const bad = [triple.e1, triple.e2].find((end) => !valid(end, length));
      if (bad === undefined) return true;
      rejected.push({ column, start: bad.start, end: bad.end });
      return false;
    });
    return { shape: "triples", value: kept };
  }
  return value;
}

/**
 * Checks the preview record's spans and triples.
 *
 * @param firstRecord the merged prefill's first record, positions unchecked
 * @param inputCell the first input column's cell (`firstInputCell`); null
 *   when the first-record view itself is missing
 */
export function checkPrefillPositions(
  firstRecord: PrefillFirstRecord | null,
  inputCell: FirstRecordCell | null,
): CheckedPrefill {
  if (firstRecord === null) return { accepted: null, rejected: [] };
  const length = lengthOf(inputCell);
  const rejected: RejectedAnnotation[] = [];
  const values = firstRecord.values.map(([column, value]): [string, PrefillValue | null] => [
    column,
    checkValue(column, value, length, rejected),
  ]);
  return { accepted: { values }, rejected };
}

/**
 * The first input column's cell in #760's first-record view, the one the
 * span previews mark up (`preview-source.ts`): the first input column in the
 * columns' order. Null without a dataset or when the view is missing; `empty`
 * when there is no input column or the record lacks it.
 */
export function firstInputCell(record: PreviewRecord | null): FirstRecordCell | null {
  if (record === null || record.firstRecord.view === null) return null;
  const [column] = columnsWithRole(record.columns, record.roles, "input");
  if (column === undefined) return { kind: "empty" };
  const index = record.firstRecord.columns.indexOf(column);
  return index < 0
    ? { kind: "empty" }
    : (record.firstRecord.view.cells[index] ?? { kind: "empty" });
}
