/**
 * Everything a reviewer has of one unit, as one snapshot (annotation-review-unit
 * D4; api-contract §一個單位在畫面上是一份快照): the answer under review with its
 * marks, the entities, the correction, the decisions and the revision of the
 * draft. The functions here give another whole and never a part, so decisions
 * cannot come to stand beside the mark of an answer he has not seen. Where it is
 * kept is `unsaved-reviews.ts`.
 */
import type {
  ReviewAnnotatorData,
  ReviewDecisionRequest,
  ReviewWorkspaceUnitContentData,
} from "@/api/generated/label-suite.schemas";
import { sameValue } from "@/lib/same-value";

import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import type { OutputAnswer } from "../answering/use-item-answer";
import { sentAnswer } from "../submission/sent-answer";
import type { StoredOutput } from "../submission/stored-answer";
import { leadClock, type LeadClock, type ReadAt } from "../submission/use-lead-time";
import { formOf, isSameAnswer } from "./answer-diff";
import { NO_RULINGS, hasRulings, type Rulings } from "./arbitration/unsaved-rulings";
import type { SentReviewOutput } from "./review-check";
import {
  NO_DECISION,
  afterEdit,
  decisionsToSave,
  takesReason,
  type Decisions,
} from "./review-decisions";
import { mergedCorrection, startOfCorrection } from "./reviewed-answer";

/** What a unit is called. */
export interface UnitTitle {
  /** What the item is called. */
  sampleId: string;
  /** Whose work it is; null when that is not known. */
  annotator: ReviewAnnotatorData | null;
}

/** A unit as it is opened. */
export interface ReviewStart {
  /** The unit as it was read. */
  unit: ReviewWorkspaceUnitContentData;
  /** When it was read; now, when that is left out. */
  readAt?: ReadAt;
  /** What the task's settings hold, as one string. */
  settings: string;
  /** The task's output types, in order. */
  outputTypes: readonly OutputType[];
  /** The item as the controls look at it. */
  item: AnswerItem;
  title: UnitTitle;
  /** Its place in the left column, from 1; null when it is not in there. */
  position: number | null;
}

/** One save. Only the very same object is given a result. */
export interface SentDraft {
  /** The revision it goes with. */
  revision: string;
  decisions: readonly ReviewDecisionRequest[];
}

/**
 * Why the decisions are not saved: no answer came, so it is tried again; the
 * platform did not take them, so it is not; or another window saved newer ones.
 */
export type DraftTrouble = "failed" | "refused" | "newer";

/** Everything of one unit; no part of it is ever replaced alone by what is read. */
export interface KeptReview extends ReviewStart {
  /** How long he has looked at it; it goes on as long as what he holds of it does. */
  clock: LeadClock;
  /** What the correction's controls hold. */
  outputs: readonly OutputAnswer[];
  /** The same as it is sent. */
  content: readonly StoredOutput[];
  /** The output types whose correction differs from the answer under review. */
  edited: Readonly<Partial<Record<string, boolean>>>;
  decisions: Decisions;
  /** The revision the next save goes with; it comes from the opening or from his own save. */
  revision: string;
  /** The decisions that are known to be saved, or that he began with. */
  saved: readonly ReviewDecisionRequest[];
  /** What was sent last and has no known result; null when there is none. */
  sent: SentDraft | null;
  /** The decisions the platform did not take. */
  refused: readonly ReviewDecisionRequest[] | null;
  trouble: DraftTrouble | null;
  /**
   * He changes the review he sent: what it was when he began, as it would be
   * sent. Null while he does not.
   */
  changing: readonly SentReviewOutput[] | null;
  /** What he has chosen of the items in dispute, for who can rule on them. */
  rulings: Rulings;
}

/** What is to be told once a unit is open. */
export interface OpeningNotes {
  /** How many decisions were on an answer the annotator has changed. */
  outdated: number;
  /** A decision was on a correction that is gone. */
  isLost: boolean;
}

/** A unit that was opened. */
export interface OpenedReview {
  review: KeptReview;
  notes: OpeningNotes;
}

const NO_REVISION = "";
const justNow = (): ReadAt => ({
  timestamp: new Date().toISOString(),
  receivedAt: performance.now(),
});
const bodies = new WeakMap<KeptReview, readonly ReviewDecisionRequest[]>();

/** The decisions as the next save would send them. */
export function bodyOf(review: KeptReview): readonly ReviewDecisionRequest[] {
  const known = bodies.get(review);
  if (known !== undefined) return known;
  const { outputTypes, decisions, edited, unit } = review;
  const marks = Object.fromEntries(
    unit.answer.outputs.map(({ outputType, answerMark }) => [outputType, answerMark]),
  );
  const body = decisionsToSave(
    decisions,
    outputTypes.map(({ key }) => key),
    marks,
    edited,
  );
  bodies.set(review, body);
  return body;
}

/** Whether he can decide on it: a unit that is his to review, or his own review that he changes. */
export function canDecide({ unit, changing }: KeptReview): boolean {
  return unit.branch === "reviewable" || changing !== null;
}

