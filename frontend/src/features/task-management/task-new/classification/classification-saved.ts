/**
 * The column classification in New Task's save for a reload (dataset-classify
 * design D10; spec dataset-classification 「重新整理後還原分類與審查」): one entry
 * per dataset file, by position, since a reload gives the files new ids. The
 * supporting documents are kept apart, like every other `File`. The check of
 * a data split's values is not kept; it is run again.
 *
 * A save comes from browser storage, so it is read back as `unknown`.
 */
import type { TaskDatasetReviewOutcome } from "@/api/generated/label-suite.schemas";

import {
  BLANK_CLASSIFICATION,
  COLUMN_KINDS,
  REVIEW_OUTCOMES,
  type ClassificationState,
  type ColumnKind,
  type FileClassification,
} from "../../dataset-classification/classification-state";
import { attachmentKind } from "../guidelines/attachment-rules";

/** What is kept of one file. */
export interface SavedFileClassification {
  /** The chosen kinds. */
  kinds: ReadonlyMap<string, ColumnKind>;
  /** The review's result. */
  outcome: TaskDatasetReviewOutcome | null;
  /** The review's basis as typed. */
  basis: string;
  /** Its document's position among the saved documents; null without one. */
  evidence: number | null;
}

/** What is kept of the classification. */
export interface SavedClassification {
  /** One entry per dataset file, in order; null for a file nothing was filled in for. */
  files: (SavedFileClassification | null)[];
  /** The note about the changed record source. */
  sourceChanged: boolean;
  /** The column the list title lost by being protected. */
  revertedTitle: string | null;
}

/** Nothing kept, as in a save of the page before it had this step. */
export const NOTHING_CLASSIFIED: SavedClassification = {
  files: [],
  sourceChanged: false,
  revertedTitle: null,
};

/** The supporting documents of `fileIds`, in file order. */
export function evidenceFiles(state: ClassificationState, fileIds: readonly string[]): File[] {
  return fileIds.flatMap((id) => {
    const evidence = state.files.get(id)?.review.evidence;
    return evidence == null ? [] : [evidence.file];
  });
}

/** The classification of `fileIds` as it is saved. */
export function toSavedClassification(
  state: ClassificationState,
  fileIds: readonly string[],
): SavedClassification {
  let documents = 0;
  const files = fileIds.map((id): SavedFileClassification | null => {
    const file = state.files.get(id);
    if (file === undefined) return null;
    const { outcome, basis, evidence } = file.review;
    const position = evidence === null ? null : documents;
    if (evidence !== null) documents += 1;
    return { kinds: file.kinds, outcome, basis, evidence: position };
  });
  return { files, sourceChanged: state.sourceChanged, revertedTitle: state.revertedTitle };
}

/** What a reload brings back. */
export interface RestoredClassification {
  /** The state for the files' new ids. */
  state: ClassificationState;
  /** The files whose document was not stored, by new id. */
  evidenceLost: ReadonlySet<string>;
}

/**
 * Puts `saved` back for the files' new ids (null for a file that did not come
 * back), with the documents, or null when they were not stored.
 */
export function restoreClassification(
  saved: SavedClassification,
  fileIds: readonly (string | null)[],
  documents: readonly File[] | null,
): RestoredClassification {
  const files = new Map<string, FileClassification>();
  const evidenceLost = new Set<string>();
  saved.files.forEach((file, index) => {
    const id = fileIds[index] ?? null;
    if (file === null || id === null) return;
    const document = file.evidence === null ? undefined : documents?.[file.evidence];
    if (file.evidence !== null && document === undefined) evidenceLost.add(id);
    files.set(id, {
      kinds: file.kinds,
      splitChecks: new Map(),
      review: {
        outcome: file.outcome,
        basis: file.basis,
        evidence:
          document === undefined
            ? null
            : { id: "evidence", file: document, kind: attachmentKind(document.name) },
      },
    });
  });
  const { sourceChanged, revertedTitle } = saved;
  return { state: { ...BLANK_CLASSIFICATION, files, sourceChanged, revertedTitle }, evidenceLost };
}

type Unknowns = Readonly<Record<string, unknown>>;

function isObject(value: unknown): value is Unknowns {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseKinds(value: unknown): Map<string, ColumnKind> | null {
  if (!(value instanceof Map)) return null;
  const kinds = new Map<string, ColumnKind>();
  for (const [column, saved] of value) {
    const kind = COLUMN_KINDS.find((known) => known === saved);
    if (typeof column !== "string" || kind === undefined) return null;
    kinds.set(column, kind);
  }
  return kinds;
}

function parseFile(value: unknown): SavedFileClassification | null {
  if (!isObject(value)) return null;
  const kinds = parseKinds(value.kinds);
  const { basis, evidence } = value;
  const outcome = REVIEW_OUTCOMES.find((known) => known === value.outcome) ?? null;
  if (kinds === null || typeof basis !== "string") return null;
  if (outcome === null && value.outcome !== null) return null;
  if (evidence !== null && typeof evidence !== "number") return null;
  return { kinds, outcome, basis, evidence };
}

/** The saved classification; null when any part of it does not read back. */
export function parseSavedClassification(value: unknown): SavedClassification | null {
  if (!isObject(value) || !Array.isArray(value.files)) return null;
  const { sourceChanged, revertedTitle } = value;
  if (typeof sourceChanged !== "boolean") return null;
  if (revertedTitle !== null && typeof revertedTitle !== "string") return null;
  const files: (SavedFileClassification | null)[] = [];
  for (const entry of value.files) {
    const file = parseFile(entry);
    if (file === null && entry !== null) return null;
    files.push(file);
  }
  return { files, sourceChanged, revertedTitle };
}
