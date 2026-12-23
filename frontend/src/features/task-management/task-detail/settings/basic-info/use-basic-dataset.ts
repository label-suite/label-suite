/**
 * The basics' dataset while it is edited: reading the imported files into the
 * edit (spec dataset-editing-preview 「已匯入的內容不留在瀏覽器」), and New Task's
 * own dataset actions over the edit store (dataset-classify design D8).
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent } from "react";

import { getGetTaskQueryKey } from "@/api/generated/label-suite";
import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import type { ClassificationState } from "../../../dataset-classification/classification-state";
import { chooseInputType } from "../../../task-new/dataset-draft";
import { DatasetEditing } from "../../../task-new/dataset-editing";
import type { FieldPreviewActions } from "../../../task-new/field-preview/field-preview";
import {
  getSettingsEdit,
  subscribeSettingsEdits,
  updateSettingsEdit,
  type SettingsEdit,
} from "../settings-edit-store";
import { useSettingsContext } from "../settings-context";
import { useTaskDataset, type TaskDatasetStatus } from "../use-task-settings";
import { readDataset, removeImported, type BasicDatasetDraft } from "./basic-dataset";

/** One edit's dataset actions, with the options of the moment. */
interface Session {
  editing: DatasetEditing<BasicDatasetDraft>;
  options: TaskCreationOptionsData;
}

/** The sessions of the edits under way: Workers outlive the page's unmount, as the edit does. */
const sessions = new Map<string, Session>();

type BasicEdit = Extract<SettingsEdit, { section: "basic" }>;

function basicEdit(key: string): BasicEdit | null {
  const edit = getSettingsEdit(key);
  return edit?.section === "basic" ? edit : null;
}

function startSession(key: string, options: TaskCreationOptionsData): Session {
  const editing = new DatasetEditing<BasicDatasetDraft>({
    get: () => {
      const values = basicEdit(key)?.draft;
      return values === undefined ? null : { ...values.data, inputTypeKey: values.inputTypeKey };
    },
    set: ({ inputTypeKey, ...data }) => {
      updateSettingsEdit(key, (edit) =>
        edit.section === "basic" ? { ...edit, draft: { ...edit.draft, inputTypeKey, data } } : edit,
      );
    },
    options: () => session.options,
  });
  const session: Session = { editing, options };
  sessions.set(key, session);
  const stop = subscribeSettingsEdits(() => {
    if (basicEdit(key) !== null) return;
    stop();
    sessions.delete(key);
    editing.stop();
  });
  return session;
}

/** The dataset actions of the edit under `key`; its Workers stop with the edit. */
function sessionOf(key: string, options: TaskCreationOptionsData): Session {
  const session = sessions.get(key) ?? startSession(key, options);
  session.options = options;
  return session;
}

/** What the dataset's controls do. */
export interface BasicDatasetActions {
  /** The field preview's controls. */
  preview: FieldPreviewActions;
  /** Adds the chosen files. */
  addFiles: (files: readonly File[]) => void;
  /** Removes a file added in this edit. */
  removeFile: (fileId: string) => void;
  /** Removes an imported file, by source order. */
  removeImported: (ordinal: number) => void;
  /** Opens the single-file preview, or one column's value. */
  openPreview: (fileId: string, column?: string) => void;
  /** Asks for the open preview's next page. */
  loadMorePreview: () => void;
  /** Closes the preview. */
  closePreview: () => void;
  /** Changes the classification of the added files. */
  classify: (change: (state: ClassificationState) => ClassificationState) => void;
  /** Chooses the input type, which decides whether there is a dialogue. */
  chooseInputType: (key: string | null) => void;
  /** Goes back to an automatic list title. */
  revertTitle: () => void;
}

/** The fields of the editor a dataset action changes, whose messages then go away. */
export type DatasetTouched = "dataset" | "roles" | "classification" | "selection";

