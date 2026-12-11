/**
 * The New Task page's content, kept outside the component tree so it survives
 * switching tabs (task-new-basics design D4; ui-design §狀態管理). One
 * module-level store, read with `useSyncExternalStore`; it lives only in
 * memory and never touches sessionStorage, localStorage or IndexedDB, since
 * a dataset may hold answers and personal data.
 *
 * `clearTaskNewDraft()` empties it and terminates any Worker still reading;
 * the app clears it once no New Task tab is left (design D4).
 *
 * The store keeps each file's `File` and the Worker's compact summaries,
 * never a parsed file (design D2, revised): another record source or a
 * preview the summaries cannot answer is read again by a fresh Worker.
 */
import { useSyncExternalStore } from "react";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { previewJson } from "./dataset/analyze-dataset";
import {
  createDatasetReader,
  type DatasetJob,
  type DatasetReader,
  type DatasetWorkerFactory,
} from "./dataset/dataset-worker-client";
import { sourceKey, type SourcePath } from "./dataset/record-source";
import {
  acceptFile,
  assignRole,
  BLANK_DRAFT,
  chooseInputType,
  chooseSource,
  currentRoles,
  inputFieldCount,
  refreshDerived,
  removeFile,
  type TaskNewDraft,
} from "./draft-transitions";
import { missingSummaries, pendingKey, type SummaryJob } from "./draft-jobs";
import {
  declineDialogue,
  detectDialogue,
  restartDialogue,
  setDialogueMapping,
  type DialogueMapping,
} from "./field-preview/dialogue-detect";
import type { FieldRole } from "./field-role";

export { currentRoles };
export type { TaskNewDraft };

let draft: TaskNewDraft = BLANK_DRAFT;
let options: TaskCreationOptionsData | null = null;
let nextId = 0;
const listeners = new Set<() => void>();
/** Summaries asked of a Worker and not yet answered, by `pendingKey`. */
const pending = new Set<string>();

/**
 * Applies a change, then asks for any summary the chosen source still lacks.
 * The jobs are queued only after the change is published, since a Worker may
 * answer at once and change the draft again.
 */
function update(change: (current: TaskNewDraft) => TaskNewDraft): void {
  const changed = change(draft);
  const { draft: next, jobs } = missingSummaries(changed, pending);
  if (next === draft) return;
  draft = next;
  for (const listener of listeners) listener();
  for (const job of jobs) askSummary(job);
}

function askSummary(job: SummaryJob): void {
  pending.add(pendingKey(job.fileId, job.sourcePath));
  reader.enqueue(job.fileId, job.file, { kind: "summarize", sourcePath: job.sourcePath });
}

/** The job's pending mark, cleared once it has answered. */
function settle(fileId: string, job: DatasetJob): void {
  if (job.kind === "summarize") pending.delete(pendingKey(fileId, job.sourcePath));
}

function forgetPending(fileId: string): void {
  for (const key of pending) if (key.startsWith(`${fileId}|`)) pending.delete(key);
}

function newId(prefix: string): string {
  nextId += 1;
  return `${prefix}-${String(nextId)}`;
}

function updateFile(fileId: string, change: Partial<TaskNewDraft["files"][number]>): void {
  update((current) => ({
    ...current,
    files: current.files.map((file) => (file.id === fileId ? { ...file, ...change } : file)),
  }));
}

function createReader(createWorker?: DatasetWorkerFactory): DatasetReader {
  return createDatasetReader({
    createWorker,
    maxBytes: () => options?.limits.datasetFileMaxBytes ?? Number.POSITIVE_INFINITY,
    appendContext: () => {
      const columns = draft.dataset.profile?.columns;
      return draft.sourcePath === null || columns === undefined
        ? null
        : { sourcePath: draft.sourcePath, columns };
    },
    events: {
      progress: (fileId, progress, job) => {
        if (job.kind !== "preview") updateFile(fileId, { status: "reading", progress });
      },
      analyzing: (fileId, job) => {
        if (job.kind !== "preview") updateFile(fileId, { status: "analyzing", progress: 100 });
      },
      accepted: (fileId, summary, job) => {
        settle(fileId, job);
        update((current) => acceptFile(current, fileId, summary, job.kind === "read", options));
      },
      blocked: (fileId, reason, job) => {
        settle(fileId, job);
        forgetPending(fileId);
        update((current) => {
          const file = current.files.find((entry) => entry.id === fileId);
          if (file === undefined) return current;
          // A file not read yet leaves no trace; a read one starts the roles over.
          const removed =
            file.candidates === null
              ? { ...current, files: current.files.filter((entry) => entry.id !== fileId) }
              : removeFile(current, fileId, options);
          return {
            ...removed,
            blockedNotes: [
              ...removed.blockedNotes,
              { id: newId("note"), fileName: file.name, reason },
            ],
          };
        });
      },
      preview: (fileId, text) => {
        update((current) =>
          current.preview?.fileId === fileId
            ? { ...current, preview: { fileId, text, loading: false } }
            : current,
        );
      },
    },
  });
}

let reader = createReader();

/** The current content. */
export function getTaskNewDraft(): TaskNewDraft {
  return draft;
}

