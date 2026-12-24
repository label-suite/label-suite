/**
 * Column profiling (task-new-basics design D2; spec task-creation 「欄位預覽」
 * 「欄位用途與缺值回饋」). Missing follows clarification Q13: no key, null,
 * blank text, an empty array or object; 0 and false are values. An output's
 * empty list is a value (Q54), but a file is read before anyone says what a
 * column is for, so the empty lists are counted beside the missing records and
 * `outputCounts` alone turns the two into an output's numbers.
 *
 * The Worker walks every record of one file once and returns a compact
 * `SourceSummary`: per column the types seen, how many records have a value,
 * how many do not and the first few of those (by `id`, at most `REF_MAX`
 * characters, or row number), plus bounded views of the first records
 * (record-views.ts). The page merges the files' summaries into one
 * `DatasetProfile`; it never holds a record.
 */
import { isPlainObject, recordColumns, type DatasetRecord } from "./record-source";
import {
  REF_MAX,
  SHAPE_ROWS,
  TABLE_ROWS,
  TITLE_ROWS,
  asText,
  firstRecordView,
  shapeRow,
  tableRow,
  titleRow,
  type FirstRecordView,
  type ShapeRow,
  type TableRow,
  type TitleRow,
} from "./record-views";
import { SUMMARY_BUDGET, fitSummary } from "./summary-budget";

/** How many missing records a column names; its count is always exact. */
export const MISSING_REFS_CAP = 50;

/** A column's type summary; `empty` when every record lacks a value. */
export type FieldType = "string" | "number" | "boolean" | "array" | "object" | "mixed" | "empty";

/** The type of one present value. */
export type ValueType = Exclude<FieldType, "mixed" | "empty">;

/** A record named by its `id`, or by its 1-based row within its file. */
export type RecordRef = { id: string } | { row: number };

/** One column of one file. */
export interface ColumnSummary {
  /** The types of its present values. */
  types: ValueType[];
  /** Records with a value. */
  present: number;
  /** Records without a value. */
  missing: number;
  /** How many of the missing records hold an empty list `[]`. */
  emptyLists: number;
  /** The first missing records, at most `MISSING_REFS_CAP`. */
  missingRefs: RecordRef[];
}

/** What one file gives under one record source; plain data, so it crosses `postMessage`. */
export interface SourceSummary {
  /** How many records. */
  count: number;
  /** The union of first-level keys, in first-seen order. */
  columns: string[];
  /** Each column's summary, in column order. */
  fields: [string, ColumnSummary][];
  /** The first records' references, for a column another file has and this one lacks. */
  firstRefs: RecordRef[];
  /** Columns that hold a non-empty array of objects in some record. */
  objectArrayColumns: string[];
  /** The table's view of the first `TABLE_ROWS` records. */
  tableRows: TableRow[];
  /** The list title's view of the first `TITLE_ROWS` records. */
  titleRows: TitleRow[];
  /** Dialogue detection's view of the first `SHAPE_ROWS` records. */
  shapeRows: ShapeRow[];
  /**
   * Step two's view of the first record, one cell per column; null when there
   * is no record or not even its skeleton fits (summary-budget.ts step 5).
   */
  firstRecord: FirstRecordView | null;
}

/** What the field preview and the step-one conditions need about one column. */
export interface FieldProfile {
  /** The summary type of its values. */
  type: FieldType;
  /** Records with a value. */
  present: number;
  /** Records without a value, an empty list among them. */
  missing: number;
  /** How many of the missing records hold an empty list `[]`. */
  emptyLists: number;
  /** The first missing records' `id` or `#row`, at most `MISSING_REFS_CAP`. */
  missingRefs: string[];
  /** The counts are not known for every record, so nothing may be said about them. */
  partial?: true;
}

/** The profile of the merged dataset. */
export interface DatasetProfile {
  /** The columns, in first-seen order. */
  columns: string[];
  /** How many records. */
  total: number;
  /** Each column's profile. */
  fields: Map<string, FieldProfile>;
}