/** Whether he can rule on what is in dispute in it. */
export function canRule({ unit }: KeptReview): boolean {
  return unit.branch === "arbitration" && unit.arbitration !== null;
}

/**
 * The review as it is on the screen: every output type with its answer, also
 * one nobody changed, and a reason only where its field can be seen.
 */
export function sentOutputs({
  content,
  decisions,
}: Pick<KeptReview, "content" | "decisions">): SentReviewOutput[] {
  return content.map((answer) => {
    const { decision, reason } = decisions[answer.outputType] ?? NO_DECISION;
    return { ...answer, decision, reason: takesReason(decision) ? reason : "" };
  });
}

/** Whether some decision is not known to be saved as it is now; a review that was sent has no draft. */
export function isUnsaved(review: KeptReview): boolean {
  if (review.changing !== null) return false;
  // Another window's decisions are what is saved, whatever this one goes back to.
  return review.trouble === "newer" || hasChanged(review);
}

/** Whether he changed a decision since the last one he knows to be saved. */
function hasChanged(review: KeptReview): boolean {
  return review.sent !== null || !sameValue(review.saved, bodyOf(review));
}

function hasCorrection(review: KeptReview): boolean {
  return Object.values(review.edited).includes(true);
}

/** Whether a save would do something: one nobody answered comes first, then what has changed since. */
export function isWaiting(review: KeptReview): boolean {
  const { sent, trouble, saved, refused, changing } = review;
  if (trouble === "newer" || changing !== null) return false;
  if (sent !== null) return true;
  const body = bodyOf(review);
  return !sameValue(body, saved) && !sameValue(body, refused);
}

/** Whether closing the tab would lose something. */
export function isLosable(review: KeptReview): boolean {
  if (review.changing !== null) return !sameValue(sentOutputs(review), review.changing);
  if (canRule(review)) return hasRulings(review.rulings);
  return hasCorrection(review) || isUnsaved(review);
}

/** Whether it holds something not sent, saved or not. */
export function isMarked(review: KeptReview): boolean {
  return bodyOf(review).length > 0 || isLosable(review);
}

/** Which corrections differ from the answers under review. */
function editedOf({ unit, outputTypes }: ReviewStart, content: readonly StoredOutput[]) {
  return Object.fromEntries(
    outputTypes.map((output) => {
      const own = (each: { outputType: string }) => each.outputType === output.key;
      const [before, after] = [unit.answer.outputs.find(own), content.find(own)];
      const isEdited =
        before !== undefined && after !== undefined && !isSameAnswer(before, after, formOf(output));
      return [output.key, isEdited];
    }),
  );
}

/** The review with its correction, and what follows from it. */
function corrected(start: ReviewStart, outputs: readonly OutputAnswer[]) {
  const content = sentAnswer(outputs, start.outputTypes, start.item);
  return { outputs, content, edited: editedOf(start, content) };
}

/** A unit nothing is kept of: the answer under review and what the platform saved. */
export function begin(start: ReviewStart): OpenedReview {
  const { unit, outputTypes, item } = start;
  const draft = unit.branch === "reviewable" ? unit.draft : null;
  const restored = (draft?.decisions ?? []).filter(({ edited }) => !edited);
  const decisions = Object.fromEntries(
    restored.map(({ outputType, decision, reason }) => [outputType, { decision, reason }]),
  );
  const review: KeptReview = {
    ...start,
    clock: leadClock(start.readAt ?? justNow()),
    ...corrected(start, startOfCorrection(outputTypes, item, unit.answer.outputs)),
    decisions,
    revision: draft?.revision ?? NO_REVISION,
    saved: [],
    sent: null,
    refused: null,
    trouble: null,
    changing: null,
    rulings: NO_RULINGS,
  };
  return {
    review: { ...review, saved: bodyOf(review) },
    notes: {
      outdated: draft?.outdatedCount ?? 0,
      isLost: restored.length < (draft?.decisions.length ?? 0),
    },
  };
}

/**
 * Begins to change the review he sent: with his own answers, decisions and
 * reasons. The answer under review stays the annotator's.
 *
 * @returns The same review when there is none to change.
 */
export function changingOwn(review: KeptReview): KeptReview {
  const { unit, outputTypes, item, changing, readAt } = review;
  if (unit.branch !== "own_dispute" || unit.review === null || changing !== null) return review;
  if (unit.ruling !== null) return review;
  const { outputs } = unit.review;
  const decisions = Object.fromEntries(
    outputs.map(({ outputType, decision, reason }) => [outputType, { decision, reason }]),
  );
  const answers = corrected(review, startOfCorrection(outputTypes, item, outputs));
  return {
    ...review,
    ...answers,
    decisions,
    clock: leadClock(readAt ?? justNow()),
    changing: sentOutputs({ content: answers.content, decisions }),
  };
}

