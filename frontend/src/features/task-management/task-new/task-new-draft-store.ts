/**
 * The New Task page's content, kept outside the component tree so it survives
 * switching tabs (task-new-basics design D4; ui-design §狀態管理). One
 * module-level store, read with `useSyncExternalStore`. It never touches
 * browser storage itself: the save for a reload, kept only for this browser
 * tab and this sign-in since a dataset may hold answers and personal data, goes
 * through `draft-persistence.ts` alone (#762 design D3).
 *
 * `clearTaskNewDraft()` empties it and terminates any Worker still reading;
 * the app clears it once no New Task tab is left (design D4).
 *
 * The store keeps each file's `File` and the Worker's compact summaries,
 * never a parsed file or a record (design D2, revised): another record source
 * or a page of the single-file preview is read again by a fresh Worker.
 *
 * The label settings add (#761 design D3; system-design §狀態): the settings editor's
 * draft, the dataset prefill's status and result, and the item names. The
 * prefill reads every file again for its Output columns on entering the label settings,
 * once per basis (Q4); going back a step or clearing cancels it.
 */
import { useSyncExternalStore } from "react";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import {
  blockWithLimit,
  overFileLimits,
  overRecordLimit,
  type DatasetBlock,
} from "./dataset/dataset-limits";
import {
  createDatasetReader,
  precheckDatasetFile,
  type DatasetJob,
  type DatasetReader,
  type DatasetWorkerFactory,
} from "./dataset/dataset-worker-client";
import type { FileSummary } from "./dataset/analyze-dataset";
import { sourceKey, type SourcePath } from "./dataset/record-source";
import {
  acceptFile,
  BLANK_DRAFT,
  chooseInputType,
  chooseSource,
  currentRoles,
  removeFile,
  type BlockedNote,
  type TaskNewDraft,
  type TaskNewStep,
} from "./draft-transitions";
import { keepChosenSettings, moveToStep, syncEditor, withOutputSetting } from "./draft-settings";
import { missingSummaries, pendingKey, readsFile, type SummaryJob } from "./draft-jobs";
import { receiveSplitCheck } from "./classification/classification-store";
import * as laterSteps from "./draft-later-steps";
import { forgetLostDataset } from "./restore-notice-store";
import * as stepTwo from "./task-new-step-two-store";

export { currentRoles };
export type { TaskNewDraft, TaskNewStep };
export {
  closeDatasetPreview,
  loadMoreDatasetPreview,
  openDatasetPreview,
} from "./task-new-preview-store";
export {
  revertListTitle,
  selectListTitle,
  setDialogueEnabled,
  setDialogueField,
  setFieldRole,
} from "./task-new-field-store";
export {
  editConfigText,
  loadConfigText,
  saveConfigText,
  setConfigFormat,
  setItemName,
} from "./task-new-step-two-store";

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
  const changed = syncEditor(draft, change(draft), options);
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

/** The dataset file `fileName` kept out, as a line below the list. */
function blockedNote(fileName: string, block: DatasetBlock): BlockedNote {
  return { id: newId("note"), fileName, ...block };
}

/** Takes a file out after a Worker looked at it, and says why. */
function blockFile(fileId: string, block: DatasetBlock): void {
  forgetPending(fileId);
  update((current) => {
    const file = current.files.find((entry) => entry.id === fileId);
    if (file === undefined) return current;
    // A file not read yet leaves no trace; a read one starts the roles over.
    const removed =
      file.candidates === null
        ? { ...current, files: current.files.filter((entry) => entry.id !== fileId) }
        : removeFile(current, fileId, options);
    return { ...removed, blockedNotes: [...removed.blockedNotes, blockedNote(file.name, block)] };
  });
}

/** Why a read file's records do not fit beside the other files'; null when they do. */
function recordsBlock(fileId: string, { sourcePath, source }: FileSummary): DatasetBlock | null {
  if (sourcePath === null || source === null) return null;
  const key = sourceKey(sourcePath);
  const others = draft.files.filter((file) => file.id !== fileId);
  const total = others.reduce((sum, file) => sum + (file.summaries.get(key)?.count ?? 0), 0);
  return overRecordLimit(source.count, total, options?.limits ?? null);
}

