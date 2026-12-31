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

/** Whose answer it is: all of it together. An item of another round is another answer. */
export interface AnswerPlace {
  /** The workspace tab. */
  tabId: string;
  taskId: string;
  runType: AnnotationRunType;
  itemId: string;
  /** The round the item was read in (`roundOf`). */
  round: string;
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

/** What is being written: a draft or a submission. */
export type AnswerWrite = "draft" | "submission";

/** One item in the question before a tab is closed. */
export interface UnsavedItem {
  itemId: string;
  /** Its place in his own list; null when it was never known. */
  position: number | null;
  /** What it is called; absent, it is called by its place. */
  name?: string;
}

/** A tab's id and an item's id come from the platform or the browser, and none of them has this. */
const SEPARATOR = "\u0000";
let answers: ReadonlyMap<string, KeptAnswer> = new Map();
let writes: ReadonlyMap<string, AnswerWrite> = new Map();
/** Comparing two long answers takes a while, and every reader of the store asks. */
const compared = new WeakMap<KeptAnswer, boolean>();
const listeners = new Set<() => void>();

function tell(): void {
  for (const listener of listeners) listener();
}

function emit(next: ReadonlyMap<string, KeptAnswer>): void {
  answers = next;
  tell();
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
export function answerKey({ tabId, taskId, runType, itemId, round }: AnswerPlace): string {
  return [tabId, taskId, runType, itemId, round].join(SEPARATOR);
}

function isOfTab(key: string, tabId: string): boolean {
  return key.startsWith(`${tabId}${SEPARATOR}`);
}

/**
 * Whether it differs from what is stored. While nobody knows whether the last
 * one that was sent arrived, it has to equal both of the two that may be
 * stored: taking a change back does not undo what the platform may have.
 */
function differs(answer: KeptAnswer): boolean {
  const known = compared.get(answer);
  if (known !== undefined) return known;
  const { content, base, sent } = answer;
  const result = !sameValue(content, base) || (sent !== null && !sameValue(content, sent.content));
  compared.set(answer, result);
  return result;
}

/**
 * Whether it belongs to other settings, or the item was taken from him and given
 * back within the round (design D4): an item nobody saved has the same revision
 * at every reading until then.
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

/**
 * Takes a later reading of the item that is on the page. What was changed and
 * not saved stays, with the revision it was read with; the same content stays
 * as the controls hold it. The clock goes on: it is the same opening.
 */
export function refreshAnswer(key: string, read: Omit<AnswerStart, "clock">): void {
  const before = getAnswer(key);
  if (before === null || differs(before)) return;
  const { content, revision, settings, position } = read;
  if (sameValue(before.content, content) && before.settings === settings) {
    if (before.revision !== revision) put(key, { ...before, base: content, revision, position });
    return;
  }
  startAnswer(key, { ...read, clock: before.clock });
}

/** Keeps every change of an open item; one that comes after it was cleared does not bring it back. */
export function changeAnswer(key: string, change: AnswerChange): void {
  const answer = getAnswer(key);
  if (answer === null) return;
  const { outputs, content, position } = change;
  put(key, { ...answer, outputs, content, position });
}

/** What he does to an open item: `change` takes what the controls hold by now. */
export function updateAnswer(
  key: string,
  change: (outputs: readonly OutputAnswer[]) => readonly OutputAnswer[],
  contentOf: (outputs: readonly OutputAnswer[]) => readonly StoredOutput[],
): void {
  const answer = getAnswer(key);
  if (answer === null) return;
  const outputs = change(answer.outputs);
  if (outputs === answer.outputs) return;
  changeAnswer(key, { outputs, content: contentOf(outputs), position: answer.position });
}

/** Its place in his own list has become known, or has changed. */
export function placeAnswer(key: string, position: number | null): void {
  const answer = getAnswer(key);
  if (answer === null || position === null || answer.position === position) return;
  put(key, { ...answer, position });
}

/**
 * Remembers what is sent now, before it is; until {@link answerSaved} or
 * {@link answerRefused} nobody knows whether it was stored. Null when the item
 * is not open.
 *
 * @param key The item.
 * @param content What is sent; what the item holds now when it is left out.
 */
export function rememberSent(key: string, content?: readonly StoredOutput[]): SentAnswer | null {
  const answer = getAnswer(key);
  if (answer === null) return null;
  const sent = { content: content ?? answer.content };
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

/** The answers of the same item in every round, or in the others alone. */
export function roundsOfItem(key: string, isOthersOnly = false): string[] {
  const item = key.slice(0, key.lastIndexOf(SEPARATOR) + 1);
  return [...answers.keys()].filter(
    (other) => other.startsWith(item) && !(isOthersOnly && other === key),
  );
}

/** Forgets one item's answer. */
export function discardAnswer(key: string): void {
  forget((other) => other === key);
}

/** The keys of everything that is kept for a workspace tab. */
export function keysOfTab(tabId: string): string[] {
  return [...answers.keys()].filter((key) => isOfTab(key, tabId));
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

/**
 * The items of a workspace tab that are not saved, in the order of his list;
 * unknown places come last. One that is not saved in two rounds is there once.
 */
export function unsavedAnswers(tabId: string): UnsavedItem[] {
  const placeOf = ({ position }: UnsavedItem) => position ?? Number.MAX_SAFE_INTEGER;
  const items = [...answers]
    .filter(([key, answer]) => isOfTab(key, tabId) && differs(answer))
    .map(([key, { position }]) => ({ itemId: key.split(SEPARATOR)[3] ?? "", position }));
  return [...new Map(items.map((item) => [item.itemId, item])).values()].sort(
    (a, b) => placeOf(a) - placeOf(b),
  );
}

/** What is being written of an item; null while nothing is. */
export function writeUnderWay(key: string): AnswerWrite | null {
  return writes.get(key) ?? null;
}

/**
 * Marks that an item is being written, at once and not with the next drawing,
 * so that two presses never send two requests.
 *
 * @returns False when it is being written already.
 */
export function beginWrite(key: string, write: AnswerWrite): boolean {
  if (writes.has(key)) return false;
  writes = new Map(writes).set(key, write);
  tell();
  return true;
}

/** The write of an item is over, whatever came of it. */
export function endWrite(key: string): void {
  writes = new Map([...writes].filter(([other]) => other !== key));
  tell();
}

/** Calls `listener` on every change; returns the unsubscribe. */
export function subscribeUnsavedAnswers(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
