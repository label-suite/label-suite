/**
 * Reading a save back for a reload (design D3; ui-design §重新整理後的還原).
 * A save comes from browser storage, so it is taken as `unknown` and checked
 * field by field; only what the person chose or typed is taken back. What
 * the Worker derived from the dataset (summaries, views, the prefill's plan)
 * is not: the dataset `File`s are read again, which rebuilds it.
 */
import {
  NOTHING_CLASSIFIED,
  parseSavedClassification,
  type SavedClassification,
} from "./classification/classification-saved";
import type { SourcePath } from "./dataset/record-source";
import type { SourceRoles } from "./draft-transitions";
import type { DialogueMapping, DialogueState } from "./field-preview/dialogue-detect";
import type { ListTitleState } from "./field-preview/list-title";
import { fieldRoleValues, type FieldRole } from "./field-role";
import type { ConfigEditorStatus } from "./label-config/config-editor";
import type { ConfigFormat } from "./label-config/config-document";
import type { OutputSettingsValue } from "./label-config/output-config";
import type { StartupState } from "./startup/task-new-startup-store";
import { TASK_NEW_STEPS, type TaskNewStep } from "./wizard-steps";

type Unknowns = Readonly<Record<string, unknown>>;

/** The first three steps as chosen and typed. */
export interface RestoredChoices {
  /** The step the page was on. */
  step: TaskNewStep;
  /** The task name. */
  taskName: string;
  /** The chosen categories. */
  categoryKeys: string[];
  /** The chosen input type. */
  inputTypeKey: string | null;
  /** The chosen output types. */
  outputTypeKeys: string[];
  /** The chosen record source. */
  sourcePath: SourcePath | null;
  /** Each visited source's roles. */
  sourceRoles: Map<string, SourceRoles>;
  /** The list title. */
  listTitle: ListTitleState;
  /** The dialogue proposal. */
  dialogue: DialogueState;
  /** Each output type's settings. */
  outputSettings: Record<string, OutputSettingsValue>;
  /** The settings editor's format, text and status. */
  editor: { format: ConfigFormat; text: string; status: ConfigEditorStatus };
  /** The item names and what they were set from. */
  itemNames: string[];
  /** What the item names were set from. */
  itemNamesBasis: string | null;
  /** Whether the dataset prefill had read this data. */
  prefillRead: boolean;
  /** Each dataset file's classification and review, by position. */
  classification: SavedClassification;
}

/** One saved guideline group's text. */
export interface RestoredGuidelines {
  /** The annotators' text. */
  annotatorText: string;
  /** The reviewers' text. */
  reviewerText: string;
  /** Force display. */
  forceDisplay: boolean;
}

/** Everything a reload takes back, besides the files. */
export interface RestoredDraft {
  /** The first three steps. */
  choices: RestoredChoices;
  /** The startup settings. */
  startup: StartupState;
  /** The guidelines' texts and switch. */
  guidelines: RestoredGuidelines;
  /** The creation's key and expected account. */
  attempt: { key: string | null; expectedAccountId: string | null };
}

