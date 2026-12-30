/**
 * What a reviewer has of each unit and has not sent, kept outside the component
 * tree (annotation-review-unit D4, D8; ui-design §決策草稿; api-contract
 * §一個單位在畫面上是一份快照). It is in memory only, by workspace tab, task,
 * stage and unit: an answer may hold personal data and the computer may be
 * shared.
 *
 * Everything of a unit is one snapshot: the answer under review with its marks,
 * the entities, the correction, the decisions and the revision of the draft.
 * While the unit is open a later reading only says which branch it is in; the
 * whole is replaced when the unit is opened again. Decisions are therefore never
 * saved with the mark of an answer he has not seen, and the revision only
 * changes with a save of his own, so another window's draft is never replaced.
 */
import type { ReviewWorkspaceUnitContentData } from "@/api/generated/label-suite.schemas";
import type { AnnotationRunType } from "@/lib/annotation-address";
import { sameValue } from "@/lib/same-value";

import type { OutputAnswer } from "../answering/use-item-answer";
import { type Rulings } from "./arbitration/unsaved-rulings";
import type { Decisions } from "./review-decisions";
import {
  begin,
  bodyOf,
  canDecide,
  canRule,
  changingOwn,
  isLosable,
  isMarked,
  isUnsaved,
  isWaiting,
  opening,
  withCorrection,
  type KeptReview,
  type OpeningNotes,
  type ReviewStart,
  type SentDraft,
  type UnitTitle,
} from "./review-snapshot";

/** Whose unit it is: the four together. */
export interface ReviewPlace {
  /** The workspace tab. */
  tabId: string;
  taskId: string;
  runType: AnnotationRunType;
  unitId: string;
}

/** One unit in the question before a tab is closed. */
export interface LosableReview {
  unitId: string;
  title: UnitTitle;
  position: number | null;
}

const SEPARATOR = "\u0000";
let reviews: ReadonlyMap<string, KeptReview> = new Map();
/** The open unit of each tab, task and stage. */
const opened = new Map<string, string>();
/** The units whose review is on its way, of every page: one may have been mounted anew. */
const sending = new Set<string>();
const listeners = new Set<() => void>();

function emit(next: ReadonlyMap<string, KeptReview>): void {
  reviews = next;
  for (const listener of listeners) listener();
}

function put(key: string, review: KeptReview): void {
  emit(new Map(reviews).set(key, review));
}

/** The key of a unit's review. */
export function reviewKey({ tabId, taskId, runType, unitId }: ReviewPlace): string {
  return [tabId, taskId, runType, unitId].join(SEPARATOR);
}

function isOfTab(key: string, tabId: string): boolean {
  return key.startsWith(`${tabId}${SEPARATOR}`);
}

/** The tab, the task and the stage of a key. */
function scopeOfKey(key: string): string {
  return key.slice(0, key.lastIndexOf(SEPARATOR));
}

/** Whether the unit on the page of a tab is one he can rule on, for the keys that are listed. */
export function hasOpenRuling(tabId: string): boolean {
  return [...opened.values()].some((key) => {
    const review = getReview(key);
    return isOfTab(key, tabId) && review !== null && canRule(review);
  });
}

/** What is kept of a unit; null when it is not open and has nothing to keep. */
export function getReview(key: string): KeptReview | null {
  return reviews.get(key) ?? null;
}

/** Whether it is the unit on the page of its tab, also while that tab is not shown. */
export function isOpenReview(key: string): boolean {
  return opened.get(scopeOfKey(key)) === key && reviews.has(key);
}

/**
 * Opens a unit with a reading that was made for this opening. The tab's other
 * units that hold nothing to keep are forgotten.
 *
 * @returns What is to be told, once.
 */
export function openReview(key: string, start: ReviewStart): OpeningNotes {
  const { review, notes } = opening(getReview(key), start);
  const tabId = key.split(SEPARATOR)[0] ?? "";
  const kept = [...reviews].filter(([other, each]) => !isOfTab(other, tabId) || isMarked(each));
  opened.set(scopeOfKey(key), key);
  emit(new Map(kept).set(key, review));
  return notes;
}

