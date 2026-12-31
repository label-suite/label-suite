/**
 * Sending one ruling of a project leader, and finding out what became of a unit
 * that is not there any more (leader-rulings api-contract §updateLeaderRuling,
 * §錯誤). It talks to the platform through three calls, so every order of the
 * answers can be tried. Nothing of the answers, the keys or the reasons is
 * written anywhere else.
 */
import { isApiError, traceIdOf } from "@/api/api-error";
import type {
  ItemRulingRequest,
  ReviewArbitrationRequest,
} from "@/api/generated/label-suite.schemas";

import type { RulingProblem } from "../annotation-workspace/review/arbitration/disputes";
import { namedProblems } from "../annotation-workspace/review/arbitration/send-arbitration";
import { OWN_ITEM_PENDING } from "../annotation-workspace/review/review-screen";
import { failureOf } from "../read-failure";

/** What is asked of the platform about one unit. */
export interface RulingPlatform {
  /** Sends a ruling. The very same one of the same person is answered as the first time. */
  send: (body: ReviewArbitrationRequest) => Promise<unknown>;
  /** Reads the unit, as far as its review; it is not found once it is not his to rule on. */
  read: () => Promise<{ revision: string | null }>;
  /** Reads the list; it is not found once the task, the role or the stage is gone. */
  list: () => Promise<unknown>;
}

/** What came of sending a ruling. */
export type RulingResult =
  | {
      kind: "stands";
      /** What stands is what he had sent before and not what he chose since: that is not stored. */
      isEarlier: boolean;
    }
  /** An arbiter can rule on it now. */
  | { kind: "notOpen" }
  | { kind: "alreadyRuled" }
  | {
      kind: "reviewChanged";
      /** It is still his to rule on; else the change has settled it. */
      isHis: boolean;
    }
  /** It is not his any more, and nobody says why. */
  | { kind: "noLonger" }
  /**
   * The same, and whether what he had sent before stands cannot be found out:
   * asking could store it, and it is not what he chose last.
   */
  | { kind: "notKnown"; isEarlier: boolean }
  /**
   * Somebody has ruled on it, and whether that was he could not be asked: he keeps
   * everything, and it is asked again.
   */
  | { kind: "unchecked"; traceId: string | null }
  /** He has to annotate the item himself first. */
  | { kind: "owed" }
  | { kind: "invalid"; problems: readonly RulingProblem[] }
  | { kind: "tooLarge" }
  /** No answer, or none that says whether it stands. */
  | { kind: "unsure"; traceId: string | null }
  /** The task or the role is gone: the page finds out. */
  | { kind: "lost" }
  /** His session is over: nothing of him is to be told or shown any more. */
  | { kind: "ended" };

const REFUSALS: Readonly<Record<string, RulingResult>> = {
  LEADER_RULING_NOT_OPEN: { kind: "notOpen" },
  [OWN_ITEM_PENDING]: { kind: "owed" },
};

const codeOf = (error: unknown): string | null =>
  isApiError(error) && error.kind === "http" ? (error.code ?? null) : null;

/** The unit is ruled on, which never changes any more. */
const ALREADY_RULED = "ARBITRATION_ALREADY_RULED";

const isSame = (one: ItemRulingRequest, other: ItemRulingRequest | undefined) =>
  one.itemKey === other?.itemKey && one.choice === other.choice && one.reason === other.reason;
/** Whether two rulings say the same; when they were made does not matter. */
export function isSameRuling(
  { items: one }: Pick<ReviewArbitrationRequest, "items">,
  { items: other }: Pick<ReviewArbitrationRequest, "items">,
): boolean {
  return one.length === other.length && one.every((each, index) => isSame(each, other[index]));
}

/** What became of what he had sent before a unit was ruled on. */
type Earlier =
  | { kind: "stands"; ruling: ReviewArbitrationRequest }
  /** None of it: somebody else has ruled. */
  | { kind: "none" }
  /** The platform does not have the unit any more. */
  | { kind: "gone" }
  | { kind: "unknown"; traceId: string | null }
  | { kind: "ended" };

