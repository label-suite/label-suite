/**
 * The New Task draft's state (task-new-basics design D4; ui-design §狀態管理):
 * the dataset part, whose transitions are in `dataset-draft.ts`, and what the
 * other steps keep.
 */
import { BLANK_CLASSIFICATION } from "../dataset-classification/classification-state";
import type { DatasetDraft, DatasetPreview } from "./dataset-draft";
import { EMPTY_DATASET } from "./draft-dataset";
import { EMPTY_DIALOGUE } from "./field-preview/dialogue-detect";
import { AUTO_LIST_TITLE } from "./field-preview/list-title";
import { BLANK_EDITOR, type ConfigEditor } from "./label-config/config-editor";
import type { OutputSettingsValue } from "./label-config/output-config";
import { IDLE_PREFILL, type DraftPrefill } from "./label-config/prefill/prefill-state";
import type { TaskNewStep } from "./wizard-steps";

export * from "./dataset-draft";
export type { TaskNewStep } from "./wizard-steps";

/** What a dialog shows of an open preview: its pages, and whether more are coming. */
export function previewContent(preview: DatasetPreview | null): {
  pages: readonly string[];
  loading: boolean;
  more: boolean;
} {
  const { pages, count, jobId } = preview ?? { pages: [], count: null, jobId: null };
  return { pages, loading: jobId !== null, more: count !== null && pages.length < count };
}

/** Everything the page keeps across mounts (ui-design §狀態管理). */
export interface TaskNewDraft extends DatasetDraft {
  /** The current step. */
  step: TaskNewStep;
  /** The task name as typed. */
  taskName: string;
  /** The chosen category keys. */
  categoryKeys: readonly string[];
  /** The chosen output type keys. */
  outputTypeKeys: readonly string[];
  /** Each chosen output type's step-two settings, by output type key (design D5). */
  outputSettings: Readonly<Record<string, OutputSettingsValue>>;
  /** The settings editor: its text, format and status (#761 design D3). */
  configEditor: ConfigEditor;
  /** The dataset prefill: its status, what it was read from, and its result (#761). */
  prefill: DraftPrefill;
  /** The item-pair name card's text as typed; empty for an input type without names. */
  itemNames: readonly string[];
  /** The input type and columns the names were set from; they reset when it changes (Q4). */
  itemNamesBasis: string | null;
}

/** A blank first step. */
export const BLANK_DRAFT: TaskNewDraft = {
  step: "basicInfo",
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
  classification: BLANK_CLASSIFICATION,
  preview: null,
  outputSettings: {},
  configEditor: BLANK_EDITOR,
  prefill: IDLE_PREFILL,
  itemNames: [],
  itemNamesBasis: null,
};
