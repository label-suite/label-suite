/**
 * The platform's dataset problems in the page's own words (ui-design §錯誤碼對到
 * 畫面上的字), for New Task and a draft's basics alike. The platform says only
 * where a problem is, by number: a file's name, a column's and a role's are
 * found in what this page sent. Its `message` is never shown, and nothing here
 * names a column of a record's problem or any value.
 */
import type { TFunction } from "i18next";

import type {
  ErrorDetail,
  TaskCreateFields,
  TaskCreationLimits,
  TaskDatasetChange,
} from "@/api/generated/label-suite.schemas";

import { blockWithLimit, type DatasetBlock } from "../task-new/dataset/dataset-limits";
import { blockedText } from "../task-new/dataset/use-blocked-text";
import { guidelineLength } from "../task-new/guidelines/attachment-rules";
import { COLUMN_KINDS } from "./classification-state";
import type { ClassificationPlace } from "./use-classification-text";

/** How many sentences are listed at once; the rest show after these are fixed. */
const LINES_MAX = 5;
const BYTES_PER_MB = 1_048_576;

/** The part of a request the platform's positions point into. */
export type SentDataset = Pick<TaskCreateFields, "fieldRoles" | "listTitle" | "threadFields"> & {
  /** The declarations of the new files, in the order sent. */
  dataset: Pick<TaskDatasetChange, "files">;
};

/** What the positions are turned back into names with. */
export interface DatasetErrorContext {
  /** New Task, or a draft's basics. */
  place: ClassificationPlace;
  /** The options' limits, whose numbers the sentences name. */
  limits: TaskCreationLimits;
  /** How many input columns the task takes, and the name of that choice; null for none. */
  inputs: { name: string; count: number } | null;
  /** What was sent. */
  sent: SentDataset;
  /** The names of the files sent, in order. */
  fileNames: readonly string[];
  /** The names of the supporting documents sent, in order. */
  evidenceNames: readonly string[];
  /** The imported files that stay, by source order; none in New Task. */
  imported: readonly { ordinal: number; name: string }[];
}

/** One of the platform's problems: where and which, never its message. */
export type DatasetProblem = Pick<ErrorDetail, "field" | "code">;

/** What to show. */
export interface DatasetErrorLines {
  /** The sentences, in the platform's order. */
  lines: string[];
  /** Some problem has no sentence, so the page adds that the save did not happen. */
  unnamed: boolean;
}

/** The translations the sentences come from. */
export type DatasetErrorT = TFunction<["taskNew", "taskDetail"]>;

/** What a sentence is written with. */
interface Words {
  t: DatasetErrorT;
  context: DatasetErrorContext;
  number: (value: number) => string;
  blocked: (fileName: string, block: DatasetBlock) => string;
}

/** The same sentence as when the file is chosen. */
const FILE_BLOCKS: Readonly<Record<string, DatasetBlock["reason"]>> = {
  unsupported_format: "format",
  invalid_json: "notJson",
  too_large: "size",
  not_utf8: "encoding",
  columns_differ: "columns",
  too_many_columns: "columnLimit",
};

/** A record's problem, with which record it is. */
const RECORD_KEYS = {
  duplicate_field: "duplicateField",
  unsupported_number: "unsupportedNumber",
  too_deep: "tooDeep",
  invalid_json: "recordNotJson",
  unknown_split: "unknownSplit",
  missing_value: "missingValue",
} as const;

function isRecordCode(code: string): code is keyof typeof RECORD_KEYS {
  return Object.hasOwn(RECORD_KEYS, code);
}

/** The numbers in `field` when it has this shape; null otherwise. */
function positions(field: string, shape: RegExp): number[] | null {
  const match = shape.exec(field);
  return match === null ? null : match.slice(1).filter(Boolean).map(Number);
}

const FILE = /^datasetFiles\.(\d+)$/;
const RECORD = /^datasetFiles\.(\d+)\.records\.(\d+)$/;
const DECLARED = /^payload\.dataset\.files\.(\d+)\./;
const KIND_ITEM = /^payload\.dataset\.files\.\d+\.classification\.(\w+)\.(\d+)$/;
const EVIDENCE = /^reviewEvidence\.(\d+)$/;
const ROLE = /^payload\.fieldRoles\.(\d+)$/;
const THREAD_PART = /^payload\.threadFields\.(\w+)$/;
const IMPORTED = /^dataset\.files\.(\d+)\.records\.(\d+)$/;

