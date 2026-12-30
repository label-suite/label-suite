/**
 * What a project leader has of each exception and has not confirmed, kept
 * outside the component tree (spec 04-02 §例外處置畫面的外殼 第 8 條;
 * final-exceptions ui-design §元件樹). It is in memory only, by workspace tab,
 * task, stage and exception: an answer may hold personal data and the computer
 * may be shared. It is never in the address, the browser's storage or the
 * console, and nothing of it is sent before he confirms.
 */
import type { AnswerMarkData, ExceptionItemContentData } from "@/api/generated/label-suite.schemas";
import type { RelationDraft } from "@/components/answer-controls/use-relation-builder";
import type { AnnotationRunType } from "@/lib/annotation-address";
import type { Misfit } from "@/lib/final-answer";
import { sameValue } from "@/lib/same-value";

import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import type { OutputAnswer } from "../answering/use-item-answer";
import { leadClock, type LeadClock, type ReadAt } from "../submission/use-lead-time";
import type { CustomError } from "./custom-check";
import type { ExceptionAction } from "./exception-outcome";
import { blankAnswer, writtenAnswer, type Written } from "./written-answer";

/** An exception as it is opened. */
export interface ExceptionStart {
  /** What the platform gives of it. */
  content: ExceptionItemContentData;
  /** When it was read. */
  readAt: ReadAt;
  /** What the task's settings hold, as one string. */
  settings: string;
  /** The task's output types, in order. */
  outputTypes: readonly OutputType[];
  /** The item as the controls look at it. */
  item: AnswerItem;
}

/** Everything of one exception. */
export interface KeptException extends ExceptionStart {
  /** How long he has looked at it; it goes on as long as what he holds of it does. */
  clock: LeadClock;
  /** What he has chosen; null while nothing is. */
  action: ExceptionAction | null;
  /** Why; empty without a reason. */
  reason: string;
  /** What the controls of an answer of his own hold; null until he first chose to write one. */
  custom: OutputAnswer | null;
  /**
   * Every entity he was given to choose from since he began, for relations: one
   * that is not there any more is still an end he may have drawn. Null for anything else.
   */
  offered: readonly AnswerMarkData[] | null;
  /** The parts of a relation he has not added yet; null for none. */
  draft: RelationDraft | null;
  /** Why the side he takes did not fit when he last confirmed; null while nothing is said. */
  misfit: Misfit["code"] | null;
  /** What was wrong with the answer he writes when he last confirmed. */
  faults: readonly CustomError[];
  /** Somebody was first: he has to read it again before he can confirm. */
  isChanged: boolean;
}

/** Nothing is said about what he holds. */
const UNTOLD = { misfit: null, faults: [], isChanged: false } as const;

/** Whose exception it is: the four together. */
export interface ExceptionPlace {
  /** The workspace tab. */
  tabId: string;
  taskId: string;
  runType: AnnotationRunType;
  exceptionId: string;
}

const SEPARATOR = "\u0000";
let kept: ReadonlyMap<string, KeptException> = new Map();
/** The open exception of each tab, task and stage. */
const opened = new Map<string, string>();
/** The exceptions whose decision is on its way, of every page: one may have been mounted anew. */
const sending = new Set<string>();
const listeners = new Set<() => void>();

function emit(next: ReadonlyMap<string, KeptException>): void {
  kept = next;
  for (const listener of listeners) listener();
}

/** The key of an exception. */
export function exceptionKeyOf({ tabId, taskId, runType, exceptionId }: ExceptionPlace): string {
  return [tabId, taskId, runType, exceptionId].join(SEPARATOR);
}

const isOfTab = (key: string, tabId: string) => key.startsWith(`${tabId}${SEPARATOR}`);
/** The tab, the task and the stage of a key. */
export function workspaceOf(key: string): string {
  return key.slice(0, key.lastIndexOf(SEPARATOR));
}

/** What is kept of an exception; null when it was not opened. */
export function getException(key: string): KeptException | null {
  return kept.get(key) ?? null;
}

/** Whether it is the one on the page of its tab, also while that tab is not shown. */
export function isOpenException(key: string): boolean {
  return opened.get(workspaceOf(key)) === key && kept.has(key);
}

