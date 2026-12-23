/**
 * The dataset being edited and its pure transitions (task-new-basics design
 * D4; ui-design §狀態管理, §上傳資料集), the same in New Task and in a draft
 * task's basics (dataset-classify design D8). When roles reset and when a
 * guess runs:
 *
 * - The first file read into an empty dataset, or removing any read file:
 *   every source's roles and "assigned" columns are dropped, the best source
 *   is chosen again and guessed once.
 * - Appending a compatible file: nothing is reset or guessed; only the merged
 *   records (missing values, coverage) change.
 * - The first visit to a source: that source is guessed once; a source seen
 *   before gets its own roles back.
 * - Choosing or changing the input type: only never-assigned columns of the
 *   current source are guessed, up to the new count; nothing is taken back.
 *
 * A draft's basics may start with imported files. They fix the record source
 * and decide which columns can have a role; everything else is the same.
 *
 * After any of these the list title and the dialogue proposal are reconciled.
 */
import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import {
  BLANK_CLASSIFICATION,
  clearForNewSource,
  dropFile,
  isProtected,
  noteRevertedTitle,
  type ClassificationState,
} from "../dataset-classification/classification-state";
import { guessInputs } from "./dataset/auto-input-guess";
import type { DatasetBlock } from "./dataset/dataset-limits";
import type { FileSummary } from "./dataset/analyze-dataset";
import type { SourceSummary } from "./dataset/field-profile";
import { sourceKey, type RecordSourceCandidate, type SourcePath } from "./dataset/record-source";
import {
  deriveDataset,
  EMPTY_DATASET,
  type DraftDataset,
  type ImportedSummary,
  type ReadFile,
} from "./draft-dataset";
import {
  detectDialogue,
  reconcileDialogue,
  type DialogueDetection,
  type DialogueMapping,
  type DialogueState,
} from "./field-preview/dialogue-detect";
import {
  AUTO_LIST_TITLE,
  reconcileListTitle,
  type ListTitleState,
} from "./field-preview/list-title";
import { roleOf, type FieldRole, type FieldRoles } from "./field-role";

/** Where one accepted file is in its reading. */
export type DraftFileStatus = "queued" | "reading" | "analyzing" | "ready";

/** One row of the file list. */
export interface DraftFile {
  /** The row's id. */
  id: string;
  /** The file itself, kept for the single-file preview and dropped on clear. */
  file: File;
  /** Its name. */
  name: string;
  /** Its size in bytes. */
  size: number;
  /** Where it is in its reading. */
  status: DraftFileStatus;
  /** The share read, 0–100. */
  progress: number;
  /** The file's record sources with counts, once it has been read; null before. */
  candidates: RecordSourceCandidate[] | null;
  /** Its compact summary per `sourceKey` read so far; null where it gives no records. */
  summaries: ReadonlyMap<string, SourceSummary | null>;
}

/** One line below the file list for a file kept out of the dataset. */
export interface BlockedNote extends DatasetBlock {
  /** The line's id. */
  id: string;
  /** The file's name. */
  fileName: string;
}

/** One record source's roles and the columns ever assigned there. */
export interface SourceRoles {
  /** The roles set; a column without one is unused. */
  roles: ReadonlyMap<string, FieldRole>;
  /** Columns assigned by a guess or by hand; a guess skips them. */
  assigned: ReadonlySet<string>;
}

/**
 * The open single-file preview. The record's JSON arrives a page at a time
 * from a Worker; the page holds only the pages already shown.
 */
export interface DatasetPreview {
  /** The file shown. */
  fileId: string;
  /** The one column shown (「看內容」); null for the whole record. */
  column: string | null;
  /** The pages shown so far, in order. */
  pages: string[];
  /** How many pages the record has; null before the first one arrives. */
  count: number | null;
  /** The job reading the next page; null when none is running. */
  jobId: number | null;
}

/** A stored dialogue mapping, offered whatever the first records show. */
export interface StoredDialogue {
  /** What its selects offer. */
  detection: DialogueDetection;
  /** The stored mapping. */
  mapping: DialogueMapping;
}

/** The part of a page's draft that is about its dataset. */
export interface DatasetDraft {
  /** The chosen input type key. */
  inputTypeKey: string | null;
  /** The accepted files, in the order chosen. */
  files: readonly DraftFile[];
  /** The files kept out by the last selection. */
  blockedNotes: readonly BlockedNote[];
  /** The chosen record source; null without one. */
  sourcePath: SourcePath | null;
  /** Each visited source's roles, by `sourceKey`. */
  sourceRoles: ReadonlyMap<string, SourceRoles>;
  /** The list title choice. */
  listTitle: ListTitleState;
  /** The dialogue proposal. */
  dialogue: DialogueState;
  /** The merged dataset under the chosen source. */
  dataset: DraftDataset;
  /** Every file's column classification and personal data review. */
  classification: ClassificationState;
  /** The single-file preview, while it is open. */
  preview: DatasetPreview | null;
  /** The imported files that stay; none in New Task. */
  imported?: ImportedSummary | null;
  /** Roles stored before the draft had a dataset, put back where its files have the column. */
  storedRoles?: FieldRoles | null;
  /** The stored dialogue mapping, while the files it was made for stay. */
  storedDialogue?: StoredDialogue | null;
}

