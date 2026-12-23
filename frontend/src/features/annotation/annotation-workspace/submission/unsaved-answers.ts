/**
 * The answers nobody saved yet, kept outside the component tree
 * (annotation-submission design D4, D5; ui-design §還沒存的內容). Another item, a
 * sidebar click or another workspace tab takes the page away, and what was
 * answered has to be there on return, so it lives here by workspace tab, task,
 * stage and item. It stays in memory only: an answer may hold personal data
 * and the computer may be shared.
 *
 * Next to it stands what was sent last while nobody knows what became of it,
 * and the clock of this opening of the item.
 */
import type { AnnotationRunType } from "@/lib/annotation-address";
import { sameValue } from "@/lib/same-value";

import type { OutputAnswer } from "../answering/use-item-answer";
import type { StoredOutput, StoredStatus } from "./stored-answer";
import type { LeadClock } from "./use-lead-time";

/** Whose answer it is: the four together. */
export interface AnswerPlace {
  /** The workspace tab. */
  tabId: string;
  taskId: string;
  runType: AnnotationRunType;
  itemId: string;
}

/** What was read of an item, to tell whether a kept answer still belongs to it. */
export interface AnswerRead {
  status: StoredStatus;
  /** Names the version of the stored answer; there is one when nothing is stored, too. */
  revision: string;
  /** What the task's settings hold, as one string. */
  settings: string;
}

/** What the controls hold, twice: as they need it, and as it is sent. */
export interface AnswerChange {
  /** What the controls hold. */
  outputs: readonly OutputAnswer[];
  /** The same as it is sent. */
  content: readonly StoredOutput[];
  /** The item's place in his own list, from 1; null while it is not known. */
  position: number | null;
}

/** An item as it is opened. */
export interface AnswerStart extends AnswerRead, AnswerChange {
  /** The clock of this opening. */
  clock: LeadClock;
}

/** One answer that was sent. Only the very same object is given a result. */
export interface SentAnswer {
  /** What was sent. */
  content: readonly StoredOutput[];
}

/** An opened item's answer. */
export interface KeptAnswer extends AnswerChange {
  /** What is stored, or what the item started with when nothing is. */
  base: readonly StoredOutput[];
  /** The revision `base` was read or saved with; it goes with the next write. */
  revision: string;
  /** What the settings held. */
  settings: string;
  /** The clock of this opening. */
  clock: LeadClock;
  /** What was sent last and has no known result; null when there is none. */
  sent: SentAnswer | null;
}

/** What an item that is opened starts from. */
export type Reopened =
  | { kind: "kept"; answer: KeptAnswer }
  /** What was not saved belongs to an earlier round or to other settings: it has to go, and to be told. */
  | { kind: "outdated" }
  | { kind: "none" };

/** One item in the question before a tab is closed. */
export interface UnsavedItem {
  itemId: string;
  /** Its place in his own list; null when it was never known. */
  position: number | null;
}

/** A tab's id and an item's id come from the platform or the browser, and none of them has this. */
const SEPARATOR = "\u0000";
let answers: ReadonlyMap<string, KeptAnswer> = new Map();
const listeners = new Set<() => void>();

function emit(next: ReadonlyMap<string, KeptAnswer>): void {
  answers = next;
  for (const listener of listeners) listener();
}

function put(key: string, answer: KeptAnswer): void {
  emit(new Map(answers).set(key, answer));
}

/** Forgets every answer `gone` says yes to. */
function forget(gone: (key: string, answer: KeptAnswer) => boolean): void {
  const kept = [...answers].filter(([key, answer]) => !gone(key, answer));
  if (kept.length !== answers.size) emit(new Map(kept));
}

/** The key of an item's answer. */
export function answerKey({ tabId, taskId, runType, itemId }: AnswerPlace): string {
  return [tabId, taskId, runType, itemId].join(SEPARATOR);
}

function isOfTab(key: string, tabId: string): boolean {
  return key.startsWith(`${tabId}${SEPARATOR}`);
}

/**
 * Whether it differs from what is stored. While nobody knows whether the last
 * one that was sent arrived, it has to equal both of the two that may be
 * stored: taking a change back does not undo what the platform may have.
 */
function differs({ content, base, sent }: KeptAnswer): boolean {
  return !sameValue(content, base) || (sent !== null && !sameValue(content, sent.content));
}

/**
 * Whether it belongs to other settings or to an earlier round (design D4). In
 * one round an item nobody saved has the same revision at every reading, so
 * another one says that the item was given out anew.
 */