/** Whether he has filled in any of an answer of his own, also while another decision is chosen. */
function hasWritten({ custom, draft }: KeptException): boolean {
  if (draft !== null && Object.values(draft).some((slot) => slot !== null)) return true;
  return custom !== null && (custom.bypassed || !sameValue(custom.value, custom.start.value));
}

/** Whether he would lose anything of it. */
const isHeld = (exception: KeptException) =>
  exception.action !== null || exception.reason.trim() !== "" || hasWritten(exception);

/** One exception in the question before a tab is closed. */
export interface UnsavedException extends Pick<
  ExceptionItemContentData,
  "exceptionId" | "sampleId" | "annotator" | "position"
> {
  outputType: string;
}

/** An exception nobody has begun on, or what he had of it with what it is now. */
function begun(start: ExceptionStart, before: KeptException | null): KeptException {
  const { connectableEntities, customAnswer } = start.content;
  if (before === null || !isHeld(before)) {
    const nothing = { action: null, reason: "", custom: null, draft: null };
    const fresh = { clock: leadClock(start.readAt), offered: connectableEntities };
    return { ...start, ...fresh, ...nothing, ...UNTOLD };
  }
  const { clock, reason } = before;
  // The controls of other settings do not fit what he filled in.
  const isSame = before.settings === start.settings;
  const custom = isSame ? before.custom : null;
  const draft = isSame ? before.draft : null;
  // An answer of his own is not offered any more once an item of its output type is left out.
  const isOffered = custom !== null && customAnswer.isOffered;
  // After a change he decides again, with what he wrote still there.
  const isKept = !before.isChanged && (before.action !== "custom" || isOffered);
  const action = isKept ? before.action : null;
  const offered =
    connectableEntities === null
      ? before.offered
      : [...(before.offered ?? []), ...connectableEntities];
  return { ...start, clock, reason, action, custom, draft, offered, ...UNTOLD };
}

/** The output type of the item he settles. */
function outputOf({ content, outputTypes }: ExceptionStart): OutputType | undefined {
  const type = content.items[content.openItem]?.outputType;
  return outputTypes.find(({ key }) => key === type);
}

const written = new WeakMap<KeptException, Written>();

/** The answer he writes as it would be sent, with what is wrong with it; null with another decision. */
export function writtenOf(exception: KeptException): Written | null {
  const { action, custom, content, item, offered } = exception;
  const output = outputOf(exception);
  if (action !== "custom" || custom === null || output === undefined) return null;
  const known = written.get(exception);
  if (known !== undefined) return known;
  const connectable = content.connectableEntities;
  const found = writtenAnswer({ custom, output, item, connectable, offered });
  written.set(exception, found);
  return found;
}

/**
 * Opens an exception with a reading that was made for this opening. What he
 * holds of it stays; the tab's others that hold nothing are forgotten.
 */
export function openException(key: string, start: ExceptionStart): void {
  opened.set(workspaceOf(key), key);
  const tabId = key.split(SEPARATOR)[0] ?? "";
  const next = begun(start, getException(key));
  const others = [...kept].filter(([other, each]) => !isOfTab(other, tabId) || isHeld(each));
  emit(new Map(others).set(key, next));
}

/**
 * Puts what an exception is now under what he holds of it, on the page or not.
 * Nothing happens when nothing is kept of it any more.
 */
export function updateException(key: string, by: Pick<ExceptionStart, "content" | "readAt">): void {
  const exception = getException(key);
  if (exception !== null) emit(new Map(kept).set(key, begun({ ...exception, ...by }, exception)));
}

/** Changes what he holds of an exception; while it is on its way, nothing does. */
function change(key: string, by: (exception: KeptException) => Partial<KeptException>): void {
  const exception = getException(key);
  if (exception !== null && !sending.has(key))
    emit(new Map(kept).set(key, { ...exception, ...by(exception) }));
}

