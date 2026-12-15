/**
 * Merges the files' prefill summaries in file order (system-design
 * §從資料集帶入的資料從哪裡來 第 4 條; clarification Q7). A pure function on the
 * main thread. Rows get the earlier files' record counts added, so they run on
 * across files; values, tree nodes, number ranges and selection counts carry
 * on in first-seen order, under the same limits the Worker keeps.
 *
 * Without errors the merge equals reading every record at once. A file is
 * scanned on its own, so when its paths conflict with an earlier file's tree
 * the merge reports the conflict at the same first row a single read would;
 * the file's own later errors stay listed after it.
 */
import {
  firstPrefillRecord,
  type PrefillColumnShape,
  type PrefillColumnSummary,
  type PrefillError,
  type PrefillErrorCode,
  type PrefillFileSummary,
  type PrefillFirstRecord,
  type PrefillLimits,
} from "../../dataset/prefill-scan";

/** The merged summary of every file. */
export interface MergedPrefill {
  /** Each output column's merged summary, in the asked order. */
  columns: [string, PrefillColumnSummary][];
  /** The preview record's pre-annotations; null when no file has a record. */
  firstRecord: PrefillFirstRecord | null;
}

const LIST_SHAPES = new Set<PrefillColumnShape>(["label_list", "label_paths"]);

function emptyColumn(): PrefillColumnSummary {
  return {
    shape: "empty",
    values: [],
    tree: [],
    ranges: [],
    selectionCounts: [],
    errors: [],
    errorCount: 0,
  };
}

/** The first row a column holds anything at, for an error the merge finds. */
function firstRow(column: PrefillColumnSummary): number {
  const rows = [
    column.selectionCounts[0],
    column.tree[0]?.row,
    column.values[0]?.[1],
    column.errors[0]?.row,
  ].filter((row): row is number => row !== undefined);
  return rows.length === 0 ? 1 : Math.min(...rows);
}

/** Folds one file's column into the running merge. */
class ColumnMerge {
  readonly column = emptyColumn();
  private readonly parents = new Map<string, string | null>();
  private overflow = false;

  constructor(private readonly limits: PrefillLimits) {}

  private error(row: number, code: PrefillErrorCode): void {
    this.column.errors.push({ row, code });
    this.column.errorCount += 1;
  }

  private shape(next: PrefillColumnSummary, offset: number): void {
    const current = this.column.shape;
    if (next.shape === "empty" || next.shape === current) return;
    if (current === "empty") {
      this.column.shape = next.shape;
      return;
    }
    if (current !== "mixed" && LIST_SHAPES.has(current) && LIST_SHAPES.has(next.shape)) {
      this.error(offset + firstRow(next), "mixed_shapes");
    }
    this.column.shape = "mixed";
  }

  private values(next: PrefillColumnSummary, offset: number): void {
    const known = new Set(this.column.values.map(([value]) => value));
    for (const [value, row] of next.values) {
      if (known.has(value) || this.overflow) continue;
      if (this.column.values.length >= this.limits.distinctValuesMax) {
        this.overflow = true;
        this.error(offset + row, "too_many_values");
        continue;
      }
      known.add(value);
      this.column.values.push([value, offset + row]);
    }
  }

  private tree(next: PrefillColumnSummary, offset: number): void {
    for (const node of next.tree) {
      if (this.parents.has(node.id)) {
        if (this.parents.get(node.id) !== node.parent) {
          this.error(offset + node.row, node.parent === null ? "not_from_root" : "other_parent");
        }
        continue;
      }
      this.parents.set(node.id, node.parent);
      if (this.column.tree.length <= this.limits.maxNodes) {
        this.column.tree.push({ ...node, row: offset + node.row });
      }
    }
  }

  private ranges(next: PrefillColumnSummary): void {
    for (const range of next.ranges) {
      const known = this.column.ranges.find((item) => item.key === range.key);
      if (known === undefined) {
        this.column.ranges.push({ ...range });
        continue;
      }
      known.min = Math.min(known.min, range.min);
      known.max = Math.max(known.max, range.max);
      known.fractional ||= range.fractional;
    }
  }

  add(next: PrefillColumnSummary, offset: number): void {
    this.shape(next, offset);
    // A mixed column matches no type, so only its errors still matter.
    if (this.column.shape !== "mixed") {
      this.values(next, offset);
      this.tree(next, offset);
      this.ranges(next);
      const counts = this.column.selectionCounts;
      next.selectionCounts.slice(counts.length).forEach((row) => counts.push(offset + row));
    }
    this.column.errors.push(...next.errors.map((item) => ({ ...item, row: offset + item.row })));
    this.column.errorCount += next.errorCount;
  }

  result(): PrefillColumnSummary {
    const errors: PrefillError[] = [...this.column.errors]
      .sort((a, b) => a.row - b.row)
      .slice(0, this.limits.errorsMax);
    return { ...this.column, errors };
  }
}

/**
 * Merges the files' summaries, in the file list's order.
 *
 * @param files every file's summary, in order; a file that could not be read
 *   is not passed (the prefill then fails as a whole)
 * @param limits the limits the jobs were sent with
 */
export function mergePrefillSummaries(
  files: readonly PrefillFileSummary[],
  limits: PrefillLimits,
): MergedPrefill {
  const names = files[0]?.columns.map(([name]) => name) ?? [];
  const merges = names.map(() => new ColumnMerge(limits));
  let offset = 0;
  for (const file of files) {
    file.columns.forEach(([name, column]) => {
      merges[names.indexOf(name)]?.add(column, offset);
    });
    offset += file.recordCount;
  }
  return {
    columns: names.map((name, i): [string, PrefillColumnSummary] => [
      name,
      merges[i]?.result() ?? emptyColumn(),
    ]),
    firstRecord: firstPrefillRecord(files),
  };
}
