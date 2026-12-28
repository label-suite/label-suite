/**
 * The total budget of one file's summary, the whole `FileSummary` with its
 * record sources (task-new-basics design D2; Codex fifth and sixth reviews of
 * #759). The candidates and source path are counted first; the source fills
 * what is left. Per-string caps alone still let a wide dataset build
 * views of hundreds of megabytes, so the Worker fits the views into a budget
 * in a fixed order, and the page refuses a summary over it.
 *
 * The weight of a value is its characters plus its elements: a string weighs
 * its length, a number, boolean or null 1, an array 1 plus its items, an
 * object 1 plus each key's length and value. It adds up exactly, so the
 * Worker can fill the budget piece by piece.
 *
 * The order, each step taking what still fits and stopping at the first piece
 * that does not:
 * 1. the essentials: the profile (columns, fields, references,
 *    object-array columns) and the table's rows; over the budget, the file is
 *    unreadable;
 * 2. the list title's rows without their auto texts (the `id`, every column's
 *    chosen-field title and size), whole rows in order;
 * 3. dialogue detection's rows, whole rows in order;
 * 4. the list title's auto texts (a cell's `text` and `turns` together), row
 *    by row and column by column; a cell whose texts do not fit keeps "" and
 *    [] and so does every cell after it;
 * 5. step two's first-record view (task-new-output-settings design D4), last,
 *    from what is left and at most `FIRST_RECORD_BUDGET`: first a skeleton of
 *    one `omitted` cell per column (no room for it: `firstRecord` is null),
 *    then each cell's content in column order without turns, then each
 *    column's turns one at a time. What does not fit stays `omitted`, or the
 *    turns stop with `truncated` and their true `count`.
 *
 * Steps 1–4 never see the view, so step one's outputs are the same with or
 * without it. A null `firstRecord` weighs nothing (`summaryWeight`): a file
 * whose essentials just fit stays readable.
 */
import type { SourceSummary } from "./field-profile";
import type {
  FirstRecordCell,
  FirstRecordTurns,
  FirstRecordView,
  ShapeRow,
  TitleCell,
  TitleRow,
} from "./record-views";

/** One file's summary weighs at most this many characters and elements. */
export const SUMMARY_BUDGET = 4_000_000;
/** The first-record view weighs at most this much, within what is left of the budget. */
export const FIRST_RECORD_BUDGET = 1_000_000;

const FIRST_RECORD_KEY = "firstRecord";

/** The characters plus the elements of a plain JSON value. */
export function payloadWeight(value: unknown): number {
  if (typeof value === "string") return value.length;
  if (Array.isArray(value)) {
    let sum = 1;
    for (const item of value) sum += payloadWeight(item);
    return sum;
  }
  if (typeof value === "object" && value !== null) {
    let sum = 1;
    for (const [key, item] of Object.entries(value)) sum += key.length + payloadWeight(item);
    return sum;
  }
  return 1;
}

/**
 * A summary's weight against the budget: `payloadWeight`, except that a null
 * `firstRecord` (and its key) weighs nothing, anywhere it appears.
 */
export function summaryWeight(value: unknown): number {
  if (Array.isArray(value)) {
    let sum = 1;
    for (const item of value) sum += summaryWeight(item);
    return sum;
  }
  if (typeof value === "object" && value !== null) {
    let sum = 1;
    for (const [key, item] of Object.entries(value)) {
      if (key === FIRST_RECORD_KEY && item === null) continue;
      sum += key.length + summaryWeight(item);
    }
    return sum;
  }
  return payloadWeight(value);
}

function withoutTexts(row: TitleRow): TitleRow {
  return {
    id: row.id,
    cells: row.cells.map(([column, cell]) => [column, { ...cell, text: "", turns: [] }]),
  };
}

/** The texts' weight beyond the "" and [] a cell has without them. */
function textWeight(cell: TitleCell): number {
  return payloadWeight(cell.text) + payloadWeight(cell.turns) - 1;
}

/** A cell's content without its turns, as step 5.2 places it. */
function withoutTurns(cell: FirstRecordCell): FirstRecordCell {
  return cell.kind === "raw" ? { ...cell, turns: null } : cell;
}

/** Fills each column's turns one at a time into `left`; returns what is left, or -1 once full. */
function fillTurns(cells: FirstRecordCell[], view: FirstRecordView, start: number): number {
  let left = start;
  for (const [index, full] of view.cells.entries()) {
    const placed = cells[index];
    if (full.kind !== "raw" || full.turns === null || placed?.kind !== "raw") continue;
    const turns: FirstRecordTurns = { count: full.turns.count, turns: [], truncated: true };
    const bare = payloadWeight(turns) - 1;
    if (bare > left) return -1;
    left -= bare;
    cells[index] = { ...placed, turns };
    for (const turn of full.turns.turns) {
      const weight = payloadWeight(turn);
      if (weight > left) return -1;
      turns.turns.push(turn);
      left -= weight;
    }
    turns.truncated = full.turns.truncated;
  }
  return left;
}

/** Step 5: the first-record view within `room`; null when not even its skeleton fits. */
export function fitFirstRecord(view: FirstRecordView, room: number): FirstRecordView | null {
  const omitted: FirstRecordCell = { kind: "omitted" };
  const cells: FirstRecordCell[] = view.cells.map(() => omitted);
  let left =
    Math.min(room, FIRST_RECORD_BUDGET) - FIRST_RECORD_KEY.length - payloadWeight({ cells });
  if (left < 0) return null;
  let filled = 0;
  for (const cell of view.cells) {
    const content = withoutTurns(cell);
    const weight = payloadWeight(content) - payloadWeight(omitted);
    if (weight > left) break;
    cells[filled] = content;
    filled += 1;
    left -= weight;
  }
  fillTurns(cells, view, left);
  return { cells };
}

/**
 * Fits the views into `budget` in the order above; null when the essentials
 * alone exceed it. Without a `firstRecord` view the summary's is null.
 */
export function fitSummary(
  essentials: Omit<SourceSummary, "titleRows" | "shapeRows" | "firstRecord">,
  titleRows: readonly TitleRow[],
  shapeRows: readonly ShapeRow[],
  budget = SUMMARY_BUDGET,
  firstRecord: FirstRecordView | null = null,
): SourceSummary | null {
  const fitted: SourceSummary = { ...essentials, titleRows: [], shapeRows: [], firstRecord: null };
  let left = budget - summaryWeight(fitted);
  if (left < 0) return null;
  for (const row of titleRows) {
    const bare = withoutTexts(row);
    const weight = payloadWeight(bare);
    if (weight > left) break;
    fitted.titleRows.push(bare);
    left -= weight;
  }
  for (const row of shapeRows) {
    const weight = payloadWeight(row);
    if (weight > left) break;
    fitted.shapeRows.push(row);
    left -= weight;
  }
  fill: for (const [index, bare] of fitted.titleRows.entries()) {
    const full = titleRows[index];
    if (full === undefined) break;
    for (const [column, [, cell]] of full.cells.entries()) {
      const weight = textWeight(cell);
      if (weight > left) break fill;
      const target = bare.cells[column];
      if (target !== undefined) target[1] = cell;
      left -= weight;
    }
  }
  if (firstRecord !== null) fitted.firstRecord = fitFirstRecord(firstRecord, left);
  return fitted;
}