/** He chose one of the four; nothing is sent. */
export function chooseAction(key: string, action: ExceptionAction): void {
  change(key, (exception) => {
    // What was said about the decision before is not true any more; that somebody was first is.
    const { isChanged } = exception;
    if (action !== "custom" || exception.custom !== null) return { ...UNTOLD, isChanged, action };
    const output = outputOf(exception);
    // It begins empty, whatever either side has.
    const custom = output === undefined ? null : blankAnswer(output, exception.item);
    return { ...UNTOLD, isChanged, action, custom };
  });
}

/** He changed the answer he writes: it is given the one of now, whatever is drawn. */
export function changeCustom(
  key: string,
  by: (outputs: readonly OutputAnswer[]) => readonly OutputAnswer[],
): void {
  change(key, ({ custom, draft }) => {
    if (custom === null) return {};
    const next = by([custom])[0] ?? custom;
    // 「無法判定」 starts the controls over, and what was half drawn in them goes.
    return {
      custom: next,
      draft: next.bypassed === custom.bypassed ? draft : null,
      faults: [],
    };
  });
}

/** He filled or emptied a part of a relation he has not added yet. */
export function changeDraft(key: string, draft: RelationDraft): void {
  change(key, () => ({ draft }));
}

/** What was found when he confirmed: it stands with what it is about until that changes. */
export function tellOf(
  key: string,
  found: Partial<Pick<KeptException, "misfit" | "faults" | "isChanged">>,
): void {
  change(key, () => found);
}

/**
 * The decision goes out now: until {@link endException} nothing of it can be
 * changed, and it is not sent a second time.
 *
 * @returns The snapshot to send; null when there is none, or one is on its way.
 */
export function beginException(key: string): KeptException | null {
  const exception = getException(key);
  if (exception === null || exception.action === null || sending.has(key)) return null;
  sending.add(key);
  emit(kept);
  return exception;
}

/** What became of it is known; what is left can be changed and sent again. */
export function endException(key: string): void {
  if (sending.delete(key)) emit(kept);
}

/** Whether the decision on an exception is on its way. */
export function isSendingException(key: string): boolean {
  return sending.has(key);
}

/** He wrote why. */
export function writeReason(key: string, reason: string): void {
  change(key, () => ({ reason }));
}

/** The exception is not on the page any more: when he comes back to it, it is opened anew. */
export function leaveException(key: string): void {
  if (opened.get(workspaceOf(key)) === key) opened.delete(workspaceOf(key));
}

/** Forgets every exception `gone` says yes to. */
function forget(gone: (key: string) => boolean): void {
  for (const [scope, key] of [...opened]) if (gone(key)) opened.delete(scope);
  const left = [...kept].filter(([key]) => !gone(key));
  if (left.length !== kept.size) emit(new Map(left));
}

/** Forgets one exception. */
export function discardException(key: string): void {
  forget((other) => other === key);
}

/** Forgets every exception of a workspace tab: the task may not be shown there any more. */
export function discardTabExceptions(tabId: string): void {
  forget((key) => isOfTab(key, tabId));
}

/** Forgets every exception whose workspace tab is not in `liveTabIds`; all of them when it is empty. */
export function pruneUnsavedExceptions(liveTabIds: readonly string[]): void {
  forget((key) => !liveTabIds.some((tabId) => isOfTab(key, tabId)));
}

/** Whether a tab, or without `tabId` any of them, holds something he has not confirmed. */
export function hasUnsavedExceptions(tabId?: string): boolean {
  return [...kept].some(
    ([key, each]) => (tabId === undefined || isOfTab(key, tabId)) && isHeld(each),
  );
}

/** The exceptions of a tab that would lose something, in the order of the left column. */
export function unsavedExceptions(tabId: string): UnsavedException[] {
  return [...kept]
    .filter(([key, each]) => isOfTab(key, tabId) && isHeld(each))
    .map(([, { content }]) => {
      const { exceptionId, sampleId, annotator, position, items, openItem } = content;
      const outputType = items[openItem]?.outputType ?? "";
      return { exceptionId, sampleId, annotator, position, outputType };
    })
    .sort((a, b) => a.position - b.position);
}

/** Calls `listener` on every change; returns the unsubscribe. */
export function subscribeUnsavedExceptions(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