/** Subscribes to changes; returns the unsubscribe function. */
export function subscribeTaskNewDraft(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The content, re-rendering on every change. */
export function useTaskNewDraft(): TaskNewDraft {
  return useSyncExternalStore(subscribeTaskNewDraft, getTaskNewDraft);
}

/** Hands the store the creation options its guesses and limits come from. */
export function setTaskNewOptions(next: TaskCreationOptionsData): void {
  options = next;
}

/** True when the page differs from a blank first step (ui-design §狀態管理「未儲存回報」). */
export function isTaskNewDirty(): boolean {
  return (
    draft.taskName !== "" ||
    draft.files.length > 0 ||
    draft.categoryKeys.length > 0 ||
    draft.inputTypeKey !== null ||
    draft.outputTypeKeys.length > 0 ||
    draft.step !== 1
  );
}

/** Empties the content and terminates every Worker still reading. */
export function clearTaskNewDraft(): void {
  reader.cancelAll();
  pending.clear();
  update(() => BLANK_DRAFT);
}

/** For tests: a blank store, optionally with a Worker stand-in. */
export function resetTaskNewDraft(setup: { createWorker?: DatasetWorkerFactory } = {}): void {
  reader.cancelAll();
  pending.clear();
  reader = createReader(setup.createWorker);
  options = null;
  draft = BLANK_DRAFT;
}

/** Sets the task name. */
export function setTaskName(taskName: string): void {
  update((current) => ({ ...current, taskName }));
}

/** Moves to a step. */
export function setStep(step: 1 | 2): void {
  update((current) => ({ ...current, step }));
}

/** Sets the chosen categories; output types of a dropped category are dropped too. */
export function setCategoryKeys(categoryKeys: readonly string[]): void {
  const allowed = new Set(
    (options?.categories ?? [])
      .filter((category) => categoryKeys.includes(category.key))
      .flatMap((category) => category.outputTypes.map((type) => type.key)),
  );
  update((current) => ({
    ...current,
    categoryKeys,
    outputTypeKeys: current.outputTypeKeys.filter((key) => allowed.has(key)),
  }));
}

/** Sets the chosen output types. */
export function setOutputTypeKeys(outputTypeKeys: readonly string[]): void {
  update((current) => ({ ...current, outputTypeKeys }));
}

/** Chooses the input type; never-assigned columns are guessed up to its count. */
export function setInputTypeKey(key: string | null): void {
  update((current) => chooseInputType(current, key, options));
}

/** Queues the chosen files; the previous selection's blocked notes go away. */
export function addDatasetFiles(files: readonly File[]): void {
  update((current) => ({ ...current, blockedNotes: [] }));
  for (const file of files) {
    const id = newId("file");
    update((current) => ({
      ...current,
      files: [
        ...current.files,
        {
          id,
          file,
          name: file.name,
          size: file.size,
          status: "queued",
          progress: 0,
          candidates: null,
          summaries: new Map(),
        },
      ],
    }));
    const blocked = reader.enqueue(id, file);
    if (blocked !== null) {
      update((current) => ({
        ...current,
        files: current.files.filter((entry) => entry.id !== id),
        blockedNotes: [
          ...current.blockedNotes,
          { id: newId("note"), fileName: file.name, reason: blocked },
        ],
      }));
    }
  }
}

/** Removes a file, cancelling it if it is still being read. */
export function removeDatasetFile(fileId: string): void {
  reader.cancel(fileId);
  forgetPending(fileId);
  update((current) => removeFile(current, fileId, options));
}

/** Chooses a record source; a source seen before gets its roles back. */
export function setRecordSource(path: SourcePath): void {
  if (draft.sourcePath !== null && sourceKey(draft.sourcePath) === sourceKey(path)) return;
  update((current) => chooseSource(current, path, options));
}

/** Sets a column's role in the current source. */
export function setFieldRole(column: string, role: FieldRole): void {
  update((current) => assignRole(current, column, role, options));
}

/** Chooses the list title field (null for auto); the fall-back notice goes away. */
export function selectListTitle(field: string | null): void {
  update((current) => ({ ...current, listTitle: { field, stale: false } }));
}

/** Ticks or unticks the dialogue proposal. */
export function setDialogueEnabled(enabled: boolean): void {
  update((current) => {
    if (!enabled) return { ...current, dialogue: declineDialogue(current.dialogue) };
    const columns = current.dataset.profile?.columns ?? [];
    const detection = detectDialogue(
      current.dataset.sample,
      columns,
      currentRoles(current).roles,
      inputFieldCount(current, options),
    );
    return refreshDerived(
      { ...current, dialogue: restartDialogue(current.dialogue, detection) },
      options,
    );
  });
}

/** Changes one dialogue mapping by hand. */
export function setDialogueField(part: keyof DialogueMapping, value: string | null): void {
  update((current) => ({
    ...current,
    dialogue: setDialogueMapping(current.dialogue, part, value),
  }));
}

/**
 * Opens the single-file preview. The first record under the current source
 * comes from the file's summary when it has one; otherwise a fresh Worker
 * reads the file and picks the record (the fallback of spec 「預覽單一檔案的
 * 第一筆紀錄」).
 */
export function openDatasetPreview(fileId: string): void {
  const file = draft.files.find((entry) => entry.id === fileId);
  if (file === undefined) return;
  const path = draft.sourcePath;
  const first = path === null ? undefined : file.summaries.get(sourceKey(path))?.sample[0];
  if (first !== undefined) {
    update((current) => ({
      ...current,
      preview: { fileId, text: previewJson(first), loading: false },
    }));
    return;
  }
  update((current) => ({ ...current, preview: { fileId, text: null, loading: true } }));
  reader.enqueue(fileId, file.file, { kind: "preview", sourcePath: path });
}

/** Closes the single-file preview. */
export function closeDatasetPreview(): void {
  update((current) => ({ ...current, preview: null }));
}
