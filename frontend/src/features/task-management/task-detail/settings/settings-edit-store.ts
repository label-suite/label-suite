/**
 * The settings tab's edits, kept outside the component tree (task-settings-edit
 * design D12; ui-design §狀態管理). The shell unmounts the page on a sidebar
 * click or another workspace tab, and the spec wants the edit back on return
 * (03-03 第 14 條), so each edit lives here, keyed by workspace tab and task.
 * It stays in memory only: a reload starts over, after the browser asked. The
 * basics' files, classification and reviews are kept here too, and so go with
 * the edit (dataset-classify design D8).
 *
 * At most one section per key is in edit. An edit holds what was stored when
 * it started (`base`), the draft, and the last save's outcome; a label edit
 * also holds the config text box and the file name an applied upload brings.
 * It is cleared on a successful save, on discard, on a lost permission, and
 * once its workspace tab is gone.
 */
import { useSyncExternalStore } from "react";

import type { ConfigFormat } from "../../task-new/label-config/config-document";
import type { OutputSettingsValue } from "../../task-new/label-config/output-config";
import { comparableDataset, type BasicDataset } from "./basic-info/basic-dataset";
import type { BasicErrors } from "./basic-info/basic-info-form";
import type { SentSave } from "./basic-info/use-basic-info-requests";
import type { GuidelineValues } from "./guideline/guideline-form";
import type { ReviewListError, ReviewValues } from "./review/roster-rules";
import type { SamplingErrors, SamplingValues } from "./sampling/sampling-form";

/** The basics section's editable values. */
export interface BasicInfoValues {
  /** The task name as typed. */
  name: string;
  /** The chosen category keys. */
  categoryKeys: readonly string[];
  /** The chosen input type key. */
  inputTypeKey: string | null;
  /** The chosen output type keys, in order. */
  outputTypeKeys: readonly string[];
  /** The files, the roles, the list title and the dialogue. */
  data: BasicDataset;
}

/** The label settings section's editable values. */
export interface LabelSettingsValues {
  /** Each chosen output type's settings, without the entity-source record. */
  outputSettings: Readonly<Record<string, OutputSettingsValue>>;
  /** The item names; empty for an input type without them. */
  itemNames: readonly string[];
}

/** The config text box of a label edit. */
export interface ApplyEditor {
  /** The format shown. */
  format: ConfigFormat;
  /** The text shown. */
  text: string;
  /** `synced` mirrors the settings; `unapplied` was typed or loaded and not applied yet. */
  status: "synced" | "unapplied";
  /** The uploaded file the text came from, until it is applied; null otherwise. */
  loadedFileName: string | null;
}

/**
 * The last save's outcome kept on the card; null when there is none. For the
 * basics also `filesChanged` (the platform has other files), and the two that
 * say nobody knows yet: `unknown` and `unreadable`.
 */
export type SaveOutcome =
  "failed" | "conflict" | "tooLarge" | "filesChanged" | "unknown" | "unreadable";

/** The basics' request under way: a check, a save, or a save that sends files. */
export type BasicsSending = "check" | "save" | "upload";

/** A save whose result was lost, to compare with what is stored before sending again. */
export interface LostBasics {
  /** What it sent. */
  sent: SentSave;
  /** No answer came for it or for one before it, so one may still be under way. */
  unanswered: boolean;
}

/** One section in edit. */
export type SettingsEdit =
  | {
      section: "basic";
      /** The `revision` read when the edit started. */
      revision: string;
      /** The values stored when the edit started. */
      base: BasicInfoValues;
      /** The values as edited. */
      draft: BasicInfoValues;
      /** The request under way, which goes on when the page is left for another tab. */
      sending?: BasicsSending | null;
      /** Each marked field's message after the last 「儲存」. */
      errors?: BasicErrors;
      /** The last save, while its result is not known. */
      lost?: LostBasics | null;
      /** The last save's outcome. */
      outcome: SaveOutcome | null;
    }
  | {
      section: "labeling";
      /** The `revision` read when the edit started. */
      revision: string;
      /** The values stored when the edit started. */
      base: LabelSettingsValues;
      /** The values as edited and applied. */
      draft: LabelSettingsValues;
      /** The config text box. */
      editor: ApplyEditor;
      /** An applied upload's file name for the next save; null keeps the stored one. */
      fileName: string | null;
      /** The last save's outcome. */
      outcome: SaveOutcome | null;
    }
  | {
      section: "guideline";
      /** The `revision` read when the edit started. */
      revision: string;
      /** The guideline stored when the edit started. */
      base: GuidelineValues;
      /** The guideline as edited; the added files stay in memory only. */
      draft: GuidelineValues;
      /** The last save's outcome. */
      outcome: SaveOutcome | null;
    }
  | {
      section: "sampling";
      /** The `revision` read when the edit started. */
      revision: string;
      /** The values stored when the edit started. */
      base: SamplingValues;
      /** The values as edited. */
      draft: SamplingValues;
      /** The fields' messages after the last 「儲存」. */
      errors: SamplingErrors;
      /** The last save's outcome. */
      outcome: SaveOutcome | null;
    }
  | {
      section: "review";
      /** The roster read's `revision`; the settings' one until the roster is read. */
      revision: string;
      /** The roster as read; null until the roster read answers. */
      base: ReviewValues | null;
      /** The roster as edited; null until the roster read answers. */
      draft: ReviewValues | null;
      /** The message under the reviewer list. */
      listError: ReviewListError | null;
      /** The reviewer whose arbiter tick went with their reviewer tick; null for none. */
      dropped: string | null;
      /** The last save's outcome. */
      outcome: SaveOutcome | null;
    };