/** Whether what the platform has now is the save nobody answered. */
function hasArrived({ sent }: KeptReview, { draft }: ReviewWorkspaceUnitContentData): boolean {
  if (sent === null || draft === null) return false;
  if (draft.decisions.length + draft.outdatedCount !== sent.decisions.length) return false;
  return draft.decisions.every((saved) =>
    sent.decisions.some(({ outputType, decision, reason, edited }) =>
      sameValue(saved, { outputType, decision, reason, edited }),
    ),
  );
}

/** Puts what he holds of a unit over a newer reading of it. */
function merge(kept: KeptReview, start: ReviewStart): OpenedReview {
  const fresh = begin(start).review;
  const markOf = ({ unit }: ReviewStart, key: string) =>
    unit.answer.outputs.find(({ outputType }) => outputType === key)?.answerMark ?? null;
  const changed = start.outputTypes
    .map(({ key }) => key)
    .filter((key) => markOf(kept, key) !== markOf(start, key));
  const { outputs, dropped } = mergedCorrection(
    start.outputTypes,
    kept.outputs,
    fresh.outputs,
    new Set(changed),
  );
  const hasLeft = (key: string) => !dropped.has(key);
  const decisions = Object.fromEntries(
    Object.entries(kept.decisions).filter(([key]) => hasLeft(key)),
  );
  const outdated = [...dropped].filter((key) => (kept.decisions[key]?.decision ?? null) !== null);
  const { sent, trouble } = kept;
  const isSettled = hasArrived(kept, start.unit);
  const known = isSettled && sent !== null ? sent.decisions : kept.saved;
  const review: KeptReview = {
    ...fresh,
    clock: kept.clock,
    ...corrected(start, outputs),
    decisions,
    saved: known.filter(({ outputType }) => hasLeft(outputType)),
    sent: isSettled ? null : sent,
    refused: kept.refused,
    trouble: isSettled ? null : trouble,
  };
  return { review, notes: { outdated: outdated.length, isLost: false } };
}

/**
 * Whether he had changed his own review of the unit and it still is his to
 * change. It stays whole, with its own marks: were there a newer review of his
 * by now, the platform says so when this one is sent.
 */
function isChangedOwn(kept: KeptReview, { unit, settings }: ReviewStart): boolean {
  // Once somebody has ruled on it nothing of his review can be changed.
  if (unit.branch !== "own_dispute" || unit.ruling !== null) return false;
  if (kept.changing === null) return false;
  return kept.settings === settings && isLosable(kept);
}

/**
 * Whether he has chosen something of what is in dispute now. It stays whole,
 * with the items he saw; once the reviewer has changed his review they are
 * others, and he begins anew.
 */
function isBeingRuled(kept: KeptReview, { unit, settings }: ReviewStart): boolean {
  if (!canRule(kept) || !hasRulings(kept.rulings) || unit.branch !== "arbitration") return false;
  return kept.settings === settings && kept.unit.reviewRevision === unit.reviewRevision;
}

/**
 * Whether a reading takes choices of his away because somebody else has ruled
 * on the unit. Of a ruling he sent himself, and never heard of, it is not said.
 */
export function isOverruled(kept: KeptReview, unit: ReviewWorkspaceUnitContentData): boolean {
  if (!canRule(kept) || !hasRulings(kept.rulings) || kept.rulings.isUnsure) return false;
  return unit.ruling !== null || unit.route === "arbitration" || unit.route === "exception";
}

/** What a unit is opened with, by what is kept of it and what was read for this opening. */
export function opening(kept: KeptReview | null, start: ReviewStart): OpenedReview {
  const { branch, draft } = start.unit;
  if (kept !== null && (isChangedOwn(kept, start) || isBeingRuled(kept, start))) {
    const { title, position } = start;
    return { review: { ...kept, title, position }, notes: { outdated: 0, isLost: false } };
  }
  const isHis = kept?.unit.branch === "reviewable" && branch === "reviewable" && draft !== null;
  if (!isHis || kept.settings !== start.settings) return begin(start);
  if (draft.revision === kept.revision || hasArrived(kept, start.unit)) return merge(kept, start);
  if (!hasChanged(kept) && !hasCorrection(kept)) return begin(start);
  // Another window saved newer ones: what he holds stays whole, and is not saved over them.
  const review: KeptReview = { ...kept, sent: null, trouble: "newer" };
  return { review, notes: { outdated: 0, isLost: false } };
}

/**
 * Changes the correction, and takes back the decisions that were about another
 * answer.
 *
 * @returns The review, and the output types that lost their decision.
 */
export function withCorrection(
  review: KeptReview,
  outputs: readonly OutputAnswer[],
): { review: KeptReview; reset: string[] } {
  const next = corrected(review, outputs);
  const changed = review.outputTypes.filter((output, index) => {
    const [before, after] = [review.content[index], next.content[index]];
    if (before === undefined || after === undefined) return false;
    return !isSameAnswer(before, after, formOf(output));
  });
  const { decisions, reset } = afterEdit(
    review.decisions,
    changed.map(({ key }) => key),
  );
  return { review: { ...review, ...next, decisions }, reset };
}
