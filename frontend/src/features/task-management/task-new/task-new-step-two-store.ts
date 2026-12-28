/**
 * The step-two half of the New Task store (#761 design D3; system-design
 * §狀態): the dataset prefill's Worker jobs, the settings editor and the item
 * names. It changes the same in-memory draft through the store's internals;
 * `task-new-draft-store.ts` re-exports the actions, so callers import them
 * from there. Nothing here touches browser storage.
 */
import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { outputColumns, prefillBasis, prefillLimits } from "./draft-jobs";
import type { PrefillFileSummary } from "./dataset/prefill-scan";
import { prefillProgress, receivePrefill, resetPrefill, startPrefill } from "./draft-prefill";
import { configDraftOf, withItemName } from "./draft-settings";
import type { ConfigFormat } from "./label-config/config-document";
import {
  loadIntoEditor,
  saveEditor,
  switchEditorFormat,
  typeInEditor,
} from "./label-config/config-editor";
import { switchLocale } from "./label-config/locale-switch";
import { taskConfigCatalog } from "./label-config/validate-task-config";
import { getTaskNewDraft, taskNewStoreInternals as store } from "./task-new-draft-store";

/** Stops the prefill's jobs still queued or running; reports nothing. */
export function cancelPrefillJobs(): void {
  const reader = store.reader();
  for (const jobId of getTaskNewDraft().prefill.jobIds) reader.cancelJob(jobId);
}

/** A prefill job's progress. */
export function prefillAnswerProgress(fileId: string, percent: number): void {
  store.update((current) => prefillProgress(current, fileId, percent));
}

/** A prefill job's answer; an unreadable file ends the prefill and stops the other jobs. */
export function receivePrefillAnswer(fileId: string, summary: PrefillFileSummary | null): void {
  store.update((current) => receivePrefill(current, fileId, summary, store.options()));
  if (getTaskNewDraft().prefill.status === "unreadable") cancelPrefillJobs();
}

/** Cancels a prefill that is reading; the next entry into the label settings reads again. */
export function stopPrefill(): void {
  cancelPrefillJobs();
  store.update(resetPrefill);
}

/**
 * Reads the dataset again for the prefill when it has Output columns and this
 * data has not been read yet (S135, Q4): one job per read file, in order, each
 * listing only the Output columns (Hard Rule 6).
 */
export function startPrefillIfNeeded(): void {
  const draft = getTaskNewDraft();
  const basis = prefillBasis(draft);
  if (basis === null) {
    store.update(resetPrefill);
    return;
  }
  const sourcePath = draft.sourcePath;
  if (basis === draft.prefill.basis || sourcePath === null) return;
  const files = draft.files.filter((file) => file.candidates !== null);
  const job = {
    kind: "prefill" as const,
    sourcePath,
    outputColumns: outputColumns(draft),
    limits: prefillLimits(store.options()),
  };
  // Reading starts before the jobs are queued: a Worker may answer at once.
  const fileIds = files.map((file) => file.id);
  store.update((current) => startPrefill(current, basis, fileIds, []));
  const jobIds = files.flatMap((file) => {
    const queued = store.reader().enqueue(file.id, file.file, job);
    return "jobId" in queued ? [queued.jobId] : [];
  });
  store.update((current) =>
    current.prefill.status === "reading" && current.prefill.basis === basis
      ? { ...current, prefill: { ...current.prefill, jobIds } }
      : current,
  );
}

/** Sets one item-pair name as typed. */
export function setItemName(index: number, name: string): void {
  store.update((current) => withItemName(current, index, name));
}

/** Types into the settings editor. */
export function editConfigText(text: string): void {
  store.update((current) => ({
    ...current,
    configEditor: typeInEditor(current.configEditor, text),
  }));
}

/** Loads a template or an uploaded file into the settings editor, unsaved (Q3). */
export function loadConfigText(text: string, format: ConfigFormat): void {
  store.update((current) => ({
    ...current,
    configEditor: loadIntoEditor(current.configEditor, text, format),
  }));
}

/** Switches the settings editor's format; only a synced editor can (S170). */
export function setConfigFormat(format: ConfigFormat): void {
  const options = store.options();
  if (options === null) return;
  const catalog = taskConfigCatalog(options);
  store.update((current) => ({
    ...current,
    configEditor: switchEditorFormat(current.configEditor, format, configDraftOf(current), catalog),
  }));
}

/**
 * Saves the settings editor: when it parses and passes, every value is
 * written at once and the editor is synced; otherwise nothing is written and
 * the first problem is kept.
 *
 * @returns the output types whose switch the text turned off and that stayed
 *   on, in the chosen order; null when nothing was applied
 */
export function saveConfigText(): string[] | null {
  const options = store.options();
  if (options === null) return null;
  const draft = getTaskNewDraft();
  const { editor, applied } = saveEditor(
    draft.configEditor,
    configDraftOf(draft),
    taskConfigCatalog(options),
  );
  store.update((current) => ({
    ...current,
    ...applied?.values,
    configEditor: editor,
  }));
  return applied?.keptOn ?? null;
}

/**
 * Switches every still-default setting to the new language's options (Q13);
 * edited and prefilled values stay, and an unsaved or failed settings editor
 * keeps everything (S142).
 */
export function switchSettingsLanguage(
  previous: TaskCreationOptionsData,
  next: TaskCreationOptionsData,
): void {
  const draft = getTaskNewDraft();
  const outputSettings = switchLocale(
    {
      outputTypeKeys: draft.outputTypeKeys,
      outputSettings: draft.outputSettings,
      seeded: draft.prefill.plan?.seeded ?? [],
      editorStatus: draft.configEditor.status,
    },
    previous,
    next,
  );
  if (outputSettings !== draft.outputSettings) {
    store.update((current) => ({ ...current, outputSettings }));
  }
}
