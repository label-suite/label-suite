/**
 * The dataset in the basics' edit (dataset-classify design D5, D8; ui-design
 * §任務詳情的資料集): what the platform stored, what `getTaskDataset` said of the
 * imported files, and the files added in this edit. It is New Task's own
 * dataset content with the imported files in front, so the same transitions
 * change it. It lives in the edit alone: leaving the edit drops it, and none
 * of it reaches the browser's storage, the address or a log.
 *
 * Until the dataset is read (or when the caller may not read it) it holds
 * only the stored columns with a role: enough to send them back unchanged.
 */
import type {
  TaskCreationOptionsData,
  TaskDatasetContentData,
  TaskSettingsDetailData,
  TaskThreadFields,
} from "@/api/generated/label-suite.schemas";

import { BLANK_CLASSIFICATION } from "../../../dataset-classification/classification-state";
import { sourceKey } from "../../../task-new/dataset/record-source";
import {
  currentRoles,
  dialogueOf,
  redetect,
  type DatasetDraft,
  type StoredDialogue,
} from "../../../task-new/dataset-draft";
import { deriveDataset, EMPTY_DATASET } from "../../../task-new/draft-dataset";
import {
  reconcileDialogue,
  type DialogueState,
} from "../../../task-new/field-preview/dialogue-detect";
import { roleOf, type FieldRole } from "../../../task-new/field-role";
import { importedSummary } from "./imported-dataset";

/** What the basics keep of the dataset beside New Task's own content. */
interface ImportedPart {
  /** True once the platform has said which files there are. */
  read: boolean;
  /** What it said; null for a draft without a dataset, and before it is read. */
  content: TaskDatasetContentData | null;
  /** The imported files that stay, by source order. */
  kept: readonly number[];
  /** An imported file was removed, so the roles started over; until one is chosen. */
  rolesReset: boolean;
}

/** The dataset as the shared transitions change it: with the edit's input type. */
export type BasicDatasetDraft = DatasetDraft & ImportedPart;

/** The dataset as the edit keeps it; the input type is the edit's own. */
export type BasicDataset = Omit<BasicDatasetDraft, "inputTypeKey">;

const NO_MAPPING = { text: null, speaker: null, turnId: null, replyTo: null };

function dialogueStateOf(thread: TaskThreadFields | null): DialogueState {
  if (thread === null) return { column: null, declined: true, mapping: NO_MAPPING };
  const { column, text, speaker, turnId, replyTo } = thread;
  return { column, declined: false, mapping: { text, speaker, turnId, replyTo } };
}

function unique(...names: (string | null)[]): string[] {
  return [...new Set(names.flatMap((name) => (name === null ? [] : [name])))];
}

/** The stored mapping with what its selects offer: the imported turns' sub-fields and its own. */
function storedDialogueOf(
  thread: TaskThreadFields | null,
  content: TaskDatasetContentData | null,
): StoredDialogue | null {
  if (thread === null) return null;
  const { column, text, speaker, turnId, replyTo } = thread;
  const fields = (content?.threadShapes ?? []).flatMap(({ columns }) =>
    columns.flatMap((shape) => (shape.name === column ? (shape.fields ?? []) : [])),
  );
  const named = (flag: "isText" | "isTurnId" | "isScalar") =>
    fields.filter((field) => field[flag]).map((field) => field.name);
  return {
    detection: {
      column,
      textKeys: unique(...named("isText"), text, speaker),
      turnIdKeys: unique(...named("isTurnId"), turnId),
      replyKeys: unique(...named("isScalar"), replyTo),
    },
    mapping: { text, speaker, turnId, replyTo },
  };
}

const NOTHING_ADDED = {
  files: [],
  blockedNotes: [],
  classification: BLANK_CLASSIFICATION,
  preview: null,
  rolesReset: false,
} as const;

/** The stored settings before the dataset is read, or without the right to read it. */
export function storedDataset(detail: TaskSettingsDetailData): BasicDataset {
  const { fieldOrder, fieldRoles, listTitle, threadFields } = detail;
  const columns = unique(...fieldOrder, listTitle, threadFields?.column ?? null);
  const roles = new Map<string, FieldRole>(Object.entries(fieldRoles));
  return {
    ...NOTHING_ADDED,
    read: false,
    content: null,
    kept: [],
    imported: null,
    sourcePath: [],
    sourceRoles: new Map([[sourceKey([]), { roles, assigned: new Set(columns) }]]),
    listTitle: { field: listTitle, stale: false },
    dialogue: dialogueStateOf(threadFields),
    storedDialogue: storedDialogueOf(threadFields, null),
    dataset: {
      ...EMPTY_DATASET,
      profile: { columns, total: detail.totalItemCount ?? 0, fields: new Map() },
    },
  };
}

