/**
 * What a project leader has of each exception and has not confirmed, kept
 * outside the component tree (spec 04-02 §例外處置畫面的外殼 第 8 條;
 * final-exceptions ui-design §元件樹). It is in memory only, by workspace tab,
 * task, stage and exception: an answer may hold personal data and the computer
 * may be shared. It is never in the address, the browser's storage or the
 * console, and nothing of it is sent before he confirms.
 */
import type { ExceptionItemContentData } from "@/api/generated/label-suite.schemas";
import type { AnnotationRunType } from "@/lib/annotation-address";

import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import { leadClock, type LeadClock, type ReadAt } from "../submission/use-lead-time";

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
  /** How long he has looked at it. */
  clock: LeadClock;
}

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
const scopeOfKey = (key: string) => key.slice(0, key.lastIndexOf(SEPARATOR));

/** What is kept of an exception; null when it was not opened. */
export function getException(key: string): KeptException | null {
  return kept.get(key) ?? null;
}

/** Whether it is the one on the page of its tab, also while that tab is not shown. */
export function isOpenException(key: string): boolean {
  return opened.get(scopeOfKey(key)) === key && kept.has(key);
}

/** Opens an exception with a reading that was made for this opening. */
export function openException(key: string, start: ExceptionStart): void {
  opened.set(scopeOfKey(key), key);
  const tabId = key.split(SEPARATOR)[0] ?? "";
  const others = [...kept].filter(([other]) => !isOfTab(other, tabId));
  emit(new Map(others).set(key, { ...start, clock: leadClock(start.readAt) }));
}

/** The exception is not on the page any more: when he comes back to it, it is opened anew. */
export function leaveException(key: string): void {
  if (opened.get(scopeOfKey(key)) === key) opened.delete(scopeOfKey(key));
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

/** Calls `listener` on every change; returns the unsubscribe. */
export function subscribeUnsavedExceptions(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