function isOutdated(answer: KeptAnswer, read: AnswerRead): boolean {
  const givenAnew = read.status === "pending" && read.revision !== answer.revision;
  return givenAnew || read.settings !== answer.settings;
}

/** The answer under `key`, saved or not; null when the item is not open and has nothing to keep. */
export function getAnswer(key: string): KeptAnswer | null {
  return answers.get(key) ?? null;
}

/** Whether the item has changes that are not saved. */
export function isUnsaved(key: string): boolean {
  const answer = getAnswer(key);
  return answer !== null && differs(answer);
}

/**
 * What the item starts from, now that it was read; it changes nothing. For
 * `outdated` the page calls {@link discardAnswer} and says so.
 */
export function keptAnswer(key: string, read: AnswerRead): Reopened {
  const answer = getAnswer(key);
  if (answer === null || !differs(answer)) return { kind: "none" };
  return isOutdated(answer, read) ? { kind: "outdated" } : { kind: "kept", answer };
}

/**
 * Opens an item with what is stored or prefilled, or puts a later reading in
 * its place. What was changed and not saved is never replaced. The tab's other
 * items that hold nothing to keep are forgotten.
 */
export function startAnswer(key: string, start: AnswerStart): void {
  const before = getAnswer(key);
  if (before !== null && differs(before)) return;
  const { outputs, content, position, revision, settings, clock } = start;
  const sent = before !== null && !isOutdated(before, start) ? before.sent : null;
  const tabId = key.split(SEPARATOR)[0] ?? "";
  const kept = [...answers].filter(
    ([other, answer]) => !isOfTab(other, tabId) || answer.sent !== null || differs(answer),
  );
  const opened = { outputs, content, position, base: content, revision, settings, clock, sent };
  emit(new Map(kept).set(key, opened));
}

/** Keeps every change of an open item; one that comes after it was cleared does not bring it back. */
export function changeAnswer(key: string, change: AnswerChange): void {
  const answer = getAnswer(key);
  if (answer === null) return;
  const { outputs, content, position } = change;
  put(key, { ...answer, outputs, content, position });
}

/**
 * Remembers what is sent now, before it is; until {@link answerSaved} or
 * {@link answerRefused} nobody knows whether it was stored. Null when the item
 * is not open.
 */
export function rememberSent(key: string): SentAnswer | null {
  const answer = getAnswer(key);
  if (answer === null) return null;
  const sent = { content: answer.content };
  put(key, { ...answer, sent });
  return sent;
}

/** What became of `sent` is known. Nothing happens when the item was cleared or another one was sent since. */
function settle(key: string, sent: SentAnswer, result: Partial<KeptAnswer>): void {
  const answer = getAnswer(key);
  if (answer?.sent !== sent) return;
  put(key, { ...answer, ...result, sent: null });
}

/** `sent` is stored under `revision`; what was changed after it was sent stays unsaved. */
export function answerSaved(key: string, sent: SentAnswer, revision: string): void {
  settle(key, sent, { base: sent.content, revision });
}

/** `sent` was not stored, and that is certain. */
export function answerRefused(key: string, sent: SentAnswer): void {
  settle(key, sent, {});
}

/** Forgets one item's answer. */
export function discardAnswer(key: string): void {
  forget((other) => other === key);
}

/** Forgets every answer of a workspace tab: the task may not be shown there any more. */
export function discardTabAnswers(tabId: string): void {
  forget((key) => isOfTab(key, tabId));
}

/** Forgets every answer whose workspace tab is not in `liveTabIds`; all of them when it is empty. */
export function pruneUnsavedAnswers(liveTabIds: readonly string[]): void {
  forget((key) => !liveTabIds.some((tabId) => isOfTab(key, tabId)));
}

/** Whether any item is not saved: in one workspace tab, or without `tabId` in any of them. */
export function hasUnsavedAnswers(tabId?: string): boolean {
  return [...answers].some(
    ([key, answer]) => (tabId === undefined || isOfTab(key, tabId)) && differs(answer),
  );
}

/** The items of a workspace tab that are not saved, in the order of his list; unknown places come last. */
export function unsavedAnswers(tabId: string): UnsavedItem[] {
  const placeOf = ({ position }: UnsavedItem) => position ?? Number.MAX_SAFE_INTEGER;
  return [...answers]
    .filter(([key, answer]) => isOfTab(key, tabId) && differs(answer))
    .map(([key, { position }]) => ({ itemId: key.split(SEPARATOR)[3] ?? "", position }))
    .sort((a, b) => placeOf(a) - placeOf(b));
}

/** Calls `listener` on every change; returns the unsubscribe. */
export function subscribeUnsavedAnswers(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