/**
 * The dataset once read: every imported file kept, or none for an old draft.
 * Records that look like a dialogue are offered as one even when it was stored
 * as none, but switched off and with nothing filled in (03-03-S340).
 */
export function readDataset(
  detail: TaskSettingsDetailData,
  content: TaskDatasetContentData | null,
  options: TaskCreationOptionsData | null = null,
): BasicDataset {
  const { fieldRoles, listTitle, threadFields } = detail;
  const roles = new Map<string, FieldRole>(Object.entries(fieldRoles));
  const common = {
    ...NOTHING_ADDED,
    read: true,
    content,
    listTitle: { field: listTitle, stale: false },
    dialogue: dialogueStateOf(threadFields),
  };
  if (content === null) {
    return {
      ...common,
      kept: [],
      imported: null,
      sourcePath: null,
      sourceRoles: new Map(),
      storedRoles: roles,
      dataset: EMPTY_DATASET,
    };
  }
  const kept = content.sources.map(({ ordinal }) => ordinal);
  const imported = importedSummary(content, kept);
  // Every stored column was decided on, so nothing is guessed over it.
  const assigned = new Set(content.columns.map(({ name }) => name));
  const data: BasicDataset = {
    ...common,
    kept,
    imported,
    sourcePath: content.rowSource,
    sourceRoles: new Map([[sourceKey(content.rowSource), { roles, assigned }]]),
    storedDialogue: storedDialogueOf(threadFields, content),
    dataset: deriveDataset([], content.rowSource, imported),
  };
  if (threadFields !== null) return data;
  const found = dialogueOf({ ...data, inputTypeKey: detail.inputType }, options);
  return { ...data, dialogue: reconcileDialogue(data.dialogue, found) };
}

/**
 * Removes an imported file: the roles start over and an input is guessed once
 * more (spec 「只有靠資料的設定跟著變」). Nothing is sent until 「儲存」.
 */
export function removeImported(
  draft: BasicDatasetDraft,
  ordinal: number,
  options: TaskCreationOptionsData | null,
): BasicDatasetDraft {
  const { content } = draft;
  if (content === null) return draft;
  const kept = draft.kept.filter((each) => each !== ordinal);
  const hadRoles = [...currentRoles(draft).roles.values()].some((role) => role !== "unused");
  return redetect(
    {
      ...draft,
      kept,
      imported: importedSummary(content, kept),
      storedDialogue: null,
      rolesReset: draft.rolesReset || hadRoles,
    },
    options,
  );
}

/** The columns stored with a role that an old draft's new files do not have. */
export function lostColumns({ storedRoles, dataset }: BasicDataset): string[] {
  const columns = dataset.profile?.columns;
  if (columns === undefined) return [];
  return [...(storedRoles?.keys() ?? [])].filter((column) => !columns.includes(column));
}

/** True while a file is still being read, so there is nothing to save yet. */
export function isReading({ files }: BasicDataset): boolean {
  return files.some((file) => file.status !== "ready");
}

/** True once the edit adds or removes a file, which the platform imports again. */
export function filesChanged({ content, kept, files }: BasicDataset): boolean {
  return files.length > 0 || kept.length !== (content?.sources.length ?? 0);
}

/** What the edit would store of the dataset, to tell whether anything changed. */
export function comparableDataset(data: BasicDataset): unknown {
  const { roles } = currentRoles({ ...data, inputTypeKey: null });
  const columns = data.dataset.profile?.columns ?? [];
  const { column, declined, mapping } = data.dialogue;
  return {
    kept: data.kept,
    files: data.files.map((file) => file.id),
    roles: columns.flatMap((name) => {
      const role = roleOf(roles, name);
      return role === "unused" ? [] : [[name, role]];
    }),
    listTitle: data.listTitle.field,
    dialogue: column === null || declined ? null : { column, mapping },
  };
}