/** The unit is not on the page any more: when he comes back to it, it is opened anew. */
export function leaveReview(key: string): void {
  if (opened.get(scopeOfKey(key)) === key) opened.delete(scopeOfKey(key));
}

/**
 * Takes a later reading of the open unit. Where he decides, or has chosen
 * something of what is in dispute, only another branch changes anything, and
 * then everything: what he held of the unit goes. What he can only read is
 * always the newest.
 *
 * @returns Whether the unit was replaced.
 */
export function refreshReview(key: string, unit: ReviewWorkspaceUnitContentData): boolean {
  const review = getReview(key);
  if (review === null || !isOpenReview(key)) return false;
  const isHeld = canDecide(review) || (canRule(review) && isLosable(review));
  // A ruling takes the change of his own review away: it could not be sent any more.
  const isFrozen = review.changing !== null && unit.ruling !== null;
  const isSame = !isFrozen && (isHeld || sameValue(review.unit, unit));
  if (review.unit.branch === unit.branch && isSame) return false;
  put(key, begin({ ...review, unit }).review);
  return true;
}

/** Changes what one that can be decided holds; while it is being sent, nothing does. */
function change(key: string, by: (review: KeptReview) => KeptReview): void {
  const review = getReview(key);
  if (review === null || !canDecide(review) || sending.has(key)) return;
  const next = by(review);
  if (next !== review) put(key, next);
}

/** Changes the decisions of a unit: it is given the ones of now, whatever is drawn. */
export function changeDecisions(key: string, by: (decisions: Decisions) => Decisions): void {
  change(key, (review) => {
    const decisions = by(review.decisions);
    return decisions === review.decisions ? review : { ...review, decisions };
  });
}

/**
 * Changes the correction of a unit, and takes back the decisions that were
 * about another answer.
 *
 * @returns The output types that lost their decision.
 */
export function changeCorrection(
  key: string,
  by: (outputs: readonly OutputAnswer[]) => readonly OutputAnswer[],
): string[] {
  let lost: string[] = [];
  change(key, (review) => {
    const outputs = by(review.outputs);
    if (outputs === review.outputs) return review;
    const { review: next, reset } = withCorrection(review, outputs);
    lost = reset;
    return next;
  });
  return lost;
}

/** Changes what is chosen of the items in dispute; while it is being sent, nothing does. */
export function changeRulings(key: string, by: (rulings: Rulings) => Rulings): void {
  const review = getReview(key);
  if (review === null || !canRule(review) || sending.has(key)) return;
  const rulings = by(review.rulings);
  if (rulings !== review.rulings) put(key, { ...review, rulings });
}

/** He changes the review he sent of the unit. Nothing of it is saved until he sends it. */
export function changeOwnReview(key: string): void {
  const review = getReview(key);
  if (review !== null) put(key, changingOwn(review));
}

/** He keeps the review he sent after all: what he changed of it goes, and nothing is written. */
export function keepOwnReview(key: string): void {
  const review = getReview(key);
  if (review === null || review.changing === null || sending.has(key)) return;
  put(key, begin(review).review);
}

/**
 * The review of a unit, or the ruling on it, goes out now: until {@link
 * endReview} nothing of it can be changed, no draft of it is saved, and it is not sent a second time.
 *
 * @returns The snapshot to send; null when there is none, or one is on its way.
 */
export function beginReview(key: string): KeptReview | null {
  const review = getReview(key);
  if (review === null || sending.has(key)) return null;
  if (!canDecide(review) && !canRule(review)) return null;
  sending.add(key);
  emit(reviews);
  return review;
}

/** What became of it is known; what is left of the unit can be changed and saved again. */
export function endReview(key: string): void {
  if (sending.delete(key)) emit(reviews);
}

/** Whether the review of a unit is on its way. */
export function isSendingReview(key: string): boolean {
  return sending.has(key);
}

/** Its place in the left column has become known, or has changed. */
export function placeReview(key: string, position: number | null): void {
  const review = getReview(key);
  if (review === null || position === null || review.position === position) return;
  put(key, { ...review, position });
}

/**
 * What is to be saved now, and remembers it before it is sent. A save nobody
 * answered comes first, the very same again: were it another one, and the first
 * had arrived, his own save would look like another window's.
 *
 * @returns Null when there is nothing to save, or no use in trying.
 */
