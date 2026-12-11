/**
 * One pass over every record of the merged dataset (task-new-basics design D2;
 * spec task-creation 「欄位預覽」「欄位用途與缺值回饋」). It gives the columns
 * (the union of first-level keys), a type summary per column, and per column
 * how many records have a value and which do not, by `id` or row number.
 * Missing follows clarification Q13: no key, null, blank text, an empty array
 * or object; 0 and false are values.
 */
import { isPlainObject, recordColumns, type DatasetRecord } from "./record-source";

/** A column's type summary; `empty` when every record lacks a value. */
export type FieldType = "string" | "number" | "boolean" | "array" | "object" | "mixed" | "empty";

/** What the field preview and the step-one conditions need about one column. */
export interface FieldProfile {
  /** The summary type of its values. */
  type: FieldType;
  /** Records with a value: an output's pre-annotation coverage. */
  present: number;
  /** Records without a value. */
  missing: number;
  /** Each missing record's `id` (when the dataset has an `id` column and it has one) or `#row`. */
  missingRefs: string[];
}

/** The profile of a whole record list. */
export interface DatasetProfile {
  /** The columns, in first-seen order. */
  columns: string[];
  /** How many records. */
  total: number;
  /** Each column's profile. */
  fields: Map<string, FieldProfile>;
}

/** Q13's missing value. */
export function isMissingValue(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.length === 0;
  if (isPlainObject(value)) return Object.keys(value).length === 0;
  return false;
}

/** The type of one present value. */
type ValueType = Exclude<FieldType, "mixed" | "empty">;

function valueType(value: unknown): ValueType {
  if (Array.isArray(value)) return "array";
  if (isPlainObject(value)) return "object";
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  return "string";
}

function refText(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** The reference a missing record is listed by. */
function recordRef(record: DatasetRecord, row: number, hasIdColumn: boolean): string {
  const id = record.id;
  return hasIdColumn && !isMissingValue(id) ? refText(id) : `#${String(row)}`;
}

/** Profiles every column over every record. */
export function profileFields(records: readonly DatasetRecord[]): DatasetProfile {
  const columns = recordColumns(records);
  const hasIdColumn = columns.includes("id");
  const types = new Map<string, Set<ValueType>>(
    columns.map((column) => [column, new Set<ValueType>()]),
  );
  const fields = new Map<string, FieldProfile>(
    columns.map((column) => [column, { type: "empty", present: 0, missing: 0, missingRefs: [] }]),
  );
  records.forEach((record, index) => {
    for (const column of columns) {
      const profile = fields.get(column);
      if (profile === undefined) continue;
      const value = record[column];
      if (isMissingValue(value)) {
        profile.missing += 1;
        profile.missingRefs.push(recordRef(record, index + 1, hasIdColumn));
      } else {
        profile.present += 1;
        types.get(column)?.add(valueType(value));
      }
    }
  });
  for (const [column, profile] of fields) {
    profile.type = summaryType([...(types.get(column) ?? [])]);
  }
  return { columns, total: records.length, fields };
}

function summaryType(seen: readonly ValueType[]): FieldType {
  if (seen.length > 1) return "mixed";
  return seen[0] ?? "empty";
}
