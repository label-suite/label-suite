/**
 * The New Task draft's state and its pure transitions (task-new-basics design
 * D4; ui-design §狀態管理, §上傳資料集). When roles reset and when a guess runs:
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
 * After any of these the list title and the dialogue proposal are reconciled.
 */
import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { guessInputs } from "./dataset/auto-input-guess";
import type { DatasetReadFailure } from "./dataset/dataset-worker-client";
import { sourceKey, type AcceptedDataset, type SourcePath } from "./dataset/record-source";
import { deriveDataset, EMPTY_DATASET, type DraftDataset, type ReadFile } from "./draft-dataset";
import {
  EMPTY_DIALOGUE,
  detectDialogue,
  reconcileDialogue,
  type DialogueState,
} from "./field-preview/dialogue-detect";
import {
  AUTO_LIST_TITLE,
  reconcileListTitle,
  type ListTitleState,
} from "./field-preview/list-title";
import type { FieldRole } from "./field-role";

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
  /** What the Worker returned, once ready. */
  dataset: AcceptedDataset | null;
}

/** One line below the file list for a file kept out of the dataset. */
export interface BlockedNote {
  /** The line's id. */
  id: string;
  /** The file's name. */
  fileName: string;
  /** Why it was kept out. */
  reason: DatasetReadFailure;
}

/** One record source's roles and the columns ever assigned there. */
export interface SourceRoles {
  /** The roles set; a column without one is unused. */
  roles: ReadonlyMap<string, FieldRole>;
  /** Columns assigned by a guess or by hand; a guess skips them. */
  assigned: ReadonlySet<string>;
}

/** Everything step one keeps across mounts (ui-design §狀態管理). */
export interface TaskNewDraft {
  /** The current step. */
  step: 1 | 2;
  /** The task name as typed. */
  taskName: string;
  /** The chosen category keys. */
  categoryKeys: readonly string[];
  /** The chosen input type key. */
  inputTypeKey: string | null;
  /** The chosen output type keys. */
  outputTypeKeys: readonly string[];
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
}

const NO_ROLES: SourceRoles = { roles: new Map(), assigned: new Set() };

/** A blank first step. */
export const BLANK_DRAFT: TaskNewDraft = {
  step: 1,
  taskName: "",
  categoryKeys: [],
  inputTypeKey: null,
  outputTypeKeys: [],
  files: [],
  blockedNotes: [],
  sourcePath: null,
  sourceRoles: new Map(),
  listTitle: AUTO_LIST_TITLE,
  dialogue: EMPTY_DIALOGUE,
  dataset: EMPTY_DATASET,
};

/** The current source's roles. */
export function currentRoles(draft: TaskNewDraft): SourceRoles {
  if (draft.sourcePath === null) return NO_ROLES;
  return draft.sourceRoles.get(sourceKey(draft.sourcePath)) ?? NO_ROLES;
}

/** The chosen input type's field count; null when none is chosen. */
export function inputFieldCount(
  draft: TaskNewDraft,
  options: TaskCreationOptionsData | null,
): number | null {
  const chosen = options?.inputTypes.find((type) => type.key === draft.inputTypeKey);
  return chosen?.inputFieldCount ?? null;
}

function readFiles(files: readonly DraftFile[]): ReadFile[] {
  return files.flatMap((file) =>
    file.status === "ready" && file.dataset !== null
      ? [{ name: file.name, dataset: file.dataset }]
      : [],
  );
}

/** Reconciles the list title and the dialogue proposal with the current roles. */
export function refreshDerived(
  draft: TaskNewDraft,
  options: TaskCreationOptionsData | null,
): TaskNewDraft {
  const columns = draft.dataset.profile?.columns ?? [];
  const { roles } = currentRoles(draft);
  const detection = detectDialogue(
    draft.dataset.records,
    columns,
    roles,
    inputFieldCount(draft, options),
  );
  return {
    ...draft,
    listTitle: reconcileListTitle(draft.listTitle, columns, roles),
    dialogue: reconcileDialogue(draft.dialogue, detection),
  };
}

/** Guesses the current source's never-assigned columns. */
function guessCurrent(draft: TaskNewDraft, options: TaskCreationOptionsData | null): TaskNewDraft {
  if (draft.sourcePath === null || options === null) return draft;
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

/** Chooses `path` (null for none), guessing it on its first visit. */
export function chooseSource(
  draft: TaskNewDraft,
  path: SourcePath | null,
  options: TaskCreationOptionsData | null,
): TaskNewDraft {
  const chosen = {
    ...draft,
    sourcePath: path,
    dataset: deriveDataset(readFiles(draft.files), path),
  };
  const firstVisit = path !== null && !draft.sourceRoles.has(sourceKey(path));
  return refreshDerived(firstVisit ? guessCurrent(chosen, options) : chosen, options);
}

/** Starts the roles over: best source again, every role dropped, guessed once. */
export function redetect(
  draft: TaskNewDraft,
  options: TaskCreationOptionsData | null,
): TaskNewDraft {
  const read = readFiles(draft.files);
  if (read.length === 0) {
    return refreshDerived(
      {
        ...draft,
        blockedNotes: draft.files.length === 0 ? [] : draft.blockedNotes,
        sourcePath: null,
        sourceRoles: new Map(),
        listTitle: AUTO_LIST_TITLE,
        dataset: EMPTY_DATASET,
      },
      options,
    );
  }
  const best = deriveDataset(read, null).candidates[0];
  return chooseSource({ ...draft, sourceRoles: new Map() }, best?.path ?? null, options);
}

/** A file finished reading and was accepted. */
export function acceptFile(
  draft: TaskNewDraft,
  fileId: string,
  dataset: AcceptedDataset,
  options: TaskCreationOptionsData | null,
): TaskNewDraft {
  const fresh = readFiles(draft.files).length === 0 || draft.sourcePath === null;
  const files = draft.files.map((file) =>
    file.id === fileId ? { ...file, status: "ready" as const, progress: 100, dataset } : file,
  );
  const next = { ...draft, files };
  if (fresh) return redetect(next, options);
  return refreshDerived(
    { ...next, dataset: deriveDataset(readFiles(files), draft.sourcePath) },
    options,
  );
}

/** Removes a file row; removing a read file starts the roles over. */
export function removeFile(
  draft: TaskNewDraft,
  fileId: string,
  options: TaskCreationOptionsData | null,
): TaskNewDraft {
  const removed = draft.files.find((file) => file.id === fileId);
  const next = { ...draft, files: draft.files.filter((file) => file.id !== fileId) };
  if (next.files.length === 0) return redetect({ ...next, blockedNotes: [] }, options);
  return removed?.status === "ready" ? redetect(next, options) : next;
}

/** Sets one column's role in the current source; the column counts as assigned. */
export function assignRole(
  draft: TaskNewDraft,
  column: string,
  role: FieldRole,
  options: TaskCreationOptionsData | null,
): TaskNewDraft {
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
export function chooseInputType(
  draft: TaskNewDraft,
  key: string | null,
  options: TaskCreationOptionsData | null,
): TaskNewDraft {
  return refreshDerived(guessCurrent({ ...draft, inputTypeKey: key }, options), options);
}