/** The `index`-th key of the roles as they were sent: a browser puts "1" before "a". */
function roleColumn(sent: SentDataset, index: number): string | undefined {
  return Object.keys(sent.fieldRoles)[index];
}

function fileLine(name: string, code: string, { t, context, blocked }: Words): string {
  if (code === "duplicate_field") return t("dataset.platform.duplicateFieldOutside", { name });
  if (code === "columns_differ" && context.imported.length > 0) {
    return t("dataset.platform.differsFromImported", { name });
  }
  const reason = Object.hasOwn(FILE_BLOCKS, code) ? FILE_BLOCKS[code] : undefined;
  return reason === undefined
    ? t("dataset.blocked.refused", { name })
    : blocked(name, blockWithLimit(reason, context.limits));
}

function recordLine(name: string, row: number, code: string, words: Words): string {
  const { t, context, number, blocked } = words;
  if (code === "record_too_large") {
    return blocked(name, blockWithLimit("recordSize", context.limits, row));
  }
  return isRecordCode(code)
    ? t(`dataset.platform.${RECORD_KEYS[code]}`, { name, n: number(row) })
    : t("dataset.blocked.refused", { name });
}

/** The protected column with a role at `field`, as the classification itself says it. */
function roleConflict(field: string, file: number, { t, context }: Words): string | null {
  const [, kind, index] = KIND_ITEM.exec(field) ?? [];
  const known = COLUMN_KINDS.find((entry) => entry === kind);
  const lists = context.sent.dataset.files[file]?.classification;
  const column = known === undefined ? undefined : lists?.[known][Number(index)];
  const role = column === undefined ? undefined : context.sent.fieldRoles[column];
  if (column === undefined || role === undefined) return null;
  const values = { column, role: t(`classification.roles.${role}`) };
  return context.place === "wizard"
    ? t("classification.problems.role", values)
    : t("classification.problems.roleAbove", values);
}

/** A problem of a file's review or of its data split, as the classification itself says it. */
function reviewLine(file: number, code: string, { t, context, number }: Words): string | null {
  switch (code) {
    case "several_split_columns":
      return t("classification.problems.severalSplits");
    case "review_contradicts_classification":
      return t("classification.problems.contradiction");
    case "blank":
      return t("classification.problems.basis");
    case "too_long":
      return t("classification.problems.basisTooLong", {
        max: number(context.limits.reviewBasisMaxLength),
        n: number(guidelineLength(context.sent.dataset.files[file]?.review.basis ?? "")),
      });
    default:
      return null;
  }
}

function declaredLine(field: string, file: number, code: string, words: Words): string | null {
  const { t, context } = words;
  const name = context.fileNames[file];
  if (name === undefined) return null;
  const conflict = code === "role_not_public" ? roleConflict(field, file, words) : null;
  if (conflict !== null) return conflict;
  const message = reviewLine(file, code, words);
  if (message === null) return t("dataset.blocked.refused", { name });
  return context.fileNames.length < 2 ? message : t("dataset.blocked.prefixed", { name, message });
}

function evidenceLine(name: string, code: string, { t, context }: Words): string {
  const max = Math.round(context.limits.guidelineAttachmentMaxBytes / BYTES_PER_MB);
  if (code === "unsupported_format") return t("guidelines.rejected.format", { name });
  if (code === "too_large") return t("guidelines.rejected.size", { name, max });
  return t("dataset.blocked.refused", { name });
}

