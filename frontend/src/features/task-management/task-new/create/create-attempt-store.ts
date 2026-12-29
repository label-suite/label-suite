/**
 * The create attempt (design D4; ui-design §狀態管理; clarification Q6, Q11,
 * Q14 U3). It lives outside the component tree so a send survives switching
 * tabs: coming back while it is out still shows 「建立中…」. The key is made
 * on the first press and kept for every later press of the same creation
 * until it succeeds or the page is left; a conflict drops it so the next
 * press makes a new one. The expected account is the one signed in when New
 * Task was first opened.
 */
import { useSyncExternalStore } from "react";

import type { ErrorDetail } from "@/api/generated/label-suite.schemas";

import type { DatasetErrorContext } from "../../dataset-classification/dataset-error-text";
import type { ConfigProblem } from "../label-config/validate-task-config";
import { createSliceStore } from "../slice-store";

/** The ways a create attempt can fail on screen (ui-design §資料來源 錯誤對照; #1200 §錯誤碼對到畫面上的字). */
export type CreateTaskErrorKind =
  "permissionDenied" | "conflict" | "configInvalid" | "refused" | "tooLarge" | "failed";

/** What the platform refused, and what was sent, to say it in the page's own words. */
export interface CreateRefusal {
  /** The problems, by position. */
  errors: readonly ErrorDetail[];
  /** What the positions point into. */
  context: DatasetErrorContext;
  /** The dataset's total and the largest sample count, as this page counted them. */
  sampling: { total: number; max: number };
}

/** Where the create attempt is. */
export type CreateAttemptPhase = "idle" | "submitting" | "succeeded";

/** The create attempt's state. */
export interface CreateAttempt {
  /** The `Idempotency-Key` of this creation; null before the first press or after a conflict. */
  key: string | null;
  /** The `X-Expected-Account-Id`; null until New Task is opened signed in. */
  expectedAccountId: string | null;
  /** Idle, sending, or done. */
  phase: CreateAttemptPhase;
  /** While sending: the request has left, and the platform has not refused it for its account. */
  sent: boolean;
  /** The last failure's kind; null after a success or a new press. */
  lastError: CreateTaskErrorKind | null;
  /** For `configInvalid`, the first problem of the whole config; null otherwise. */
  lastProblem: ConfigProblem | null;
  /** For `refused`, what the platform refused; null otherwise. */
  lastRefusal: CreateRefusal | null;
  /** The created task's ID, once it succeeded. */
  createdTaskId: string | null;
}

/** What one send carries in its headers. */
export interface CreateAttemptHeaders {
  /** The `Idempotency-Key`. */
  key: string;
  /** The `X-Expected-Account-Id`; null to leave it out. */
  expectedAccountId: string | null;
}

const INITIAL: CreateAttempt = {
  key: null,
  expectedAccountId: null,
  phase: "idle",
  sent: false,
  lastError: null,
  lastProblem: null,
  lastRefusal: null,
  createdTaskId: null,
};

const store = createSliceStore(INITIAL);

/** The current attempt. */
export const getCreateAttempt = store.get;

/** Subscribes to changes; returns the unsubscribe function. */
export const subscribeCreateAttempt = store.subscribe;

/** The attempt, re-rendering on every change. */
export function useCreateAttempt(): CreateAttempt {
  return useSyncExternalStore(store.subscribe, store.get);
}

/** Records the account New Task was opened with; a later one never replaces it. */
export function rememberExpectedAccount(accountId: string): void {
  store.set((current) =>
    current.expectedAccountId === null ? { ...current, expectedAccountId: accountId } : current,
  );
}

/**
 * A press of 「建立任務」: the key is kept, or made when there is none; the
 * last failure goes away and the attempt is sending.
 */
export function beginCreateAttempt(
  makeKey: () => string = () => crypto.randomUUID(),
): CreateAttemptHeaders {
  const key = store.get().key ?? makeKey();
  store.set((current) => ({
    ...current,
    key,
    phase: "submitting",
    sent: false,
    lastError: null,
    lastProblem: null,
    lastRefusal: null,
  }));
  return { key, expectedAccountId: store.get().expectedAccountId };
}

/**
 * The send failed, or the config failed before sending (`configInvalid`, with
 * its first problem), or the platform refused what was sent (`refused`, with
 * its problems); a conflict drops the key so the next press is a new creation.
 */
export function failCreateAttempt(
  kind: CreateTaskErrorKind,
  problem: ConfigProblem | null = null,
  refusal: CreateRefusal | null = null,
): void {
  store.set((current) => ({
    ...current,
    key: kind === "conflict" ? null : current.key,
    phase: "idle",
    sent: false,
    lastError: kind,
    lastProblem: problem,
    lastRefusal: refusal,
  }));
}

/** Takes the last failure's sentence away, as leaving the guidelines does. */
export function dismissCreateError(): void {
  store.set((current) =>
    current.lastError === null
      ? current
      : { ...current, lastError: null, lastProblem: null, lastRefusal: null },
  );
}

/** The request has left, or, with false, was refused as another account's and so sent nothing. */
export function markCreateSent(sent: boolean): void {
  store.set((current) =>
    current.phase === "submitting" && current.sent !== sent ? { ...current, sent } : current,
  );
}

/**
 * The session the attempt was sent in is over: it is idle again without an
 * outcome. The key and the expected account stay with the content they belong to.
 */
export function releaseCreateAttempt(): void {
  store.set(({ key, expectedAccountId }) => ({ ...INITIAL, key, expectedAccountId }));
}

/** The task was created. */
export function succeedCreateAttempt(taskId: string): void {
  store.set((current) => ({
    ...current,
    phase: "succeeded",
    lastError: null,
    lastProblem: null,
    lastRefusal: null,
    createdTaskId: taskId,
  }));
}

/** Puts a reload's key and expected account back; a reload is always idle. */
export function restoreCreateAttempt(
  saved: Pick<CreateAttempt, "key" | "expectedAccountId">,
): void {
  store.set(() => ({ ...INITIAL, ...saved }));
}

/** Back to the start. */
export const clearCreateAttempt = store.reset;
