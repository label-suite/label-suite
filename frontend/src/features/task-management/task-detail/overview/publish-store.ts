/**
 * The next-step card's actions not finished yet, kept outside the component
 * tree (ui-design §狀態管理; spec task-publication 「離開前先問還沒完成的發布」,
 * spec task-lifecycle 「離開前先問還沒完成的動作」). The shell unmounts the page
 * on a sidebar click or another workspace tab, so the open dialog, the typed
 * notes or reason, a send still out and the key of a publication without a
 * result live here, keyed as the settings edits are (`settingsEditKey`). It
 * stays in memory only: the notes and the reason may quote answers and never
 * reach the browser's storage or the address (Hard Rule 6).
 */
import { useSyncExternalStore } from "react";

import type {
  TaskCycleClosureCreateKind,
  TaskPublicationCreate,
  TaskPublicationOptionData,
} from "@/api/generated/label-suite.schemas";
import { sameValue } from "@/lib/same-value";

import { workspaceTabOf } from "../settings/settings-edit-store";
import type { ConfirmedPublication } from "./publish-confirm-dialog";
import { EMPTY_REVISION, type RevisionDraft } from "./revision-notes";

/** The two ways to close a cycle, and the retry of a failed computation. */
export type LifecycleAction = TaskCycleClosureCreateKind | "iaa_retry";

/** One of the next-step card's actions as it is sent. */
export type OverviewSend = TaskPublicationOptionData["kind"] | LifecycleAction;

/** One publication on its way through the dialogs, from the press on. */
export interface PublishSteps extends ConfirmedPublication {
  /** The dialog open now. */
  step: "confirm" | "notes";
  /** Whether it needs revision notes. */
  notesRequired: boolean;
  /** The cycle when the button was pressed; null for a draft. */
  cycleNo: number | null;
  /** The latest round when the button was pressed. */
  latestRoundNo: number | null;
}

/** The open question before a return to draft. */
export interface BackToDraftSteps {
  /** The cycle when the button was pressed. */
  cycleNo: number;
  /** The round when the button was pressed. */
  roundNo: number;
  /** The reason as typed. */
  reason: string;
}

/** One request and the key it is sent with. */
export interface PublishAttempt {
  /** Its `Idempotency-Key`. */
  key: string;
  /** What it sends. */
  request: TaskPublicationCreate;
}

/** What one workspace tab has open for one task. */
export interface PublishWork {
  /** The dialogs' publication, or null while none is open. */
  steps: PublishSteps | null;
  /** The revision notes as typed. */
  notes: RevisionDraft;
  /** The return to draft being asked about, or null while its dialog is closed. */
  backToDraft: BackToDraftSteps | null;
  /**
   * The one action being sent, until its reads are back; null when nothing is.
   * This is the lock of all of them: each send opens only the one it closed.
   */
  sending: { readonly action: OverviewSend } | null;
  /** The request out now, or the last one without a result; its key is used again for the same content. */
  attempt: PublishAttempt | null;
  /** True while nobody knows whether `attempt` was published. */
  unanswered: boolean;
}

const NOTHING: PublishWork = {
  steps: null,
  notes: EMPTY_REVISION,
  backToDraft: null,
  sending: null,
  attempt: null,
  unanswered: false,
};

let entries: ReadonlyMap<string, PublishWork> = new Map();
const listeners = new Set<() => void>();

function emit(next: ReadonlyMap<string, PublishWork>): void {
  entries = next;
  for (const listener of listeners) listener();
}

/** The work under `key`; nothing open when there is none. */
export function getPublishWork(key: string): PublishWork {
  return entries.get(key) ?? NOTHING;
}

/** Changes the work under `key`; returning it unchanged writes nothing. */
export function updatePublishWork(key: string, change: (work: PublishWork) => PublishWork): void {
  const work = getPublishWork(key);
  const next = change(work);
  if (next !== work) emit(new Map(entries).set(key, next));
}

/** Forgets the work under `key`; a request already out still finishes. */
export function discardPublishWork(key: string): void {
  if (!entries.has(key)) return;
  const next = new Map(entries);
  next.delete(key);
  emit(next);
}

/** Forgets the work of every workspace tab not in `liveTabIds`. */
export function prunePublishWork(liveTabIds: readonly string[]): void {
  const live = new Set(liveTabIds);
  const kept = [...entries].filter(([key]) => live.has(workspaceTabOf(key)));
  if (kept.length !== entries.size) emit(new Map(kept));
}

/**
 * Whether leaving would lose something: typed notes or a typed reason, a send
 * still out, or a publication nobody knows the result of. The other actions
 * have no key to send again with, so without a result they lose nothing.
 */
export function isPublishUnfinished(key: string): boolean {
  const { steps, notes, backToDraft, sending, unanswered } = getPublishWork(key);
  const typed =
    (steps?.step === "notes" && !sameValue(notes, EMPTY_REVISION)) ||
    (backToDraft !== null && backToDraft.reason.trim() !== "");
  return typed || sending !== null || unanswered;
}

/** Calls `listener` on every change; returns the unsubscribe. */
export function subscribePublishWork(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The work under `key`, re-rendering on change. */
export function usePublishWork(key: string): PublishWork {
  return useSyncExternalStore(subscribePublishWork, () => getPublishWork(key));
}