export function rememberDraft(key: string): SentDraft | null {
  const review = getReview(key);
  if (review === null || sending.has(key) || !isWaiting(review)) return null;
  if (review.sent !== null) return review.sent;
  const sent = { revision: review.revision, decisions: bodyOf(review) };
  put(key, { ...review, sent });
  return sent;
}

/** What became of `sent` is known. Nothing happens when the unit was cleared since. */
function settle(key: string, sent: SentDraft, result: Partial<KeptReview>): void {
  const review = getReview(key);
  if (review?.sent === sent) put(key, { ...review, ...result });
}

/** `sent` is saved under `revision`; what was changed after it was sent stays unsaved. */
export function draftSaved(key: string, sent: SentDraft, revision: string): void {
  const saved = sent.decisions;
  settle(key, sent, { sent: null, saved, revision, refused: null, trouble: null });
}

/** Nobody knows whether `sent` was saved. */
export function draftFailed(key: string, sent: SentDraft): void {
  settle(key, sent, { trouble: "failed" });
}

/** `sent` was not saved, and the same again would not be either. */
export function draftRefused(key: string, sent: SentDraft): void {
  settle(key, sent, { sent: null, refused: sent.decisions, trouble: "refused" });
}

/** `sent` was not saved, and what is to be said about it is the workspace's to show. */
export function draftDropped(key: string, sent: SentDraft): void {
  settle(key, sent, { sent: null, refused: sent.decisions, trouble: null });
}

/** Another window saved newer decisions; nothing of this one is saved any more. */
export function draftConflicts(key: string, sent: SentDraft): void {
  settle(key, sent, { sent: null, trouble: "newer" });
}

/** Forgets every review `gone` says yes to. */
function forget(gone: (key: string) => boolean): void {
  for (const [scope, key] of [...opened]) if (gone(key)) opened.delete(scope);
  const kept = [...reviews].filter(([key]) => !gone(key));
  if (kept.length !== reviews.size) emit(new Map(kept));
}

/** Forgets one unit. */
export function discardReview(key: string): void {
  forget((other) => other === key);
}

/** Forgets every unit of a workspace tab: the task may not be shown there any more. */
export function discardTabReviews(tabId: string): void {
  forget((key) => isOfTab(key, tabId));
}

/** Forgets every unit whose workspace tab is not in `liveTabIds`; all of them when it is empty. */
export function pruneUnsavedReviews(liveTabIds: readonly string[]): void {
  forget((key) => !liveTabIds.some((tabId) => isOfTab(key, tabId)));
}

function anyOf(tabId: string | undefined, is: (review: KeptReview) => boolean): boolean {
  return [...reviews].some(
    ([key, review]) => (tabId === undefined || isOfTab(key, tabId)) && is(review),
  );
}

/** Whether a tab, or without `tabId` any of them, holds something not sent, saved or not. */
export function hasMarkedReviews(tabId?: string): boolean {
  return anyOf(tabId, isMarked);
}

/** Whether closing a tab, or without `tabId` a reload, would lose something. */
export function hasLosableReviews(tabId?: string): boolean {
  return anyOf(tabId, isLosable);
}

/** The keys of a task's and stage's units in a tab whose decisions are not saved. */
export function unsavedDraftKeys(scope: Omit<ReviewPlace, "unitId">): string[] {
  const prefix = reviewKey({ ...scope, unitId: "" });
  return [...reviews].flatMap(([key, review]) =>
    key.startsWith(prefix) && !sending.has(key) && isUnsaved(review) ? [key] : [],
  );
}

/** The units of a tab that would lose something, in the order of the left column; unknown places come last. */
export function losableReviews(tabId: string): LosableReview[] {
  const placeOf = ({ position }: LosableReview) => position ?? Number.MAX_SAFE_INTEGER;
  return [...reviews]
    .filter(([key, review]) => isOfTab(key, tabId) && isLosable(review))
    .map(([, { unit, title, position }]) => ({ unitId: unit.unitId, title, position }))
    .sort((a, b) => placeOf(a) - placeOf(b));
}

/** Calls `listener` on every change; returns the unsubscribe. */
export function subscribeUnsavedReviews(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
