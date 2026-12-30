/**
 * One write of an answer, from the request to what came of it
 * (annotation-submission design D1; api-contract §錯誤; ui-design §寫入的結果).
 * It settles what is kept of the item and what was read of it; what the
 * annotator is told and where he goes is decided by who calls it.
 */
import type { QueryClient } from "@tanstack/react-query";

import { isApiError, isAuthError, traceIdOf } from "@/api/api-error";
import { updateAnnotationDraft, updateAnnotationSubmission } from "@/api/generated/label-suite";
import { sameValue } from "@/lib/same-value";

import { NEVER_GIVEN_UP, guardedRead } from "../../guarded-read";
import { failureOf } from "../../read-failure";
import {
  itemNow,
  putItem,
  rereadItem,
  showWritten,
  type ItemReading,
  type WorkspaceScope,
} from "../annotation-workspace-cache";
import { readItem } from "../workspace-reads";
import { momentNow, roundOf } from "../workspace-rules";
import type { ReviewLock } from "./answer-lock";
import type { AnswerError, AnswerErrorCode } from "./check-sent-answer";
import type { Carried } from "./round-rules";
import type { StoredOutput, StoredStatus } from "./stored-answer";
import {
  answerRefused,
  answerSaved,
  getAnswer,
  keptAnswer,
  rememberSent,
  type AnswerWrite,
  type SentAnswer,
} from "./unsaved-answers";

/** A refusal that says what is wrong with one word. */
export type WriteRefusal =
  /** Another window saved a newer version. */
  | "conflict"
  /** The item is not his any more, or it was given out anew. */
  | "taken"
  /** The round has ended. */
  | "closed"
  /** A draft of an item that is submitted already. */
  | "alreadySubmitted"
  /** He also reviews or manages the task, so a submitted item stays as it is. */
  | "final"
  | "tooLarge"
  /** The platform has closed the annotator's cell. */
  | "denied";

/** What came of a write. */
export type WriteResult =
  | { kind: "saved" }
  | {
      kind: "submitted";
      /** The next item to go on with; null when all of his are submitted. */
      next: string | null;
    }
  | {
      kind: WriteRefusal;
      /** Nobody knows what became of what he sent before: it had no answer, and its round is over. */
      isUnknown?: boolean;
    }
  /** A review was sent meanwhile, so the submitted answer stays as it is. */
  | { kind: "locked"; lock: ReviewLock }
  | {
      /** The answer does not match the settings or the item; the browser had not seen it. */
      kind: "invalid";
      errors: readonly AnswerError[];
    }
  | {
      /** No answer, or none that says whether it was stored. */
      kind: "unsure";
      traceId: string | null;
    }
  /** His session is over: nothing of him is to be told or shown any more. */
  | { kind: "ended" };

/** What is to be written. */
export interface WriteOrder {
  /** The task, the role and the stage. */
  scope: WorkspaceScope;
  /** The key of what is kept of the item. */
  key: string;
  /** The item as it was read last. */
  reading: ItemReading;
  /** A draft or a submission. */
  action: AnswerWrite;
  /** The whole answer as it was when he pressed. */
  content: readonly StoredOutput[];
  /** What the task's settings hold, as one string. */
  settings: string;
}

const REFUSALS: Readonly<Record<string, WriteRefusal>> = {
  ANNOTATION_VERSION_CONFLICT: "conflict",
  ANNOTATION_ROUND_CLOSED: "closed",
  ANNOTATION_ALREADY_SUBMITTED: "alreadySubmitted",
  ANNOTATION_SUBMISSION_FINAL: "final",
};

const LOCKS: Readonly<Record<string, ReviewLock>> = {
  ANNOTATION_FINALIZED: "finalized",
  ANNOTATION_IN_REVIEW: "in_review",
};

function isTooLarge(error: unknown): boolean {
  return isApiError(error) && error.status === 413;
}

/** What a failed request says. */
export function resultOf(error: unknown): WriteResult {
  const failure = failureOf(error);
  if (failure === "pending") return { kind: "ended" };
  if (failure === "notFound") return { kind: "taken" };
  if (failure === "denied") return { kind: "denied" };
  // The public entry has a limit of its own and answers without the platform's envelope.
  if (isTooLarge(error)) return { kind: "tooLarge" };
  if (isApiError(error) && error.kind === "http") {
    if (error.code === "ANNOTATION_INVALID") {
      const errors = (error.fieldErrors ?? []).map(({ field, code }) => ({
        field,
        code: code as AnswerErrorCode,
      }));
      return { kind: "invalid", errors };
    }
    const lock = LOCKS[error.code ?? ""];
    if (lock !== undefined) return { kind: "locked", lock };
    const refusal = REFUSALS[error.code ?? ""];
    if (refusal !== undefined) return { kind: refusal };
  }
  return { kind: "unsure", traceId: traceIdOf(error) };
}

/** Whether the platform has certainly stored nothing. */
function isRefused(error: unknown): boolean {
  if (isTooLarge(error)) return true;
  if (!isApiError(error) || error.kind !== "http") return false;
  return isAuthError(error) || (error.status !== null && error.status < 500);
}

