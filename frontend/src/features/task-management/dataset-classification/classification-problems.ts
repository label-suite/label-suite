/**
 * What still keeps the dataset from being complete (dataset-classify design
 * D9; spec 03-02 §什麼時候才能離開欄位分類): one pure result that the file
 * buttons, the cells, the page's banner and 「下一步」 all read, so they cannot
 * disagree. The platform checks the same again when the dataset is sent.
 *
 * A cell shows one problem, the first of: not classified, protected although
 * it has a role, a second data split, values that are no split. The first
 * problem of all follows the page: file by file, the columns in table order,
 * then the review's result and its basis.
 */
import { roleOf, type FieldRole, type FieldRoles } from "../task-new/field-role";
import { guidelineLength } from "../task-new/guidelines/attachment-rules";
import type { ClassificationFile } from "./classification-files";
import {
  fileClassification,
  type ClassificationState,
  type ColumnKind,
  type FileClassification,
  type FileReview,
} from "./classification-state";

/** What is wrong with one column. */
export type ColumnProblem =
  | { kind: "unclassified"; column: string }
  | { kind: "role"; column: string; role: Exclude<FieldRole, "unused"> }
  | { kind: "severalSplits"; column: string }
  | { kind: "splitValues"; column: string; count: number }
  | { kind: "splitUnreadable"; column: string };

/** What is wrong with a file's review. */
export type ReviewProblem =
  | { kind: "outcome" }
  | { kind: "contradiction" }
  | { kind: "basis" }
  | { kind: "basisTooLong"; length: number; max: number };

/** A problem with the file it is in, for the page's banner. */
export type ClassificationProblem = (ColumnProblem | ReviewProblem) & { fileName: string };

/** One file's result. */
export interface FileCheck {
  /** The file's id. */
  id: string;
  /** Its name. */
  name: string;
  /** How many columns have each kind, and how many none. */
  counts: Readonly<Record<ColumnKind | "unclassified", number>>;
  /** The problem of each column that has one, in table order. */
  columns: ReadonlyMap<string, ColumnProblem>;
  /** Data split columns whose values are still being checked. */
  checking: ReadonlySet<string>;
  /** The review's problems, by the field they belong to. */
  review: { outcome: ReviewProblem | null; basis: ReviewProblem | null };
  /** Every column has a kind. */
  classified: boolean;
  /** Some kind does not go with the column's role or values (「分類有問題」). */
  conflict: boolean;
  /** The review has no problem. */
  reviewed: boolean;
  /** Nothing of this file holds 「下一步」. */
  complete: boolean;
  /**
   * The hint about a file without an answer column, which holds nothing back:
   * `withTest` when its data split has a test record. Null while columns are
   * still unclassified, since one of them may become the answer.
   */
  noAnswer: "plain" | "withTest" | null;
}

/** The result for the page. */
export interface ClassificationCheck {
  /** Every file's result, in file order. */
  files: readonly FileCheck[];
  /** The first problem, for the banner; null for none. */
  first: ClassificationProblem | null;
  /** Every file is complete. */
  complete: boolean;
}

/** What the result is computed from. */
export interface ClassificationInput {
  /** The files to classify, in order. */
  files: readonly ClassificationFile[];
  /** What has been filled in. */
  state: ClassificationState;
  /** The columns' roles from the basics. */
  roles: FieldRoles;
  /** The options' `limits.reviewBasisMaxLength`. */
  basisMaxLength: number;
}

function splitProblem(column: string, filled: FileClassification): ColumnProblem | null {
  const check = filled.splitChecks.get(column);
  if (check?.status === "failed") return { kind: "splitUnreadable", column };
  if (check?.status !== "done" || check.invalid === 0) return null;
  return { kind: "splitValues", column, count: check.invalid };
}

function columnProblem(
  column: string,
  filled: FileClassification,
  roles: FieldRoles,
  splits: number,
): ColumnProblem | null {
  const kind = filled.kinds.get(column);
  if (kind === undefined) return { kind: "unclassified", column };
  if (kind === "public") return null;
  const role = roleOf(roles, column);
  if (role !== "unused") return { kind: "role", column, role };
  if (kind !== "split") return null;
  return splits > 1 ? { kind: "severalSplits", column } : splitProblem(column, filled);
}

function reviewProblems(
  review: FileReview,
  hasProtected: boolean,
  max: number,
): FileCheck["review"] {
  const contradicts = review.outcome === "sensitive_fields_protected" && !hasProtected;
  const length = guidelineLength(review.basis.trim());
  return {
    outcome:
      review.outcome === null
        ? { kind: "outcome" }
        : contradicts
          ? { kind: "contradiction" }
          : null,
    basis:
      length === 0
        ? { kind: "basis" }
        : length > max
          ? { kind: "basisTooLong", length, max }
          : null,
  };
}

function countKinds(names: readonly string[], filled: FileClassification): FileCheck["counts"] {
  const counts = { public: 0, answer: 0, split: 0, other: 0, unclassified: 0 };
  for (const name of names) counts[filled.kinds.get(name) ?? "unclassified"] += 1;
  return counts;
}

function noAnswerHint(
  counts: FileCheck["counts"],
  names: readonly string[],
  filled: FileClassification,
): FileCheck["noAnswer"] {
  if (counts.answer > 0 || counts.unclassified > 0) return null;
  const hasTest = names.some((name) => {
    const check = filled.splitChecks.get(name);
    return filled.kinds.get(name) === "split" && check?.status === "done" && check.hasTest;
  });
  return hasTest ? "withTest" : "plain";
}

function checkFile(file: ClassificationFile, input: ClassificationInput): FileCheck {
  const filled = fileClassification(input.state, file.id);
  const names = file.columns.map((column) => column.name);
  const counts = countKinds(names, filled);
  const columns = new Map<string, ColumnProblem>();
  const checking = new Set<string>();
  for (const name of names) {
    const problem = columnProblem(name, filled, input.roles, counts.split);
    if (problem !== null) columns.set(name, problem);
    else if (filled.kinds.get(name) === "split" && filled.splitChecks.get(name)?.status !== "done")
      checking.add(name);
  }
  const review = reviewProblems(
    filled.review,
    counts.answer + counts.split + counts.other > 0,
    input.basisMaxLength,
  );
  const reviewed = review.outcome === null && review.basis === null;
  return {
    id: file.id,
    name: file.name,
    counts,
    columns,
    checking,
    review,
    classified: counts.unclassified === 0,
    conflict: [...columns.values()].some((problem) => problem.kind !== "unclassified"),
    reviewed,
    complete: columns.size === 0 && checking.size === 0 && reviewed,
    noAnswer: noAnswerHint(counts, names, filled),
  };
}

/** A file's first problem in page order; null for none. */
export function firstFileProblem(file: FileCheck): ClassificationProblem | null {
  const [column] = file.columns.values();
  const problem = column ?? file.review.outcome ?? file.review.basis;
  return problem === null ? null : { ...problem, fileName: file.name };
}

/** Checks every file. */
export function checkClassification(input: ClassificationInput): ClassificationCheck {
  const files = input.files.map((file) => checkFile(file, input));
  let first: ClassificationProblem | null = null;
  for (const file of files) first ??= firstFileProblem(file);
  return { files, first, complete: files.length > 0 && files.every((file) => file.complete) };
}