/**
 * Asks whether one of the rulings he sent stands, by sending it again. That may
 * only be done once the platform has said that the unit is ruled on: a unit is
 * ruled on once and for good, so nothing can be stored by it. His own ruling is
 * answered as the first time, and any other is refused.
 */
async function earlierOf(
  { send }: Pick<RulingPlatform, "send">,
  unanswered: readonly ReviewArbitrationRequest[],
): Promise<Earlier> {
  for (const ruling of unanswered) {
    try {
      await send(ruling);
      return { kind: "stands", ruling };
    } catch (error: unknown) {
      const failure = failureOf(error);
      if (failure === "pending") return { kind: "ended" };
      if (failure === "notFound") return { kind: "gone" };
      if (codeOf(error) !== ALREADY_RULED) return { kind: "unknown", traceId: traceIdOf(error) };
    }
  }
  return { kind: "none" };
}

/** What a failed request says that nothing has to be asked about. */
function plainResult(error: unknown): RulingResult {
  const failure = failureOf(error);
  if (failure === "pending") return { kind: "ended" };
  if (failure === "denied") return { kind: "lost" };
  const unsure: RulingResult = { kind: "unsure", traceId: traceIdOf(error) };
  if (!isApiError(error)) return unsure;
  // The public entry has a limit of its own and answers without the platform's envelope.
  if (error.status === 413) return { kind: "tooLarge" };
  const code = codeOf(error);
  const refusal = REFUSALS[code ?? ""];
  if (refusal !== undefined) return refusal;
  const problems = code === "ARBITRATION_INVALID" ? namedProblems(error.fieldErrors ?? []) : [];
  // Refused for something this version cannot name, it is like any other failure.
  return problems.length > 0 ? { kind: "invalid", problems } : unsure;
}

/** The unit is not found: is it the unit, or everything? */
async function whatIsGone(
  platform: RulingPlatform,
  body: ReviewArbitrationRequest,
  unanswered: readonly ReviewArbitrationRequest[],
): Promise<RulingResult> {
  try {
    await platform.list();
  } catch (error: unknown) {
    return failureOf(error) === "notFound" ? { kind: "lost" } : plainResult(error);
  }
  if (unanswered.length === 0) return { kind: "noLonger" };
  return { kind: "notKnown", isEarlier: !unanswered.some((each) => isSameRuling(each, body)) };
}

/** The unit is ruled on, and not with this ruling: is it with one he had sent before? */
async function whoRuled(
  platform: RulingPlatform,
  body: ReviewArbitrationRequest,
  unanswered: readonly ReviewArbitrationRequest[],
): Promise<RulingResult> {
  const others = unanswered.filter((each) => !isSameRuling(each, body));
  const earlier = await earlierOf(platform, others);
  switch (earlier.kind) {
    case "stands":
      return { kind: "stands", isEarlier: true };
    case "none":
      return { kind: "alreadyRuled" };
    case "gone":
      return { kind: "notKnown", isEarlier: true };
    case "unknown":
      return { kind: "unchecked", traceId: earlier.traceId };
    case "ended":
      return { kind: "ended" };
  }
}

/**
 * Sends the ruling.
 *
 * What the platform refuses it for is looked into where that says more: whether
 * the unit is still his after the review was changed, whether a conflict was only
 * another write that came first, and whether it was he who had ruled on the unit,
 * with a ruling whose answer was lost.
 *
 * @param platform The platform, for this unit.
 * @param body What he chose, with the review he chose it from.
 * @param unanswered What was sent before and never got an answer.
 */
