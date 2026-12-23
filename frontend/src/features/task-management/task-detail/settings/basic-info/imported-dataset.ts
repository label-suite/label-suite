/**
 * The imported files a draft keeps, as one more summary for the field preview
 * (dataset-classify api-contract §getTaskDataset): the platform's counts and
 * first records in the shapes the browser's own reading gives, so both kinds
 * of file go through the same code. Which columns were left out is never known
 * here, and nothing says that some were.
 */
import type {
  TaskDatasetColumnData,
  TaskDatasetContentData,
  TaskDatasetThreadShapeData,
} from "@/api/generated/label-suite.schemas";

import type { ColumnSummary, RecordRef } from "../../../task-new/dataset/field-profile";
import { isPlainObject, type DatasetRecord } from "../../../task-new/dataset/record-source";
import {
  TABLE_ROWS,
  TITLE_ROWS,
  tableRow,
  titleRow,
  type ShapeRow,
} from "../../../task-new/dataset/record-views";
import type { ImportedSummary } from "../../../task-new/draft-dataset";

/** Where each kept file's records start in the dataset the kept files make. */
type Offsets = ReadonlyMap<number, number>;

function parseRecord(content: string): DatasetRecord {
  const value: unknown = JSON.parse(content);
  return isPlainObject(value) ? value : {};
}

/** The missing records of the kept files that the platform named. */
function keptRefs(column: TaskDatasetColumnData, offsets: Offsets): RecordRef[] {
  return column.missingRecords.flatMap(({ sourceOrdinal, rowNo, recordId }): RecordRef[] => {
    const offset = offsets.get(sourceOrdinal);
    if (offset === undefined) return [];
    return [recordId === null ? { row: offset + rowNo } : { id: recordId }];
  });
}

/** One column's counts in the kept files, and whether they are exact. */
function columnSummary(
  column: TaskDatasetColumnData,
  offsets: Offsets,
  count: number,
  whole: boolean,
): { summary: ColumnSummary; exact: boolean } {
  const missingRefs = keptRefs(column, offsets);
  const missing = whole ? column.missingCount : missingRefs.length;
  // Without every file the platform's number is too high: count the ones named in the kept files.
  const emptyLists = whole
    ? column.emptyListCount
    : column.missingRecords.filter(
        ({ sourceOrdinal, isEmptyList }) => isEmptyList && offsets.has(sourceOrdinal),
      ).length;
  return {
    summary: {
      types: [...column.types],
      present: count - missing,
      missing,
      emptyLists,
      missingRefs,
    },
    exact: whole || column.missingRecords.length === column.missingCount,
  };
}

function shapeRow({ columns }: TaskDatasetThreadShapeData): ShapeRow {
  return columns.map(({ name, fields }) => [
    name,
    fields === null
      ? null
      : {
          keys: fields.map((field) => [
            field.name,
            {
              text: field.isText,
              turnId: field.isTurnId,
              scalar: field.isScalar,
              filled: field.isFilled,
            },
          ]),
        },
  ]);
}

/** The shapes of the kept files' records: they are the dataset's first ones, in order. */
function keptShapes(content: TaskDatasetContentData, offsets: Offsets): ShapeRow[] {
  const ordinals = content.sources.flatMap(({ ordinal, itemCount }) =>
    Array.from({ length: Math.min(itemCount, content.threadShapes.length) }, () => ordinal),
  );
  return content.threadShapes.filter((_, index) => offsets.has(ordinals[index] ?? 0)).map(shapeRow);
}

/** The files `kept`, by source order, as one summary; null when none stays. */
export function importedSummary(
  content: TaskDatasetContentData,
  kept: readonly number[],
): ImportedSummary | null {
  if (kept.length === 0) return null;
  const sources = content.sources.filter(({ ordinal }) => kept.includes(ordinal));
  const offsets = new Map<number, number>();
  let count = 0;
  for (const { ordinal, itemCount } of sources) {
    offsets.set(ordinal, count);
    count += itemCount;
  }
  const whole = sources.length === content.sources.length;
  const partial = new Set<string>();
  const fields = content.columns.map((column): [string, ColumnSummary] => {
    const { summary, exact } = columnSummary(column, offsets, count, whole);
    if (!exact) partial.add(column.name);
    return [column.name, summary];
  });
  const records = content.records
    .filter(({ sourceOrdinal }) => offsets.has(sourceOrdinal))
    .map((record) => parseRecord(record.content));
  const shapeRows = keptShapes(content, offsets);
  const turnColumns = new Set(
    shapeRows.flatMap((row) => row.flatMap(([name, shape]) => (shape === null ? [] : [name]))),
  );
  const columns = content.columns.map(({ name }) => name);
  return {
    path: content.rowSource,
    files: sources.map(({ name, byteSize }) => ({ name, size: byteSize })),
    summary: {
      count,
      columns,
      fields,
      firstRefs: [],
      objectArrayColumns: columns.filter((column) => turnColumns.has(column)),
      tableRows: records.slice(0, TABLE_ROWS).map(tableRow),
      titleRows: records.slice(0, TITLE_ROWS).map(titleRow),
      shapeRows,
      firstRecord: null,
    },
    partial,
  };
}