function maxFileBytes(): number {
  return options?.limits.datasetFileMaxBytes ?? Number.POSITIVE_INFINITY;
}

function createReader(createWorker?: DatasetWorkerFactory): DatasetReader {
  return createDatasetReader({
    createWorker,
    maxBytes: maxFileBytes,
    readLimits: () => ({
      maxColumns: options?.limits.datasetMaxColumns ?? Number.POSITIVE_INFINITY,
      maxRecordBytes: options?.limits.datasetRecordMaxBytes ?? Number.POSITIVE_INFINITY,
    }),
    appendContext: () => {
      const columns = draft.dataset.profile?.columns;
      return draft.sourcePath === null || columns === undefined
        ? null
        : { sourcePath: draft.sourcePath, columns };
    },
    events: {
      progress: (fileId, progress, job) => {
        if (job.kind === "prefill") stepTwo.prefillAnswerProgress(fileId, progress);
        else if (readsFile(job)) updateFile(fileId, { status: "reading", progress });
      },
      analyzing: (fileId, job) => {
        if (readsFile(job)) updateFile(fileId, { status: "analyzing", progress: 100 });
      },
      accepted: (fileId, summary, job) => {
        settle(fileId, job);
        const block = recordsBlock(fileId, summary);
        if (block !== null) {
          blockFile(fileId, block);
          return;
        }
        update((current) => acceptFile(current, fileId, summary, job.kind === "read", options));
      },
      blocked: (fileId, reason, job, n) => {
        settle(fileId, job);
        blockFile(fileId, blockWithLimit(reason, options?.limits ?? null, n));
      },
      prefill: (fileId, summary) => {
        stepTwo.receivePrefillAnswer(fileId, summary);
      },
      splitCheck: (fileId, result, job) => {
        if (job.kind === "splitCheck") receiveSplitCheck(fileId, job.column, job.id, result);
      },
      preview: (fileId, page, job) => {
        update((current) => {
          const shown = current.preview;
          // An answer for a preview closed or reopened since is stale.
          if (shown?.fileId !== fileId || shown.jobId !== job.id) return current;
          if (page === null) return { ...current, preview: { ...shown, count: 0, jobId: null } };
          return {
            ...current,
            preview: {
              ...shown,
              pages: [...shown.pages, page.text],
              count: page.count,
              jobId: null,
            },
          };
        });
      },
    },
  });
}

let reader = createReader();

/**
 * The store's internals for its step-two half (task-new-step-two-store.ts)
 * only: applying a change, the reader and the current options.
 */
export const taskNewStoreInternals = {
  update,
  reader: (): DatasetReader => reader,
  options: (): TaskCreationOptionsData | null => options,
};

/** The current content. */
export function getTaskNewDraft(): TaskNewDraft {
  return draft;
}

/** Subscribes to changes, the startup settings' and the guidelines' too; returns the unsubscribe function. */
export function subscribeTaskNewDraft(listener: () => void): () => void {
  listeners.add(listener);
  const stopLaterSteps = laterSteps.subscribeLaterSteps(listener);
  return () => {
    listeners.delete(listener);
    stopLaterSteps();
  };
}

/** The content, re-rendering on every change. */
export function useTaskNewDraft(): TaskNewDraft {
  return useSyncExternalStore(subscribeTaskNewDraft, getTaskNewDraft);
}

/**
 * Hands the store the creation options its guesses and limits come from. A
 * new language's options switch every still-default setting (Q13).
 */
export function setTaskNewOptions(next: TaskCreationOptionsData): void {
  const previous = options;
  options = next;
  if (previous !== null && previous !== next) stepTwo.switchSettingsLanguage(previous, next);
}

/**
 * True when the page differs from a blank first step (ui-design §狀態管理「未儲存回報」),
 * the startup settings differing from its prefill and anything in the guidelines included.
 */
