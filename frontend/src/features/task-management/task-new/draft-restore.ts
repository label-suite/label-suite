/**
 * Bringing New Task back after a reload (design D3; ui-design §重新整理後的還原;
 * clarification Q2). The save is read for the signed-in account only; what
 * was chosen and typed goes back into the stores at the saved step, and the
 * dataset `File`s are read again by Workers, which rebuilds the field preview
 * and step one's conditions. The chosen record source and roles are then put
 * back, and the prefill is marked as read for this data, so it is not read
 * again. A save that does not read back leaves a blank step one, without a
 * message; files that were not stored are named by the restore notices.
 */
import { restoreClassification } from "./classification/classification-saved";
import { checkSplits } from "./classification/classification-store";
import { restoreCreateAttempt } from "./create/create-attempt-store";
import { prefillBasis } from "./draft-jobs";
import type { DraftPersistence } from "./draft-persistence";
import { getDraftPersistence } from "./draft-persistence-browser";
import { parseSavedDraft, type RestoredChoices } from "./draft-restore-parse";
import { BLANK_DRAFT, chooseSource, type TaskNewDraft } from "./draft-transitions";
import { restoreGuidelines } from "./guidelines/task-new-guidelines-store";
import { BLANK_EDITOR } from "./label-config/config-editor";
import { IDLE_PREFILL } from "./label-config/prefill/prefill-state";
import { setRestoreNotices } from "./restore-notice-store";
import { restoreStartup } from "./startup/task-new-startup-store";
import {
  addDatasetFiles,
  getTaskNewDraft,
  subscribeTaskNewDraft,
  taskNewStoreInternals as store,
} from "./task-new-draft-store";

/** True once the restore was ended; asked again after every wait. */
function ended(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

/** Resolves once `ready` holds for the draft, or once the restore was ended. */
function whenDraft(
  ready: (draft: TaskNewDraft) => boolean,
  signal: AbortSignal | undefined,
): Promise<void> {
  return new Promise((resolve) => {
    if (ended(signal) || ready(getTaskNewDraft())) {
      resolve();
      return;
    }
    const finish = () => {
      stop();
      signal?.removeEventListener("abort", finish);
      resolve();
    };
    const stop = subscribeTaskNewDraft(() => {
      if (ready(getTaskNewDraft())) finish();
    });
    signal?.addEventListener("abort", finish);
  });
}

/** Every file has been read (a refused one is gone) and the source is summarized. */
function settled(draft: TaskNewDraft): boolean {
  return draft.files.every((file) => file.status === "ready") && draft.dataset.complete;
}

function firstSteps(choices: RestoredChoices): TaskNewDraft {
  return {
    ...BLANK_DRAFT,
    step: choices.step,
    taskName: choices.taskName,
    categoryKeys: choices.categoryKeys,
    inputTypeKey: choices.inputTypeKey,
    outputTypeKeys: choices.outputTypeKeys,
    outputSettings: choices.outputSettings,
    configEditor: { ...BLANK_EDITOR, ...choices.editor },
    itemNames: choices.itemNames,
    itemNamesBasis: choices.itemNamesBasis,
    listTitle: choices.listTitle,
    dialogue: choices.dialogue,
  };
}

/** Puts the saved source, roles, list title and dialogue back over the files read again. */
async function restoreSource(
  choices: RestoredChoices,
  signal: AbortSignal | undefined,
): Promise<void> {
  await whenDraft(settled, signal);
  if (ended(signal)) return;
  store.update((current) =>
    chooseSource(
      { ...current, sourceRoles: choices.sourceRoles },
      choices.sourcePath,
      store.options(),
    ),
  );
  await whenDraft(settled, signal);
  if (ended(signal)) return;
  store.update((current) => {
    const basis = choices.prefillRead ? prefillBasis(current) : null;
    return {
      ...current,
      listTitle: choices.listTitle,
      dialogue: choices.dialogue,
      prefill: basis === null ? current.prefill : { ...IDLE_PREFILL, basis },
    };
  });
}

/**
 * Puts each file's classification and review back under the files' new ids,
 * and returns the files whose document was not stored. It comes after the
 * record source, since choosing one clears the classification.
 */
function restoreReviews(
  choices: RestoredChoices,
  dataset: readonly File[],
  evidence: readonly File[] | null,
): ReadonlySet<string> {
  const rows = getTaskNewDraft().files;
  const ids = dataset.map((file) => rows.find((row) => row.file === file)?.id ?? null);
  const { state, evidenceLost } = restoreClassification(choices.classification, ids, evidence);
  store.update((current) => ({ ...current, classification: state }));
  checkSplits();
  return evidenceLost;
}

/**
 * Reads this browser tab's save for `accountId` and puts it back; resolves
 * once the page can be shown at the saved step. Once `signal` is aborted (the
 * page was cleared, or another account signed in) nothing more is put back:
 * it is looked at after every wait.
 */
export async function restoreTaskNew(
  accountId: string,
  persistence: DraftPersistence = getDraftPersistence(),
  signal?: AbortSignal,
): Promise<void> {
  const loaded = await persistence.load(accountId);
  if (ended(signal)) return;
  const parsed = loaded === null ? null : parseSavedDraft(loaded.draft);
  if (loaded === null || parsed === null) return;
  const { files } = loaded;
  store.update(() => firstSteps(parsed.choices));
  restoreStartup(parsed.startup);
  restoreGuidelines(parsed.guidelines, {
    annotator: files.annotator ?? [],
    reviewer: files.reviewer ?? [],
  });
  restoreCreateAttempt(parsed.attempt);
  const notices = {
    dataset: files.dataset === null,
    annotator: files.annotator === null,
    reviewer: files.reviewer === null,
    evidence: new Set<string>(),
  };
  setRestoreNotices(notices);
  if (files.dataset === null || files.dataset.length === 0) return;
  addDatasetFiles(files.dataset);
  await restoreSource(parsed.choices, signal);
  if (ended(signal)) return;
  const evidence = restoreReviews(parsed.choices, files.dataset, files.evidence);
  setRestoreNotices({ ...notices, evidence });
}
