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

import type { DatasetWorkerFactory } from "./dataset/dataset-worker-client";
import type { SourcePath } from "./dataset/record-source";
import { DatasetEditing } from "./dataset-editing";
import {
  BLANK_DRAFT,
  chooseInputType,
  currentRoles,
  type TaskNewDraft,
  type TaskNewStep,
} from "./draft-transitions";
import { keepChosenSettings, moveToStep, syncEditor, withOutputSetting } from "./draft-settings";
import type { DialogueMapping } from "./field-preview/dialogue-detect";
import type { FieldRole } from "./field-role";
import * as laterSteps from "./draft-later-steps";
import { forgetLostDataset } from "./restore-notice-store";
import * as stepTwo from "./task-new-step-two-store";

export { currentRoles };
export type { TaskNewDraft, TaskNewStep };
export {
  editConfigText,
  loadConfigText,
  saveConfigText,
  setConfigFormat,
  setItemName,
} from "./task-new-step-two-store";

let draft: TaskNewDraft = BLANK_DRAFT;
let options: TaskCreationOptionsData | null = null;
const listeners = new Set<() => void>();

function createEditing(createWorker?: DatasetWorkerFactory): DatasetEditing<TaskNewDraft> {
  return new DatasetEditing<TaskNewDraft>({
    get: () => draft,
    set: (next) => {
      draft = next;
      for (const listener of listeners) listener();
    },
    options: () => options,
    createWorker,
    sync: (before, after) => syncEditor(before, after, options),
    prefill: {
      progress: (fileId, percent) => {
        stepTwo.prefillAnswerProgress(fileId, percent);
      },
      answer: (fileId, summary) => {
        stepTwo.receivePrefillAnswer(fileId, summary);
      },
    },
  });
}

let editing = createEditing();

function update(change: (current: TaskNewDraft) => TaskNewDraft): void {
  editing.update(change);
}

/** The store's internals for the page's other stores only: the dataset's editing and the options. */
export const taskNewStoreInternals = {
  update,
  reader: () => editing.reader,
  dataset: (): DatasetEditing<TaskNewDraft> => editing,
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
 * new language's options switch every still-default setting (Q13). A draft put
 * back before the first options came is looked at again now (`syncEditor`).
 */
export function setTaskNewOptions(next: TaskCreationOptionsData): void {
  const previous = options;
  options = next;
  if (previous === null) update((current) => current);
  else if (previous !== next) stepTwo.switchSettingsLanguage(previous, next);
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

/** True while the page's content is on its way to the platform or has become a task. */
export function isTaskNewSent(): boolean {
  return laterSteps.isSent();
}

/** True when the page holds something that was not sent. */
export function hasUnsentTaskNew(): boolean {
  return isTaskNewDirty() && !isTaskNewSent();
}

/**
 * Empties the content and terminates every Worker still reading, the
 * prefill's too; the startup settings, the guidelines and the create attempt are emptied next.
 */
export function clearTaskNewDraft(): void {
  editing.stop();
  update(() => BLANK_DRAFT);
  laterSteps.clearLaterSteps();
}

/** For tests: a blank store, optionally with a Worker stand-in. */
export function resetTaskNewDraft(setup: { createWorker?: DatasetWorkerFactory } = {}): void {
  editing.stop();
  editing = createEditing(setup.createWorker);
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

/** Queues the chosen files; the previous selection's blocked notes go away. */
export function addDatasetFiles(files: readonly File[]): void {
  editing.addFiles(files);
}

/** Removes a file, cancelling it if it is still being read. */
export function removeDatasetFile(fileId: string): void {
  editing.removeFile(fileId);
}

/** Chooses a record source; a source seen before gets its roles back. */
export function setRecordSource(path: SourcePath): void {
  editing.setSource(path);
}

/** Sets a column's role in the current source. */
export function setFieldRole(column: string, role: FieldRole): void {
  editing.setRole(column, role);
}

/** Chooses the list title field (null for auto); the fall-back notice goes away. */
export function selectListTitle(field: string | null): void {
  editing.selectTitle(field);
}

/** The platform takes the chosen column no more: back to auto, with the fall-back notice. */
export function revertListTitle(): void {
  editing.revertTitle();
}

/** Ticks or unticks the dialogue proposal. */
export function setDialogueEnabled(enabled: boolean): void {
  editing.setDialogueEnabled(enabled);
}

/** Changes one dialogue mapping by hand. */
export function setDialogueField(part: keyof DialogueMapping, value: string | null): void {
  editing.setDialogueField(part, value);
}

/** Opens the single-file preview, or one column's value with `column` (「看內容」). */
export function openDatasetPreview(fileId: string, column: string | null = null): void {
  editing.openPreview(fileId, column);
}

/** Asks for the open preview's next page. */
export function loadMoreDatasetPreview(): void {
  editing.loadMorePreview();
}

/** Closes the single-file preview. */
export function closeDatasetPreview(): void {
  editing.closePreview();
}
