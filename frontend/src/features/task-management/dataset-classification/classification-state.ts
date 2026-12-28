/**
 * The classification and the personal data review of the dataset's new files
 * (dataset-classify design D8; spec dataset-classification). New Task and the
 * basics of a draft task keep the same state in their own stores, so this
 * file holds only the state's shape and the pure changes to it.
 *
 * A file without an entry is all unclassified and not reviewed: an added file
 * needs nothing, and one uploaded again under a new id starts over. Nothing
 * here looks at a column's name or at the task's type (Hard Rule 5).
 */
import {
  TaskDatasetReviewOutcome,
  type TaskDatasetClassification,
} from "@/api/generated/label-suite.schemas";

import { roleOf, type FieldRoles } from "../task-new/field-role";
import type { GuidelineFile } from "../task-new/guidelines/task-new-guidelines-store";

/** What a column can be classified as: the contract's four lists. */
export type ColumnKind = keyof TaskDatasetClassification;

/** The four kinds, in the order the select and the summary list them. */
export const COLUMN_KINDS = [
  "public",
  "answer",
  "split",
  "other",
] as const satisfies readonly ColumnKind[];

/** The three review results, in the order they are shown. */
export const REVIEW_OUTCOMES = [
  TaskDatasetReviewOutcome.no_sensitive_content,
  TaskDatasetReviewOutcome.sensitive_fields_protected,
  TaskDatasetReviewOutcome.deidentified_before_upload,
] as const;

/** One file's personal data review as filled in. */
export interface FileReview {
  /** The chosen result; null until one is chosen. */
  outcome: TaskDatasetReviewOutcome | null;
  /** The basis as typed; nothing is cut. */
  basis: string;
  /** The supporting document, at most one. */
  evidence: GuidelineFile | null;
}

/**
 * The check of a data split column's values over every record: being read by
 * job `jobId`, done, or failed because the file could not be read again.
 */
export type SplitCheck =
  | { status: "checking"; jobId: number }
  | { status: "done"; invalid: number; hasTest: boolean }
  | { status: "failed" };

/** One file's classification and review. */
export interface FileClassification {
  /** The chosen kinds; a column without one is not classified. */
  kinds: ReadonlyMap<string, ColumnKind>;
  /** The checks of columns chosen as the data split, by column. */
  splitChecks: ReadonlyMap<string, SplitCheck>;
  /** The review. */
  review: FileReview;
}

/** Every new file's classification, by file id. */
export interface ClassificationState {
  /** The files something was filled in for. */
  files: ReadonlyMap<string, FileClassification>;
  /** The record source changed and nothing has been classified since. */
  sourceChanged: boolean;
  /** The list title's column that was protected, so the title went back to auto. */
  revertedTitle: string | null;
}

/** A file as the changes below need it: which columns it has. */
export interface FileColumns {
  /** The file's id. */
  id: string;
  /** Its first-level columns. */
  columns: readonly string[];
}

/** One data split column whose values have not been checked. */
export interface SplitColumn {
  /** The file. */
  fileId: string;
  /** The column. */
  column: string;
}

const BLANK_REVIEW: FileReview = { outcome: null, basis: "", evidence: null };

const BLANK_FILE: FileClassification = {
  kinds: new Map(),
  splitChecks: new Map(),
  review: BLANK_REVIEW,
};

/** Nothing classified. */
export const BLANK_CLASSIFICATION: ClassificationState = {
  files: new Map(),
  sourceChanged: false,
  revertedTitle: null,
};

/** The file's classification; blank until something is filled in. */
export function fileClassification(state: ClassificationState, fileId: string): FileClassification {
  return state.files.get(fileId) ?? BLANK_FILE;
}

function changeFile(
  state: ClassificationState,
  fileId: string,
  change: (file: FileClassification) => FileClassification,
): ClassificationState {
  const files = new Map(state.files);
  files.set(fileId, change(fileClassification(state, fileId)));
  return { ...state, files };
}

function changeReview(
  state: ClassificationState,
  fileId: string,
  change: Partial<FileReview>,
): ClassificationState {
  return changeFile(state, fileId, (file) => ({
    ...file,
    review: { ...file.review, ...change },
  }));
}

/** Classifies one column; the note about the changed source goes away. */
export function setColumnKind(
  state: ClassificationState,
  fileId: string,
  column: string,
  kind: ColumnKind,
): ClassificationState {
  const next = changeFile(state, fileId, (file) => ({
    ...file,
    kinds: new Map(file.kinds).set(column, kind),
  }));
  // A column made public again takes the list title's note with it for good.
  return { ...next, sourceChanged: false, revertedTitle: revertedTitle(next) };
}

