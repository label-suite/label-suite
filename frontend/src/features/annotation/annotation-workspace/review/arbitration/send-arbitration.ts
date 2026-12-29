/**
 * Sending one ruling, from the request to what came of it
 * (annotation-arbitration api-contract §updateReviewArbitration, §錯誤). What is
 * sent is the snapshot on the screen, with the mark of the review he saw; what
 * he is told and where he goes is decided by who calls it. Nothing of the
 * answers, the keys or the reasons is written anywhere else.
 */
import type { QueryClient } from "@tanstack/react-query";

import { isApiError, traceIdOf } from "@/api/api-error";
import { updateReviewArbitration } from "@/api/generated/label-suite";
import type { ReviewSubmissionData } from "@/api/generated/label-suite.schemas";

import { NEVER_GIVEN_UP, guardedRead } from "../../../guarded-read";
import { failureOf } from "../../../read-failure";
import type { WorkspaceScope } from "../../annotation-workspace-cache";
import { readUnit, type UnitReading } from "../review-reads";
import { OWN_ITEM_PENDING } from "../review-screen";
import type { KeptReview } from "../review-snapshot";
import { rulingOf } from "./unsaved-rulings";

/** A refusal that says what is wrong with one word. */
type ArbitrationRefusal =
  /** He has to annotate the item himself first. */
  | "owed"
  /** The platform has closed the reviewer's cell. */
  | "denied"
  /** The unit is not in the run any more, or the task cannot be seen. */
  | "gone"
  /** It is not his to rule on now. */
  | "taken"
  | "tooLarge";

/** One item that keeps the ruling. */
export interface RulingProblem {
  /** Which item, from 0. */
  item: number;
  code: "ruling_required" | "overlap" | "too_many";
}

/** What came of sending a ruling. */
export type ArbitrationResult =
  | ({ kind: "stands" } & ReviewSubmissionData)
  | { kind: ArbitrationRefusal }
  | {
      /** Something is not chosen, or does not fit together. */
      kind: "invalid";
      problems: readonly RulingProblem[];
    }
  | {
      /** Somebody has ruled on the unit already. */
      kind: "alreadyRuled";
      /** The unit as it is now; null when it could not be read. */
      reading: UnitReading | null;
    }
  | {
      /** The reviewer has changed his review since it was read. */
      kind: "reviewChanged";
      /** The unit as it is now, once that change took it out of the dispute; null while it is in it. */
      reading: UnitReading | null;
    }
  | {
      /** No answer, or none that says whether it stands. */
      kind: "unsure";
      traceId: string | null;
    }
  /** His session is over: nothing of him is to be told or shown any more. */
  | { kind: "ended" };

const REFUSALS: Readonly<Record<string, ArbitrationRefusal>> = {
  [OWN_ITEM_PENDING]: "owed",
  ARBITRATION_NOT_ALLOWED: "taken",
};

const CODES: readonly RulingProblem["code"][] = ["ruling_required", "overlap", "too_many"];

/** The items the platform names; it says a number and a word and nothing of the content. */
function problemsOf(errors: readonly { field: string; code: string }[]): RulingProblem[] {
  return errors.flatMap(({ field, code }) => {
    const item = Number(/^items\.(\d+)/.exec(field)?.[1] ?? Number.NaN);
    const known = CODES.find((each) => each === code);
    return Number.isNaN(item) || known === undefined ? [] : [{ item, code: known }];
  });
}

/** What a failed request says. */
function resultOf(error: unknown): ArbitrationResult {
  const failure = failureOf(error);
  if (failure === "pending") return { kind: "ended" };
  if (failure === "notFound") return { kind: "gone" };
  if (failure === "denied") return { kind: "denied" };
  const unsure: ArbitrationResult = { kind: "unsure", traceId: traceIdOf(error) };
  if (!isApiError(error)) return unsure;
  // The public entry has a limit of its own and answers without the platform's envelope.
  if (error.status === 413) return { kind: "tooLarge" };
  if (error.kind !== "http") return unsure;
  const refusal = REFUSALS[error.code ?? ""];
  if (refusal !== undefined) return { kind: refusal };
  const problems = error.code === "ARBITRATION_INVALID" ? problemsOf(error.fieldErrors ?? []) : [];
  // Refused for something this version cannot name, it is like any other failure.
  return problems.length > 0 ? { kind: "invalid", problems } : unsure;
}

const codeOf = (error: unknown): string | null =>
  isApiError(error) && error.kind === "http" ? (error.code ?? null) : null;

/** What the unit is by now, when the platform did not say it itself. */
function changedInto(reading: UnitReading): ArbitrationResult {
  const { branch, route, ruling } = reading.unit;
  if (branch === "arbitration") return { kind: "reviewChanged", reading: null };
  // Settled without a ruling, it is the reviewer who approved everything.
  if (ruling !== null || route === "arbitration" || route === "exception")
    return { kind: "alreadyRuled", reading };
  return branch === "finalized" ? { kind: "reviewChanged", reading } : { kind: "taken" };
}

/**
 * Sends the ruling.
 *
 * That somebody was first, or that the review was changed, is said by the
 * platform, and the unit is read again to show what stands. A conflict is looked
 * into: when the unit is as he read it, the platform only gave way to another
 * write, and the very same is sent once more.
 *
 * @param client The app's query cache.
 * @param scope The task, the role and the stage.
 * @param review The snapshot as it was when he pressed.
 */
export async function sendArbitration(
  client: QueryClient,
  scope: WorkspaceScope,
  review: KeptReview,
): Promise<ArbitrationResult> {
  const { unitId, reviewRevision, arbitration } = review.unit;
  const body = {
    reviewRevision: reviewRevision ?? "",
    ...review.clock.read(),
    items: (arbitration?.items ?? []).map(({ outputType, itemKey }, index) => ({
      ...{ outputType, itemKey },
      ...rulingOf(review.rulings, index),
    })),
  };
  const send = async (): Promise<ArbitrationResult> => {
    const { data } = await guardedRead(client, NEVER_GIVEN_UP, (signal) =>
      updateReviewArbitration(
        scope.taskId,
        "reviewer",
        unitId,
        body,
        { runType: scope.runType },
        undefined,
        signal,
      ),
    );
    return { kind: "stands", ...data };
  };
  const readNow = () => readUnit(client, scope, unitId, NEVER_GIVEN_UP);
  /** What the refusal says stays true also when the unit cannot be read. */
  const withReading = async (
    kind: "alreadyRuled" | "reviewChanged",
  ): Promise<ArbitrationResult> => {
    try {
      const reading = await readNow();
      const isStill = kind === "reviewChanged" && reading.unit.branch === "arbitration";
      return { kind, reading: isStill ? null : reading };
    } catch (error: unknown) {
      const told = resultOf(error);
      return told.kind === "unsure" ? { kind, reading: null } : told;
    }
  };
  /** A failure of the request, `retry` once when it is a conflict that may be nothing. */
  const settle = async (error: unknown, isLast: boolean): Promise<ArbitrationResult> => {
    const code = codeOf(error);
    if (code === "ARBITRATION_ALREADY_RULED") return withReading("alreadyRuled");
    if (code === "ARBITRATION_REVIEW_CHANGED") return withReading("reviewChanged");
    if (code !== "ARBITRATION_CONFLICT" || isLast) return resultOf(error);
    try {
      const reading = await readNow();
      const { branch, reviewRevision: now } = reading.unit;
      if (branch !== "arbitration" || now !== reviewRevision) return changedInto(reading);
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