/** Which round the item in the workspace is of, next to the one of `reading`. */
export function carriedBy(
  client: QueryClient,
  scope: WorkspaceScope,
  { data }: ItemReading,
): Carried {
  const now = itemNow(client, scope, data.datasetItemId);
  if (now?.reading === undefined || now.isReading) return "unknown";
  return roundOf(now.reading.data) === roundOf(data) ? "same" : "other";
}

/** What a reading says of an answer, for the item to be told from one he was given anew. */
function readOf({ data: { answer } }: ItemReading, settings: string) {
  return { status: answer.status, revision: answer.revision, settings };
}

/**
 * Finds out what became of the answer that was sent last and had no result:
 * when it is what is stored now, the next write goes on from there and is not
 * refused for his own.
 *
 * @returns The item as it is now; null when it is of another round, so what he holds is not wanted.
 */
async function lookFirst(client: QueryClient, order: WriteOrder): Promise<ItemReading | null> {
  const { scope, key, reading, settings } = order;
  const now = await readItem(client, scope, reading.data.datasetItemId, NEVER_GIVEN_UP);
  if (roundOf(now.data) !== roundOf(reading.data)) return null;
  if (keptAnswer(key, readOf(now, settings)).kind === "outdated") return null;
  const sent = getAnswer(key)?.sent ?? null;
  if (sent === null) return now;
  const { outputs, revision } = now.data.answer;
  if (outputs !== null && sameValue(outputs, sent.content)) {
    await putItem(client, scope, now, () => {
      answerSaved(key, sent, revision);
    });
  } else {
    // Another one is stored, or none. What he holds stays on the page: the write is judged next.
    answerRefused(key, sent);
  }
  return now;
}

/** Sends the answer and settles what is known of it. */
async function put(
  client: QueryClient,
  order: WriteOrder,
  before: ItemReading,
): Promise<WriteResult> {
  const { scope, key, action, content } = order;
  const sent = rememberSent(key, content);
  const kept = getAnswer(key);
  if (sent === null || kept === null) return { kind: "taken" };
  const { startedAt, leadTimeMs } = kept.clock.read();
  const { datasetItemId } = before.data;
  const body = { revision: kept.revision, startedAt, leadTimeMs, outputs: [...content] };
  const params = { runType: scope.runType };
  const sentAt = momentNow();
  const settle = async (
    status: StoredStatus,
    { revision, savedAt }: { revision: string; savedAt: string },
    meta: ItemReading["meta"],
  ) => {
    // What is kept is of this round alone, whatever the page shows by now.
    answerSaved(key, sent, revision);
    const carried = carriedBy(client, scope, before);
    if (carried === "unknown") await rereadItem(client, scope, datasetItemId);
    if (carried !== "same") return;
    const answer = { ...before.data.answer, status, revision, savedAt, outputs: [...content] };
    const item = { data: { ...before.data, answer }, meta, receivedAt: performance.now() };
    const isFirstSubmission = status === "submitted" && before.data.answer.status !== "submitted";
    await showWritten(client, scope, { item, isFirstSubmission, sentAt });
  };
  try {
    if (action === "draft") {
      const { data, meta } = await guardedRead(client, NEVER_GIVEN_UP, (signal) =>
        updateAnnotationDraft(
          scope.taskId,
          "annotator",
          datasetItemId,
          body,
          params,
          undefined,
          signal,
        ),
      );
      await settle(data.status, data, meta);
      return { kind: "saved" };
    }
    const { data, meta } = await guardedRead(client, NEVER_GIVEN_UP, (signal) =>
      updateAnnotationSubmission(
        scope.taskId,
        "annotator",
        datasetItemId,
        body,
        params,
        undefined,
        signal,
      ),
    );
    await settle(data.status, data, meta);
    return { kind: "submitted", next: data.nextItemId };
  } catch (error: unknown) {
    if (isRefused(error)) answerRefused(key, sent);
    return resultOf(error);
  }
}

/**
 * A refused version may be his own: the write nobody answered can reach the
 * platform after it was looked for. When that one is what is stored now, the
 * write goes on from there.
 */
async function putAfterOwn(
  client: QueryClient,
  order: WriteOrder,
  earlier: SentAnswer,
): Promise<WriteResult> {
  const { scope, key, reading } = order;
  const now = await readItem(client, scope, reading.data.datasetItemId, NEVER_GIVEN_UP);
  const { outputs, revision } = now.data.answer;
  if (outputs === null || !sameValue(outputs, earlier.content)) return { kind: "conflict" };
  const own = rememberSent(key, earlier.content);
  if (own === null) return { kind: "taken" };
  answerSaved(key, own, revision);
  return put(client, order, now);
}

/** Writes the answer; what is kept and what was read of the item is settled when it returns. */
export async function sendAnswer(client: QueryClient, order: WriteOrder): Promise<WriteResult> {
  const earlier = getAnswer(order.key)?.sent ?? null;
  if (earlier === null) return put(client, order, order.reading);
  try {
    const now = await lookFirst(client, order);
    if (now === null) return { kind: "taken", isUnknown: true };
    const result = await put(client, order, now);
    return result.kind === "conflict" ? await putAfterOwn(client, order, earlier) : result;
  } catch (error: unknown) {
    return resultOf(error);
  }
}