/** The problems of the whole dataset, by code. */
function wholeLine(code: string, { t, context, number }: Words): string | null {
  const { limits, inputs, sent } = context;
  switch (code) {
    case "dataset_required":
      return t("settings.basic.errors.datasetRequired", { ns: "taskDetail" });
    case "too_many_files":
      return t("dataset.platform.tooManyFiles", { max: number(limits.datasetFilesMaxCount) });
    case "too_many_records":
      return t("dataset.platform.tooManyRecords", { max: number(limits.datasetMaxRecords) });
    case "total_too_large": {
      const max = number(limits.datasetTotalMaxBytes / BYTES_PER_MB);
      return t("dataset.platform.totalTooLarge", { max });
    }
    case "too_few_records":
      return t("dataset.platform.tooFewRecords", { min: number(limits.datasetMinRecords) });
    case "unknown_source":
      return t("dataset.platform.filesChanged");
    case "row_source_fixed":
      return t("dataset.platform.rowSourceFixed");
    case "role_not_allowed":
    case "list_title_column":
      return t("fieldPreview.listTitle.reverted");
    case "input_count_mismatch": {
      if (inputs === null) return null;
      const { name, count } = inputs;
      if (context.place === "basics") {
        return t("settings.basic.errors.inputCount", { ns: "taskDetail", name, count });
      }
      const current = Object.values(sent.fieldRoles).filter((role) => role === "input").length;
      return t("conditions.inputCount", { name, count, current });
    }
    default:
      return null;
  }
}

/** A column that cannot be used: protected and missing read the same (design D7). */
function unusableColumn(field: string, { t, context: { sent } }: Words): string | null {
  const [role] = positions(field, ROLE) ?? [];
  const part = THREAD_PART.exec(field)?.[1];
  const fields: Readonly<Record<string, string | null>> = { ...sent.threadFields };
  const column =
    role !== undefined
      ? roleColumn(sent, role)
      : field === "payload.listTitle"
        ? sent.listTitle
        : part === undefined
          ? null
          : fields[part];
  return column == null ? null : t("dataset.platform.unusableColumn", { column });
}

function lineOf({ field, code }: DatasetProblem, words: Words): string | null {
  const { fileNames, evidenceNames } = words.context;
  const [file, row] = positions(field, FILE) ?? positions(field, RECORD) ?? [];
  if (file !== undefined) {
    const name = fileNames[file];
    if (name === undefined) return null;
    return row === undefined ? fileLine(name, code, words) : recordLine(name, row, code, words);
  }
  const [declared] = positions(field, DECLARED) ?? [];
  if (declared !== undefined) return declaredLine(field, declared, code, words);
  const [document] = positions(field, EVIDENCE) ?? [];
  if (document !== undefined) {
    const name = evidenceNames[document];
    return name === undefined ? null : evidenceLine(name, code, words);
  }
  return code === "not_a_column" ? unusableColumn(field, words) : wholeLine(code, words);
}

/**
 * The sentence of a role whose column has no value in an imported record: the
 * platform names the column first and its records right after it.
 */
function importedMissing(
  error: DatasetProblem,
  next: DatasetProblem | undefined,
  { t, context, number }: Words,
): string | null {
  const [role] = positions(error.field, ROLE) ?? [];
  const [ordinal, row] = positions(next?.field ?? "", IMPORTED) ?? [];
  const column = role === undefined ? undefined : roleColumn(context.sent, role);
  const file = context.imported.find((entry) => entry.ordinal === ordinal);
  if (column === undefined || file === undefined || row === undefined) return null;
  return t("dataset.platform.importedMissing", { column, name: file.name, n: number(row) });
}

/** What one sentence stands for: a file's problem is said once, with its first record. */
function problemKey({ field, code }: DatasetProblem): string {
  return `${field.replace(/\.records\.\d+$/, ".records")}|${code}`;
}

/** Writes `errors` in `language`, one sentence per file and problem, five at most. */
export function datasetErrorLines(
  errors: readonly DatasetProblem[],
  context: DatasetErrorContext,
  t: DatasetErrorT,
  language: string,
): DatasetErrorLines {
  const format = new Intl.NumberFormat(language);
  const number = (value: number) => format.format(value);
  const words: Words = { t, context, number, blocked: blockedText(t, language) };
  const lines = new Map<string, string>();
  let unnamed = false;
  errors.forEach((error, index) => {
    // Said together with the column just before it.
    if (IMPORTED.test(error.field)) return;
    const key = problemKey(error);
    if (lines.has(key)) return;
    const line =
      error.code === "missing_value" && ROLE.test(error.field)
        ? importedMissing(error, errors[index + 1], words)
        : lineOf(error, words);
    if (line === null) unnamed = true;
    else lines.set(key, line);
  });
  return { lines: [...new Set(lines.values())].slice(0, LINES_MAX), unnamed };
}