/** The views of the merged dataset's first records, every file in order. */
export interface RecordViews {
  /** The table's first `TABLE_ROWS` rows. */
  tableRows: TableRow[];
  /** The list title's first `TITLE_ROWS` rows. */
  titleRows: TitleRow[];
  /** Dialogue detection's first `SHAPE_ROWS` rows. */
  shapeRows: ShapeRow[];
}

/** The views before any record. */
export const NO_VIEWS: RecordViews = { tableRows: [], titleRows: [], shapeRows: [] };

/** The merged dataset as the page holds it: a profile and bounded views, no records. */
export interface MergedSummary {
  /** The merged profile. */
  profile: DatasetProfile;
  /** The views of the first records. */
  views: RecordViews;
  /** Columns that hold an array of objects in some record of some file. */
  objectArrayColumns: string[];
}

/** Q13's missing value. */
export function isMissingValue(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.length === 0;
  if (isPlainObject(value)) return Object.keys(value).length === 0;
  return false;
}

/**
 * An output column's records with and without a value: its empty lists count as
 * values, whatever output type the column goes to (spec 03-02 第 16 條, Q54).
 * The coverage, the note about missing values and the prefill all read this.
 */
export function outputCounts(profile: Pick<FieldProfile, "present" | "missing" | "emptyLists">): {
  present: number;
  missing: number;
} {
  const { present, missing, emptyLists } = profile;
  return { present: present + emptyLists, missing: missing - emptyLists };
}

/** The columns every record has a value in, were they outputs; the only ones that prefill. */
export function completeColumns(profile: DatasetProfile | null): ReadonlySet<string> {
  return new Set(
    [...(profile?.fields ?? [])].flatMap(([column, field]) =>
      outputCounts(field).missing === 0 ? [column] : [],
    ),
  );
}

function valueType(value: unknown): ValueType {
  if (Array.isArray(value)) return "array";
  if (isPlainObject(value)) return "object";
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  return "string";
}

function recordRef(record: DatasetRecord, row: number, hasIdColumn: boolean): RecordRef {
  const id = record.id;
  if (!hasIdColumn || isMissingValue(id)) return { row };
  return { id: asText(id, REF_MAX) };
}

function isObjectArray(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0 && isPlainObject(value[0]);
}

interface Tally {
  types: Set<ValueType>;
  summary: ColumnSummary;
}

/**
 * Walks every record once and keeps only the compact summary, its views
 * fitted into `budget` (summary-budget.ts); null when the profile and the
 * table rows alone exceed it. `withFirstRecord` false leaves step two's view
 * out (null), which step one's outputs never depend on.
 */
export function summarizeRecords(
  records: readonly DatasetRecord[],
  budget = SUMMARY_BUDGET,
  withFirstRecord = true,
): SourceSummary | null {
  const columns = recordColumns(records);
  const hasIdColumn = columns.includes("id");
  const tallies = new Map<string, Tally>(
    columns.map((column) => [
      column,
      {
        types: new Set(),
        summary: { types: [], present: 0, missing: 0, emptyLists: 0, missingRefs: [] },
      },
    ]),
  );
  const objectArrays = new Set<string>();
  const firstRefs: RecordRef[] = [];
  const [first] = records;
  records.forEach((record, index) => {
    if (firstRefs.length < MISSING_REFS_CAP)
      firstRefs.push(recordRef(record, index + 1, hasIdColumn));
    for (const [column, tally] of tallies) {
      // Own keys only: `record["constructor"]` would read the built-in of a record without it.
      const value = Object.hasOwn(record, column) ? record[column] : undefined;
      if (isMissingValue(value)) {
        tally.summary.missing += 1;
        if (Array.isArray(value)) tally.summary.emptyLists += 1;
        if (tally.summary.missingRefs.length < MISSING_REFS_CAP) {
          tally.summary.missingRefs.push(recordRef(record, index + 1, hasIdColumn));
        }
      } else {
        tally.summary.present += 1;
        tally.types.add(valueType(value));
        if (isObjectArray(value)) objectArrays.add(column);
      }
    }
  });
  return fitSummary(
    {
      count: records.length,
      columns,
      fields: [...tallies].map(([column, { types, summary }]) => [
        column,
        { ...summary, types: [...types] },
      ]),
      firstRefs,
      objectArrayColumns: columns.filter((column) => objectArrays.has(column)),
      tableRows: records.slice(0, TABLE_ROWS).map(tableRow),
    },
    records.slice(0, TITLE_ROWS).map(titleRow),
    records.slice(0, SHAPE_ROWS).map(shapeRow),
    budget,
    first === undefined || !withFirstRecord ? null : firstRecordView(first, columns),
  );
}