export async function sendLeaderRuling(
  platform: RulingPlatform,
  body: ReviewArbitrationRequest,
  unanswered: readonly ReviewArbitrationRequest[] = [],
): Promise<RulingResult> {
  const settle = async (error: unknown, isLast: boolean): Promise<RulingResult> => {
    const code = codeOf(error);
    if (code === ALREADY_RULED) return whoRuled(platform, body, unanswered);
    const isConflict = code === "ARBITRATION_CONFLICT" && !isLast;
    const isGone = failureOf(error) === "notFound";
    if (code !== "ARBITRATION_REVIEW_CHANGED" && !isConflict && !isGone) return plainResult(error);
    try {
      const { revision } = await platform.read();
      if (!isConflict && !isGone) return { kind: "reviewChanged", isHis: true };
      if (revision !== body.reviewRevision) return { kind: "reviewChanged", isHis: true };
    } catch (other: unknown) {
      const failure = failureOf(other);
      if (failure === "pending") return { kind: "ended" };
      if (code === "ARBITRATION_REVIEW_CHANGED")
        return { kind: "reviewChanged", isHis: failure !== "notFound" };
      return failure === "notFound" ? whatIsGone(platform, body, unanswered) : plainResult(other);
    }
    // It is as he read it: the platform only gave way to something else.
    return again();
  };
  const again = async (): Promise<RulingResult> => {
    try {
      await platform.send(body);
      return { kind: "stands", isEarlier: false };
    } catch (error: unknown) {
      return failureOf(error) === "notFound" ? plainResult(error) : settle(error, true);
    }
  };
  try {
    await platform.send(body);
    return { kind: "stands", isEarlier: false };
  } catch (error: unknown) {
    return settle(error, false);
  }
}

/** What became of a unit that is not in the list any more. */
export type Whereabouts =
  /** It is still his; it was only on another page. */
  | { kind: "his" }
  | { kind: "noLonger" }
  /** One of the rulings he sent stands. */
  | { kind: "stands"; ruling: ReviewArbitrationRequest }
  /** It is not his any more, and whether what he had sent stands cannot be found out. */
  | { kind: "notKnown" }
  /** It could not be asked: nothing is known, so nothing is told, and it is asked again. */
  | { kind: "unknown" };

/** What he has of a unit that is not in the list, for finding out about it. */
export interface Sent {
  unanswered: readonly ReviewArbitrationRequest[];
  /** The platform has said that somebody ruled on the unit. */
  isRuled: boolean;
  /**
   * What he chose is what he confirmed last, so it may be confirmed for him once
   * more; it is asked for only when the unit is known to be gone, and nothing of
   * the unit can be changed until it is answered. Null when he chose something else.
   */
  confirmAgain: () => ReviewArbitrationRequest | null;
}

/** Asks for the very unit: a list that does not have it says nothing yet. */
export async function findUnit(platform: RulingPlatform, sent: Sent): Promise<Whereabouts> {
  const { unanswered, isRuled, confirmAgain } = sent;
  if (isRuled) return whereEarlier(await earlierOf(platform, unanswered));
  try {
    await platform.read();
    return { kind: "his" };
  } catch (error: unknown) {
    if (failureOf(error) !== "notFound") return { kind: "unknown" };
  }
  if (unanswered.length === 0) return { kind: "noLonger" };
  const ruling = confirmAgain();
  if (ruling === null) return { kind: "notKnown" };
  try {
    await platform.send(ruling);
    return { kind: "stands", ruling };
  } catch (error: unknown) {
    if (codeOf(error) === ALREADY_RULED)
      return whereEarlier(
        await earlierOf(
          platform,
          unanswered.filter((each) => each !== ruling),
        ),
      );
    if (failureOf(error) === "notFound") return { kind: "notKnown" };
    // Refused for anything else, the unit is open, so none of what he sent stands.
    const isRefused = NOT_RULED.includes(codeOf(error) ?? "");
    return { kind: isRefused ? "noLonger" : "unknown" };
  }
}

/** The refusals the platform gives only of a unit nobody has ruled on. */
const NOT_RULED = ["LEADER_RULING_NOT_OPEN", "ARBITRATION_REVIEW_CHANGED"];

/** The same of a unit that is ruled on. */
function whereEarlier(earlier: Earlier): Whereabouts {
  if (earlier.kind === "stands") return earlier;
  if (earlier.kind === "none") return { kind: "noLonger" };
  return { kind: earlier.kind === "gone" ? "notKnown" : "unknown" };
}