export function isTaskNewDirty(): boolean {
  return (
    laterSteps.laterStepsDirty() ||
    draft.configEditor.status !== "synced" ||
    draft.taskName !== "" ||
    draft.files.length > 0 ||
    draft.categoryKeys.length > 0 ||
    draft.inputTypeKey !== null ||
    draft.outputTypeKeys.length > 0 ||
    draft.step !== "basicInfo"
  );
}

/**
 * Empties the content and terminates every Worker still reading, the
 * prefill's too; the startup settings, the guidelines and the create attempt are emptied next.
 */
export function clearTaskNewDraft(): void {
  reader.cancelAll();
  pending.clear();
  update(() => BLANK_DRAFT);
  laterSteps.clearLaterSteps();
}

/** For tests: a blank store, optionally with a Worker stand-in. */
export function resetTaskNewDraft(setup: { createWorker?: DatasetWorkerFactory } = {}): void {
  reader.cancelAll();
  pending.clear();
  reader = createReader(setup.createWorker);
  options = null;
  draft = BLANK_DRAFT;
  laterSteps.clearLaterSteps();
}

/** Sets the task name. */
export function setTaskName(taskName: string): void {
  update((current) => ({ ...current, taskName }));
}

/**
 * Moves to a step. Entering the label settings gives each chosen output type without
 * settings its defaults, in the language of that moment (design D5), and
 * starts the dataset prefill; leaving it while the prefill reads cancels it.
 * A dataset chosen again after a reload settles the note about it here.
 */
export function setStep(step: TaskNewStep): void {
  if (step !== "labelConfig" && draft.prefill.status === "reading") stepTwo.stopPrefill();
  if (draft.files.length > 0) forgetLostDataset();
  update((current) => moveToStep(current, step, options));
  if (step === "labelConfig") stepTwo.startPrefillIfNeeded();
  laterSteps.enterLaterStep(step);
}

/** Sets one key of an output type's settings; the others are kept. */
export function setOutputSetting(outputType: string, key: string, value: unknown): void {
  update((current) => withOutputSetting(current, outputType, key, value));
}

/** Sets the chosen categories; output types of a dropped category are dropped too. */
export function setCategoryKeys(categoryKeys: readonly string[]): void {
  const allowed = new Set(
    (options?.categories ?? [])
      .filter((category) => categoryKeys.includes(category.key))
      .flatMap((category) => category.outputTypes.map((type) => type.key)),
  );
  update((current) =>
    keepChosenSettings({
      ...current,
      categoryKeys,
      outputTypeKeys: current.outputTypeKeys.filter((key) => allowed.has(key)),
    }),
  );
}

/**
 * Sets the chosen output types. A dropped type's settings go; a kept type's
 * stay as they are; a new type gets its defaults on entering the label settings.
 */
export function setOutputTypeKeys(outputTypeKeys: readonly string[]): void {
  update((current) => keepChosenSettings({ ...current, outputTypeKeys }));
}

/** Chooses the input type; never-assigned columns are guessed up to its count. */
export function setInputTypeKey(key: string | null): void {
  update((current) => chooseInputType(current, key, options));
}

/** Queues one chosen file; one that is refused before it is read is only named. */
function addDatasetFile(file: File): void {
  const { name, size } = file;
  const reason = precheckDatasetFile(file, maxFileBytes());
  const block =
    reason === null ? overFileLimits(file, draft.files, options?.limits ?? null) : { reason };
  if (block !== null) {
    update((current) => ({
      ...current,
      blockedNotes: [...current.blockedNotes, blockedNote(name, block)],
    }));
    return;
  }
  const id = newId("file");
  const row = { id, file, name, size, status: "queued" as const, progress: 0 };
  update((current) => ({
    ...current,
    files: [...current.files, { ...row, candidates: null, summaries: new Map() }],
  }));
  reader.enqueue(id, file);
}

/** Queues the chosen files; the previous selection's blocked notes go away. */
export function addDatasetFiles(files: readonly File[]): void {
  update((current) => ({ ...current, blockedNotes: [] }));
  files.forEach(addDatasetFile);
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