/** The columns 「其餘都標成「個資或其他」」 would mark: not classified and without a role. */
export function restColumns(
  state: ClassificationState,
  file: FileColumns,
  roles: FieldRoles,
): string[] {
  const { kinds } = fileClassification(state, file.id);
  return file.columns.filter((column) => !kinds.has(column) && roleOf(roles, column) === "unused");
}

/** Marks those columns as personal or other data. */
export function markRestOther(
  state: ClassificationState,
  file: FileColumns,
  roles: FieldRoles,
): ClassificationState {
  return restColumns(state, file, roles).reduce(
    (current, column) => setColumnKind(current, file.id, column, "other"),
    state,
  );
}

/** Copies one file's classification to the others, replacing theirs; no review is copied. */
export function applyToOthers(
  state: ClassificationState,
  fromId: string,
  files: readonly FileColumns[],
): ClassificationState {
  const { kinds } = fileClassification(state, fromId);
  return files
    .filter((file) => file.id !== fromId)
    .reduce(
      (current, target) =>
        changeFile(current, target.id, (file) => ({
          ...file,
          kinds: new Map([...kinds].filter(([column]) => target.columns.includes(column))),
        })),
      state,
    );
}

/** Chooses the review's result. */
export function setReviewOutcome(
  state: ClassificationState,
  fileId: string,
  outcome: TaskDatasetReviewOutcome,
): ClassificationState {
  return changeReview(state, fileId, { outcome });
}

/** Sets the review's basis as typed. */
export function setReviewBasis(
  state: ClassificationState,
  fileId: string,
  basis: string,
): ClassificationState {
  return changeReview(state, fileId, { basis });
}

/** Attaches the supporting document, or removes it with null. */
export function setReviewEvidence(
  state: ClassificationState,
  fileId: string,
  evidence: GuidelineFile | null,
): ClassificationState {
  return changeReview(state, fileId, { evidence });
}

/** Drops a removed file's classification and review; the other files keep theirs. */
export function dropFile(state: ClassificationState, fileId: string): ClassificationState {
  if (!state.files.has(fileId)) return state;
  const files = new Map(state.files);
  files.delete(fileId);
  return { ...state, files };
}

/**
 * Another record source was chosen: every file starts over. The note says so
 * only when something was lost.
 */
export function clearForNewSource(state: ClassificationState): ClassificationState {
  if (state.files.size === 0) return state;
  return { ...BLANK_CLASSIFICATION, sourceChanged: true };
}

/** The data split columns whose values nobody has asked to check yet. */
export function uncheckedSplits(
  state: ClassificationState,
  files: readonly FileColumns[],
): SplitColumn[] {
  return files.flatMap((file) => {
    const { kinds, splitChecks } = fileClassification(state, file.id);
    return file.columns
      .filter((column) => kinds.get(column) === "split" && !splitChecks.has(column))
      .map((column) => ({ fileId: file.id, column }));
  });
}

function setSplitCheck(
  state: ClassificationState,
  { fileId, column }: SplitColumn,
  check: SplitCheck,
): ClassificationState {
  return changeFile(state, fileId, (file) => ({
    ...file,
    splitChecks: new Map(file.splitChecks).set(column, check),
  }));
}

/** Job `jobId` is reading the column's values. */
export function startSplitCheck(
  state: ClassificationState,
  target: SplitColumn,
  jobId: number,
): ClassificationState {
  return setSplitCheck(state, target, { status: "checking", jobId });
}

/**
 * Takes job `jobId`'s answer (null when the file could not be read). An answer
 * nobody waits for any more changes nothing: the file is gone, the source
 * changed, or a later job reads the column.
 */
export function finishSplitCheck(
  state: ClassificationState,
  target: SplitColumn,
  jobId: number,
  result: { invalid: number; hasTest: boolean } | null,
): ClassificationState {
  const current = fileClassification(state, target.fileId).splitChecks.get(target.column);
  if (current?.status !== "checking" || current.jobId !== jobId) return state;
  return setSplitCheck(
    state,
    target,
    result === null
      ? { status: "failed" }
      : { status: "done", invalid: result.invalid, hasTest: result.hasTest },
  );
}

/** True when some file protects `column`, so it cannot be the list title. */
export function isProtected(state: ClassificationState, column: string): boolean {
  return [...state.files.values()].some(({ kinds }) => {
    const kind = kinds.get(column);
    return kind !== undefined && kind !== "public";
  });
}

/** Remembers that protecting `column` put the list title back to auto (ui-design N25). */
export function noteRevertedTitle(state: ClassificationState, column: string): ClassificationState {
  return { ...state, revertedTitle: column };
}

/** The column the N25 note names; null once no file protects it any more. */
export function revertedTitle(state: ClassificationState): string | null {
  const { revertedTitle: column } = state;
  return column !== null && isProtected(state, column) ? column : null;
}