function isRecord(value: unknown): value is Unknowns {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function strings(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((item) => typeof item === "string") ? value : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function nullableText(value: unknown): string | null | undefined {
  return value === null ? null : typeof value === "string" ? value : undefined;
}

function sourcePath(value: unknown): SourcePath | null | undefined {
  if (value === null) return null;
  const valid =
    Array.isArray(value) &&
    value.every((part) => typeof part === "string" || typeof part === "number");
  return valid ? value : undefined;
}

function isRole(value: unknown): value is FieldRole {
  return fieldRoleValues.some((role) => role === value);
}

function sourceRoles(value: unknown): Map<string, SourceRoles> | null {
  if (!(value instanceof Map)) return null;
  const result = new Map<string, SourceRoles>();
  for (const [key, entry] of value) {
    if (typeof key !== "string" || !isRecord(entry)) return null;
    const { roles, assigned } = entry;
    if (!(roles instanceof Map) || !(assigned instanceof Set)) return null;
    const checked = new Map<string, FieldRole>();
    for (const [column, role] of roles) {
      if (typeof column !== "string" || !isRole(role)) return null;
      checked.set(column, role);
    }
    const columns = strings([...assigned]);
    if (columns === null) return null;
    result.set(key, { roles: checked, assigned: new Set(columns) });
  }
  return result;
}

function listTitle(value: unknown): ListTitleState | null {
  if (!isRecord(value) || typeof value.stale !== "boolean") return null;
  const field = nullableText(value.field);
  return field === undefined ? null : { field, stale: value.stale };
}

function dialogue(value: unknown): DialogueState | null {
  if (!isRecord(value) || typeof value.declined !== "boolean" || !isRecord(value.mapping)) {
    return null;
  }
  const column = nullableText(value.column);
  const { mapping } = value;
  const parts = [mapping.text, mapping.speaker, mapping.turnId, mapping.replyTo].map(nullableText);
  const [textPart, speaker, turnId, replyTo] = parts;
  if (column === undefined || parts.some((part) => part === undefined)) return null;
  const checked: DialogueMapping = {
    text: textPart ?? null,
    speaker: speaker ?? null,
    turnId: turnId ?? null,
    replyTo: replyTo ?? null,
  };
  return { column, declined: value.declined, mapping: checked };
}

function outputSettings(value: unknown): Record<string, OutputSettingsValue> | null {
  if (!isRecord(value)) return null;
  const result: Record<string, OutputSettingsValue> = {};
  for (const [key, settings] of Object.entries(value)) {
    if (!isRecord(settings)) return null;
    result[key] = settings;
  }
  return result;
}

function editor(value: unknown): RestoredChoices["editor"] | null {
  if (!isRecord(value) || typeof value.text !== "string") return null;
  const format = value.format === "yaml" || value.format === "json" ? value.format : null;
  const status =
    value.status === "synced"
      ? "synced"
      : value.status === "unsaved" || value.status === "error"
        ? "unsaved"
        : null;
  // A save's error line is not kept: the text comes back unsaved and is checked again on save.
  return format === null || status === null ? null : { format, text: value.text, status };
}

/** The page before the classification existed counted its four steps. */
function isCountedStep(value: unknown): boolean {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

/**
 * The saved step. A counted one past the first comes back on the
 * classification, which that page never asked for (design D10).
 */
function step(value: unknown): TaskNewStep | null {
  if (isCountedStep(value)) return value === 1 ? "basicInfo" : "classification";
  return TASK_NEW_STEPS.find((known) => known === value) ?? null;
}

type AllRead<T> = { [K in keyof T]: Exclude<T[K], undefined> };

/** True when every part read back. */
function allRead<T extends Record<string, unknown>>(parts: T): parts is T & AllRead<T> {
  return Object.values(parts).every((part) => part !== undefined);
}

function choices(value: unknown): RestoredChoices | null {
  if (!isRecord(value)) return null;
  const orNone = <V>(part: V | null): V | undefined => (part === null ? undefined : part);
  const read = {
    step: orNone(step(value.step)),
    taskName: orNone(text(value.taskName)),
    categoryKeys: orNone(strings(value.categoryKeys)),
    inputTypeKey: nullableText(value.inputTypeKey),
    outputTypeKeys: orNone(strings(value.outputTypeKeys)),
    sourcePath: sourcePath(value.sourcePath),
    sourceRoles: orNone(sourceRoles(value.sourceRoles)),
    listTitle: orNone(listTitle(value.listTitle)),
    dialogue: orNone(dialogue(value.dialogue)),
    outputSettings: orNone(outputSettings(value.outputSettings)),
    editor: orNone(editor(value.configEditor)),
    itemNames: orNone(strings(value.itemNames)),
    itemNamesBasis: nullableText(value.itemNamesBasis),
    classification: orNone(
      isCountedStep(value.step)
        ? NOTHING_CLASSIFIED
        : parseSavedClassification(value.classification),
    ),
    prefillBasis: isRecord(value.prefill) ? nullableText(value.prefill.basis) : undefined,
  };
  if (!allRead(read)) return null;
  const { prefillBasis, ...rest } = read;
  return { ...rest, prefillRead: prefillBasis !== null };
}

function startup(value: unknown): StartupState | null {
  if (!isRecord(value)) return null;
  const { samplingRaw, edited, prefilled, isolationEnabled } = value;
  if (typeof samplingRaw !== "string" || typeof edited !== "boolean") return null;
  if (typeof isolationEnabled !== "boolean") return null;
  if (prefilled !== null && typeof prefilled !== "number") return null;
  return { samplingRaw, edited, prefilled, isolationEnabled };
}

function groupText(value: unknown): string | null {
  return isRecord(value) ? text(value.text) : null;
}

/** The save's content, or null when any part of it does not read back. */
export function parseSavedDraft(saved: unknown): RestoredDraft | null {
  if (!isRecord(saved) || !isRecord(saved.guidelines) || !isRecord(saved.attempt)) return null;
  const parsedChoices = choices(saved.draft);
  const parsedStartup = startup(saved.startup);
  const annotatorText = groupText(saved.guidelines.annotator);
  const reviewerText = groupText(saved.guidelines.reviewer);
  const { forceDisplay } = saved.guidelines;
  const key = nullableText(saved.attempt.key);
  const expectedAccountId = nullableText(saved.attempt.expectedAccountId);
  if (parsedChoices === null || parsedStartup === null || typeof forceDisplay !== "boolean") {
    return null;
  }
  if (annotatorText === null || reviewerText === null) return null;
  if (key === undefined || expectedAccountId === undefined) return null;
  return {
    choices: parsedChoices,
    startup: parsedStartup,
    guidelines: { annotatorText, reviewerText, forceDisplay },
    attempt: { key, expectedAccountId },
  };
}