const NO_ROLES: SourceRoles = { roles: new Map(), assigned: new Set() };

/** The current source's roles. */
export function currentRoles(draft: DatasetDraft): SourceRoles {
  if (draft.sourcePath === null) return NO_ROLES;
  return draft.sourceRoles.get(sourceKey(draft.sourcePath)) ?? NO_ROLES;
}

/** The chosen input type's field count; null when none is chosen. */
export function inputFieldCount(
  draft: DatasetDraft,
  options: TaskCreationOptionsData | null,
): number | null {
  const chosen = options?.inputTypes.find((type) => type.key === draft.inputTypeKey);
  return chosen?.inputFieldCount ?? null;
}

function readFiles(files: readonly DraftFile[]): ReadFile[] {
  return files.flatMap((file) =>
    file.candidates === null
      ? []
      : [{ name: file.name, candidates: file.candidates, summaries: file.summaries }],
  );
}

function datasetOf(draft: DatasetDraft, path: SourcePath | null): DraftDataset {
  return deriveDataset(readFiles(draft.files), path, draft.imported ?? null);
}

/** The current source's columns that no file protects: only these can title an item. */
export function openColumns(draft: DatasetDraft): string[] {
  const columns = draft.dataset.profile?.columns ?? [];
  return columns.filter((column) => !isProtected(draft.classification, column));
}

/**
 * After the classification changed: a list title whose column is protected
 * now goes back to auto, and the classification notes which column it was
 * (ui-design N25).
 */
export function releaseProtectedTitle<D extends DatasetDraft>(draft: D): D {
  const { field } = draft.listTitle;
  if (field === null || !isProtected(draft.classification, field)) return draft;
  return {
    ...draft,
    listTitle: { field: null, stale: true },
    classification: noteRevertedTitle(draft.classification, field),
  };
}

/**
 * What the dialogue section offers for the current roles: the stored mapping
 * while its column has a role that shows it, else what the first records show.
 */
export function dialogueOf(
  draft: DatasetDraft,
  options: TaskCreationOptionsData | null,
): DialogueDetection | null {
  const columns = draft.dataset.profile?.columns ?? [];
  const { roles } = currentRoles(draft);
  const stored = draft.storedDialogue?.detection;
  if (stored !== undefined && columns.includes(stored.column)) {
    const role = roleOf(roles, stored.column);
    if (role === "input" || role === "evidence") return stored;
  }
  const { shapeRows } = draft.dataset.views;
  return detectDialogue(shapeRows, columns, roles, inputFieldCount(draft, options));
}

/** Reconciles the list title and the dialogue proposal with the current roles. */
export function refreshDerived<D extends DatasetDraft>(
  draft: D,
  options: TaskCreationOptionsData | null,
): D {
  const { roles } = currentRoles(draft);
  const detection = dialogueOf(draft, options);
  return {
    ...draft,
    listTitle: reconcileListTitle(draft.listTitle, openColumns(draft), roles),
    dialogue: reconcileDialogue(draft.dialogue, detection),
  };
}

/** Guesses the current source's never-assigned columns. */
function guessCurrent<D extends DatasetDraft>(
  draft: D,
  options: TaskCreationOptionsData | null,
): D {
  // Columns are known only once every file is summarized under the source.
  if (draft.sourcePath === null || options === null || !draft.dataset.complete) return draft;
  const { roles, assigned } = guessInputs({
    columns: draft.dataset.profile?.columns ?? [],
    ...currentRoles(draft),
    rule: options.autoInputGuess,
    inputFieldCount: inputFieldCount(draft, options),
  });
  const sourceRoles = new Map(draft.sourceRoles);
  sourceRoles.set(sourceKey(draft.sourcePath), { roles, assigned });
  return { ...draft, sourceRoles };
}

/** On a source's first visit, the roles stored before there was a dataset, where it has the column. */
function withStoredRoles<D extends DatasetDraft>(draft: D): D {
  const { storedRoles, sourcePath } = draft;
  if (storedRoles == null || sourcePath === null) return draft;
  const columns = draft.dataset.profile?.columns ?? [];
  const roles = new Map([...storedRoles].filter(([column]) => columns.includes(column)));
  const sourceRoles = new Map(draft.sourceRoles);
  sourceRoles.set(sourceKey(sourcePath), { roles, assigned: new Set(roles.keys()) });
  return { ...draft, sourceRoles };
}

/** True when `path` is not the draft's record source. */
function leavesSource({ sourcePath }: DatasetDraft, path: SourcePath | null): boolean {
  if (sourcePath === null) return false;
  return path === null || sourceKey(path) !== sourceKey(sourcePath);
}