function refText(ref: RecordRef, offset: number): string {
  return "id" in ref ? ref.id : `#${String(ref.row + offset)}`;
}

function summaryType(seen: ReadonlySet<ValueType>): FieldType {
  if (seen.size > 1) return "mixed";
  const [only] = seen;
  return only ?? "empty";
}

interface MergeTally {
  types: Set<ValueType>;
  present: number;
  missing: number;
  emptyLists: number;
  refs: string[];
}

function addRefs(
  target: string[],
  refs: readonly RecordRef[],
  offset: number,
  limit: number,
): void {
  for (const ref of refs) {
    if (target.length >= MISSING_REFS_CAP || limit <= 0) return;
    target.push(refText(ref, offset));
  }
}

/** Merges the files' summaries, in file order, into one profile and sample. */
export function mergeSummaries(summaries: readonly SourceSummary[]): MergedSummary {
  const columns: string[] = [];
  const seen = new Set<string>();
  for (const summary of summaries) {
    for (const column of summary.columns) {
      if (!seen.has(column)) {
        seen.add(column);
        columns.push(column);
      }
    }
  }
  const tallies = new Map<string, MergeTally>(
    columns.map((column) => [
      column,
      { types: new Set(), present: 0, missing: 0, emptyLists: 0, refs: [] },
    ]),
  );
  const views: RecordViews = { tableRows: [], titleRows: [], shapeRows: [] };
  const objectArrays = new Set<string>();
  let offset = 0;
  for (const summary of summaries) {
    const fields = new Map(summary.fields);
    for (const [column, tally] of tallies) {
      const field = fields.get(column);
      if (field === undefined) {
        tally.missing += summary.count;
        addRefs(tally.refs, summary.firstRefs, offset, summary.count);
      } else {
        tally.present += field.present;
        tally.missing += field.missing;
        tally.emptyLists += field.emptyLists;
        for (const type of field.types) tally.types.add(type);
        addRefs(tally.refs, field.missingRefs, offset, field.missing);
      }
    }
    views.tableRows.push(...summary.tableRows.slice(0, TABLE_ROWS - views.tableRows.length));
    views.titleRows.push(...summary.titleRows.slice(0, TITLE_ROWS - views.titleRows.length));
    views.shapeRows.push(...summary.shapeRows.slice(0, SHAPE_ROWS - views.shapeRows.length));
    for (const column of summary.objectArrayColumns) objectArrays.add(column);
    offset += summary.count;
  }
  const fields = new Map<string, FieldProfile>(
    [...tallies].map(([column, tally]) => [
      column,
      {
        type: summaryType(tally.types),
        present: tally.present,
        missing: tally.missing,
        emptyLists: tally.emptyLists,
        missingRefs: tally.refs,
      },
    ]),
  );
  return {
    profile: { columns, total: offset, fields },
    views,
    objectArrayColumns: columns.filter((column) => objectArrays.has(column)),
  };
}

/** Profiles one list of records: a single file's summary, merged. */
export function profileFields(records: readonly DatasetRecord[]): DatasetProfile {
  const summary = summarizeRecords(records);
  if (summary === null) throw new Error("profileFields: the records exceed the summary budget");
  return mergeSummaries([summary]).profile;
}