/** The dataset actions of the edit under `editKey`; `touched` hears which fields they change. */
export function basicDatasetActions(
  editKey: string,
  options: TaskCreationOptionsData,
  touched: (...fields: DatasetTouched[]) => void,
): BasicDatasetActions {
  const editing = () => sessionOf(editKey, options).editing;
  return {
    preview: {
      onSourceChange: (path) => {
        touched("dataset", "roles");
        editing().setSource(path);
      },
      onListTitleChange: (field) => {
        editing().selectTitle(field);
      },
      onRoleChange: (column, role) => {
        touched("roles");
        editing().update((current) =>
          current.rolesReset ? { ...current, rolesReset: false } : current,
        );
        editing().setRole(column, role);
      },
      onDialogueEnabledChange: (enabled) => {
        touched("roles");
        editing().setDialogueEnabled(enabled);
      },
      onDialogueFieldChange: (part, value) => {
        touched("roles");
        editing().setDialogueField(part, value);
      },
    },
    addFiles: (files) => {
      touched("dataset", "roles");
      editing().addFiles(files);
    },
    removeFile: (fileId) => {
      touched("dataset", "roles");
      editing().removeFile(fileId);
    },
    removeImported: (ordinal) => {
      touched("dataset", "roles");
      editing().update((current) => removeImported(current, ordinal, options));
    },
    openPreview: (fileId, column) => {
      editing().openPreview(fileId, column ?? null);
    },
    loadMorePreview: () => {
      editing().loadMorePreview();
    },
    closePreview: () => {
      editing().closePreview();
    },
    classify: (change) => {
      touched("classification");
      editing().classify(change);
    },
    chooseInputType: (key) => {
      touched("roles", "selection");
      editing().update((current) => chooseInputType(current, key, options));
    },
    revertTitle: () => {
      editing().revertTitle();
    },
  };
}

/**
 * Where the dataset's part of the editor is: read, on its way, failed, or not
 * for this caller, who then sees only the total (ui-design N15).
 */
export type BasicDatasetPhase = "ready" | "loading" | "failed" | "denied";

/** The read of the imported files for the edit. */
export interface BasicDatasetRead {
  /** Where it is. */
  phase: BasicDatasetPhase;
  /** Reads again after a failure. */
  retry: () => void;
}

/** What to do when the read finds the task changed. */
export interface BasicDatasetReadEvents {
  /** The task is no longer a draft. */
  onNotDraft: () => void;
  /** The task cannot be read any more. */
  onAccessLoss: () => void;
}

/**
 * Reads the imported files once per edit and puts them into it, both as what
 * was stored and as what is edited; the other fields keep what was typed
 * meanwhile. After that the edit is the only place that has them.
 */
export function useBasicDatasetRead(
  edit: BasicEdit | null,
  { onNotDraft, onAccessLoss }: BasicDatasetReadEvents,
): BasicDatasetRead {
  const { task, detail, options, editKey } = useSettingsContext();
  const queryClient = useQueryClient();
  const { canViewDataset } = task.viewer;
  const reading = edit !== null && canViewDataset && !edit.draft.data.read;
  const { status, dataset, retry } = useTaskDataset(task.id, reading);

  const answered = useEffectEvent((answer: TaskDatasetStatus) => {
    if (answer === "ready") {
      const data = readDataset(detail, dataset, options);
      updateSettingsEdit(editKey, (current) =>
        current.section === "basic"
          ? { ...current, base: { ...current.base, data }, draft: { ...current.draft, data } }
          : current,
      );
    }
    if (answer === "notDraft") onNotDraft();
    if (answer === "accessLoss") onAccessLoss();
    if (answer === "denied") {
      const queryKey = getGetTaskQueryKey(encodeURIComponent(task.id));
      void queryClient.invalidateQueries({ queryKey, exact: true });
    }
  });
  useEffect(() => {
    answered(status);
  }, [status]);

  if (!canViewDataset || status === "denied") return { phase: "denied", retry };
  if (status === "failed") return { phase: "failed", retry };
  return { phase: edit?.draft.data.read === true ? "ready" : "loading", retry };
}
