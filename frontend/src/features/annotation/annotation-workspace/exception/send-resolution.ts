/**
 * Sending one decision on an exception, from the request to what came of it
 * (final-exceptions api-contract §updateExceptionResolution, §錯誤). What is sent
 * is the snapshot on the screen with how often the unit was settled as he read
 * it; what he is told and where he goes is decided by who calls it. Nothing of
 * the answers or the reason is written anywhere else.
 */
import type { QueryClient } from "@tanstack/react-query";

import { isApiError, traceIdOf } from "@/api/api-error";
import { updateExceptionResolution } from "@/api/generated/label-suite";
import type { ExceptionResolutionData } from "@/api/generated/label-suite.schemas";
import type { Misfit } from "@/lib/final-answer";

import { NEVER_GIVEN_UP, guardedRead } from "../../guarded-read";
import { failureOf } from "../../read-failure";
import type { WorkspaceScope } from "../annotation-workspace-cache";
import type { CustomError } from "./custom-check";
import { readException, type ExceptionReading } from "./exception-reads";
import { writtenOf, type KeptException } from "./unsaved-exceptions";

/** What came of sending a decision. */
export type ResolutionResult =
  | ({ kind: "stands" } & ExceptionResolutionData)
  | {
      /**
       * `owed`: he has to annotate the item himself first; `denied`: the platform
       * has closed the project leader's cell; `gone`: the exception is not in the
       * run any more, or the task cannot be seen; `changed`: the item, or for an
       * answer of his own one of its output type, was settled since he read it;
       * `ended`: his session is over, and nothing of him is to be told or shown.
       */
      kind: "owed" | "denied" | "gone" | "changed" | "tooLarge" | "ended";
    }
  | {
      /** What leaves with it, or what he could connect, has changed since he read it. */
      kind: "entitiesChanged";
      /** The exception as it is now. */
      reading: ExceptionReading;
    }
  | {
      /** The side he took does not fit together with what is settled. */
      kind: "misfit";
      code: Misfit["code"];
    }
  | {
      /** The answer he wrote is not one. */
      kind: "invalid";
      errors: readonly CustomError[];
    }
  | {
      /** No answer, or none that says whether it stands. */
      kind: "unsure";
      traceId: string | null;
    };

const REFUSALS: Readonly<Record<string, "owed" | "changed">> = {
  REVIEW_OWN_ITEM_PENDING: "owed",
  EXCEPTION_ALREADY_RESOLVED: "changed",
};

/** Every code of an answer of his own; one this version does not know cannot be put into words. */
const CODES = {
  settings_incomplete: true,
  invalid_shape: true,
  duplicate: true,
  required: true,
  bypass_not_allowed: true,
  bypass_reason_required: true,
  unknown_option: true,
  too_many: true,
  out_of_range: true,
  too_long: true,
  segment_missing: true,
  out_of_text: true,
  text_mismatch: true,
  overlap: true,
  input_missing: true,
  not_markable: true,
  place_required: true,
  not_connectable: true,
} as const satisfies Record<CustomError["code"], true>;
const isKnown = (code: string): code is CustomError["code"] => Object.hasOwn(CODES, code);

/** What the platform finds wrong; it says a place and a word and nothing of the content. */
function invalidOf(errors: readonly { field: string; code: string }[]): ResolutionResult | null {
  const ofAction = errors.find(({ field }) => field === "action")?.code;
  if (ofAction === "overlap" || ofAction === "too_many") return { kind: "misfit", code: ofAction };
  // It was offered when he read it, so an item was left out since.
  if (ofAction === "custom_not_offered") return { kind: "changed" };
  const known = errors.flatMap(({ field, code }) =>
    field.startsWith("customAnswer") && isKnown(code) ? [{ field, code }] : [],
  );
  return known.length === 0 ? null : { kind: "invalid", errors: known };
}

/** What a failed request says. */
function resultOf(error: unknown): ResolutionResult {
  const failure = failureOf(error);
  if (failure === "pending") return { kind: "ended" };
  if (failure === "notFound") return { kind: "gone" };
  if (failure === "denied") return { kind: "denied" };
  const unsure: ResolutionResult = { kind: "unsure", traceId: traceIdOf(error) };
  if (!isApiError(error)) return unsure;
  // The public entry has a limit of its own and answers without the platform's envelope.
  if (error.status === 413) return { kind: "tooLarge" };
  if (error.kind !== "http") return unsure;
  const refusal = REFUSALS[error.code ?? ""];
  if (refusal !== undefined) return { kind: refusal };
  const invalid = error.code === "EXCEPTION_INVALID" ? invalidOf(error.fieldErrors ?? []) : null;
  return invalid ?? unsure;
}

const isCode = (error: unknown, code: string) =>
  isApiError(error) && error.kind === "http" && error.code === code;

/**
 * Sends the decision.
 *
 * When the entities changed, the exception is read again and comes with the
 * result. A conflict is looked into: when the exception can still be settled,
 * the platform only gave way to another write, and the very same is sent once
 * more.
 *
 * @param client The app's query cache.
 * @param scope The task, the role and the stage.
 * @param exception The snapshot as it was when he pressed.
 */
export async function sendResolution(
  client: QueryClient,
  scope: WorkspaceScope,
  exception: KeptException,
): Promise<ResolutionResult> {
  const { content, action, reason, clock } = exception;
  const { exceptionId, resolutionRevision } = content;
  const own = writtenOf(exception)?.answer ?? null;
  const body = {
    ...{ resolutionRevision, reason, ...clock.read() },
    // Nothing is sent without a decision; who calls this has looked.
    action: action ?? "annotator",
    customAnswer: own === null ? null : { value: own.value, bypassed: own.bypassed },
  };
  const send = async (): Promise<ResolutionResult> => {
    const { data } = await guardedRead(client, NEVER_GIVEN_UP, (signal) =>
      updateExceptionResolution(
        scope.taskId,
        "project_leader",
        exceptionId,
        body,
        { runType: scope.runType },
        undefined,
        signal,
      ),
    );
    return { kind: "stands", ...data };
  };
  const readNow = () => readException(client, scope, exceptionId, NEVER_GIVEN_UP);
  const settle = async (error: unknown, isLast: boolean): Promise<ResolutionResult> => {
    if (isCode(error, "EXCEPTION_ENTITIES_CHANGED")) {
      try {
        return { kind: "entitiesChanged", reading: await readNow() };
      } catch (other: unknown) {
        // It was not stored, and what is there now has to be read before he decides again.
        const told = resultOf(other);
        return told.kind === "unsure" ? { kind: "changed" } : told;
      }
    }
    if (!isCode(error, "EXCEPTION_CONFLICT") || isLast) return resultOf(error);
    try {
      await readNow();
    } catch (other: unknown) {
      return resultOf(other);
    }
    try {
      return await send();
    } catch (again: unknown) {
      return settle(again, true);
    }
  };
  try {
    return await send();
  } catch (error: unknown) {
    return settle(error, false);
  }
}