interface Entry {
  tabId: string;
  edit: SettingsEdit;
}

const SEPARATOR = "\u0000";
let entries: ReadonlyMap<string, Entry> = new Map();
const listeners = new Set<() => void>();

function emit(next: ReadonlyMap<string, Entry>): void {
  entries = next;
  for (const listener of listeners) listener();
}

/** The store key of one workspace tab's settings tab for one task. */
export function settingsEditKey(tabId: string, taskId: string): string {
  return `${tabId}${SEPARATOR}${taskId}`;
}

/** The workspace tab a {@link settingsEditKey} belongs to. */
export function workspaceTabOf(key: string): string {
  return key.split(SEPARATOR)[0] ?? "";
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Deep equality of plain data: key order does not matter, array order does. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => sameValue(item, b[index]));
  }
  if (isRecord(a) && isRecord(b)) {
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => Object.hasOwn(b, key) && sameValue(a[key], b[key]))
    );
  }
  return Object.is(a, b);
}

/** The basics as they would be stored: what is only shown (a preview, a kept-out file) is left out. */
function comparableBasics({ data, ...values }: BasicInfoValues): unknown {
  return { ...values, data: comparableDataset(data) };
}

/** True when an edit differs from what was stored. */
export function editIsDirty(edit: SettingsEdit): boolean {
  if (edit.section === "basic") {
    return !sameValue(comparableBasics(edit.base), comparableBasics(edit.draft));
  }
  if (!sameValue(edit.base, edit.draft)) return true;
  return edit.section === "labeling" && (edit.editor.status !== "synced" || edit.fileName !== null);
}

/** The edit under `key`, or null. */
export function getSettingsEdit(key: string): SettingsEdit | null {
  return entries.get(key)?.edit ?? null;
}

/** True when the edit under `key` has unsaved changes. */
export function isSettingsDirty(key: string): boolean {
  const edit = getSettingsEdit(key);
  return edit !== null && editIsDirty(edit);
}

/** Starts or replaces the edit under `key`. */
export function startSettingsEdit(key: string, edit: SettingsEdit): void {
  const next = new Map(entries);
  next.set(key, { tabId: workspaceTabOf(key), edit });
  emit(next);
}

/** Changes the edit under `key`; nothing happens when there is none. */
export function updateSettingsEdit(
  key: string,
  change: (edit: SettingsEdit) => SettingsEdit,
): void {
  const entry = entries.get(key);
  if (entry === undefined) return;
  const next = new Map(entries);
  next.set(key, { ...entry, edit: change(entry.edit) });
  emit(next);
}

/** Forgets the edit under `key`. */
export function discardSettingsEdit(key: string): void {
  if (!entries.has(key)) return;
  const next = new Map(entries);
  next.delete(key);
  emit(next);
}

/** Forgets every edit whose workspace tab is not in `liveTabIds`. */
export function pruneSettingsEdits(liveTabIds: readonly string[]): void {
  const live = new Set(liveTabIds);
  const kept = [...entries].filter(([, entry]) => live.has(entry.tabId));
  if (kept.length !== entries.size) emit(new Map(kept));
}

/** Calls `listener` on every change; returns the unsubscribe. */
export function subscribeSettingsEdits(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The edit under `key`, re-rendering on change. */
export function useSettingsEdit(key: string): SettingsEdit | null {
  return useSyncExternalStore(subscribeSettingsEdits, () => getSettingsEdit(key));
}