/**
 * Chooses `path` (null for none), guessing it on its first visit. Another
 * source has other columns, so every file's classification and review go
 * (spec 03-02 §多個檔案、重新上傳與回上一步 第 4 條).
 */
export function chooseSource<D extends DatasetDraft>(
  draft: D,
  path: SourcePath | null,
  options: TaskCreationOptionsData | null,
): D {
  const chosen = {
    ...draft,
    sourcePath: path,
    dataset: datasetOf(draft, path),
    classification: leavesSource(draft, path)
      ? clearForNewSource(draft.classification)
      : draft.classification,
  };
  return completeSource(chosen, options);
}

/**
 * Brings the dataset up to date with the files' summaries; once every file
 * is summarized under the source, a source visited for the first time is
 * guessed (design D4). Summaries asked of fresh Workers arrive later, so the
 * first visit's guess may wait for them.
 */
export function completeSource<D extends DatasetDraft>(
  draft: D,
  options: TaskCreationOptionsData | null,
): D {
  const next = { ...draft, dataset: datasetOf(draft, draft.sourcePath) };
  const path = next.sourcePath;
  const firstVisit =
    path !== null && next.dataset.complete && !next.sourceRoles.has(sourceKey(path));
  return refreshDerived(firstVisit ? guessCurrent(withStoredRoles(next), options) : next, options);
}

/** Starts the roles over: best source again, every role dropped, guessed once. */
export function redetect<D extends DatasetDraft>(
  draft: D,
  options: TaskCreationOptionsData | null,
): D {
  const read = readFiles(draft.files);
  if (draft.imported != null) {
    return chooseSource({ ...draft, sourceRoles: new Map() }, draft.imported.path, options);
  }
  if (read.length === 0) {
    return refreshDerived(
      {
        ...draft,
        blockedNotes: draft.files.length === 0 ? [] : draft.blockedNotes,
        sourcePath: null,
        sourceRoles: new Map(),
        listTitle: AUTO_LIST_TITLE,
        dataset: EMPTY_DATASET,
        classification: BLANK_CLASSIFICATION,
      },
      options,
    );
  }
  const best = deriveDataset(read, null).candidates[0];
  return chooseSource({ ...draft, sourceRoles: new Map() }, best?.path ?? null, options);
}

/**
 * A Worker summarized a file. On a file's first read into an empty dataset
 * (or one with no source) the roles start over; otherwise the summary joins
 * the file's others and the dataset is brought up to date.
 */
export function acceptFile<D extends DatasetDraft>(
  draft: D,
  fileId: string,
  summary: FileSummary,
  firstRead: boolean,
  options: TaskCreationOptionsData | null,
): D {
  const others = readFiles(draft.files.filter((file) => file.id !== fileId));
  // With imported files the source is theirs, and the new file was read under it.
  const fresh =
    draft.imported == null && (draft.sourcePath === null || (firstRead && others.length === 0));
  const key = summary.sourcePath === null ? null : sourceKey(summary.sourcePath);
  const files = draft.files.map((file) => {
    if (file.id !== fileId) return file;
    const summaries = new Map(file.summaries);
    if (key !== null) summaries.set(key, summary.source);
    return {
      ...file,
      status: "ready" as const,
      progress: 100,
      candidates: file.candidates ?? summary.candidates,
      summaries,
    };
  });
  const next = { ...draft, files };
  return fresh ? redetect(next, options) : completeSource(next, options);
}

/** Removes a file row; removing a read file starts the roles over. */
export function removeFile<D extends DatasetDraft>(
  draft: D,
  fileId: string,
  options: TaskCreationOptionsData | null,
): D {
  const removed = draft.files.find((file) => file.id === fileId);
  const next = {
    ...draft,
    files: draft.files.filter((file) => file.id !== fileId),
    classification: dropFile(draft.classification, fileId),
  };
  if (next.files.length === 0) return redetect({ ...next, blockedNotes: [] }, options);
  return removed !== undefined && removed.candidates !== null ? redetect(next, options) : next;
}

/** Sets one column's role in the current source; the column counts as assigned. */
export function assignRole<D extends DatasetDraft>(
  draft: D,
  column: string,
  role: FieldRole,
  options: TaskCreationOptionsData | null,
): D {
  if (draft.sourcePath === null) return draft;
  const current = currentRoles(draft);
  const roles = new Map(current.roles);
  roles.set(column, role);
  const sourceRoles = new Map(draft.sourceRoles);
  sourceRoles.set(sourceKey(draft.sourcePath), {
    roles,
    assigned: new Set([...current.assigned, column]),
  });
  return refreshDerived({ ...draft, sourceRoles }, options);
}

/** Chooses the input type and fills never-assigned Input columns up to its count. */
export function chooseInputType<D extends DatasetDraft>(
  draft: D,
  key: string | null,
  options: TaskCreationOptionsData | null,
): D {
  return refreshDerived(guessCurrent({ ...draft, inputTypeKey: key }, options), options);
}
