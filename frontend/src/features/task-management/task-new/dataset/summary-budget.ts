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
 * 2. the list title's rows without their auto texts (the `id` and every
 *    column's chosen-field title), whole rows in order;
 * 3. dialogue detection's rows, whole rows in order;
 * 4. the list title's auto texts (a cell's `text` and `turns` together), row
 *    by row and column by column; a cell whose texts do not fit keeps "" and
 *    [] and so does every cell after it.
 */
import type { SourceSummary } from "./field-profile";
import type { ShapeRow, TitleCell, TitleRow } from "./record-views";

/** One file's summary weighs at most this many characters and elements. */
export const SUMMARY_BUDGET = 4_000_000;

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

/**
 * Fits the views into `budget` in the order above; null when the essentials
 * alone exceed it.
 */
export function fitSummary(
  essentials: Omit<SourceSummary, "titleRows" | "shapeRows">,
  titleRows: readonly TitleRow[],
  shapeRows: readonly ShapeRow[],
  budget = SUMMARY_BUDGET,
): SourceSummary | null {
  const fitted: SourceSummary = { ...essentials, titleRows: [], shapeRows: [] };
  let left = budget - payloadWeight(fitted);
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
  return fitted;
}
