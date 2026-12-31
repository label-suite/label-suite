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

const isSame = (one: ItemRulingRequest, other: ItemRulingRequest | undefined) =>
  one.itemKey === other?.itemKey && one.choice === other.choice && one.reason === other.reason;
/** Whether two rulings say the same; when they were made does not matter. */
export function isSameRuling(
  { items: one }: Pick<ReviewArbitrationRequest, "items">,
  { items: other }: Pick<ReviewArbitrationRequest, "items">,
): boolean {
  return one.length === other.length && one.every((each, index) => isSame(each, other[index]));
}

/** What became of what he sent before: one stands, none does, or it cannot be found out. */
async function earlierOf(
  { send }: Pick<RulingPlatform, "send">,
  unanswered: readonly ReviewArbitrationRequest[],
): Promise<ReviewArbitrationRequest | "none" | "unknown" | "ended"> {
  for (const body of unanswered) {
    try {
      // The unit is ruled on, so this stores nothing: his own is answered as it was, another refused.
      await send(body);
      return body;
    } catch (error: unknown) {
      if (failureOf(error) === "pending") return "ended";
      const isRefused = isApiError(error) && (error.status === 409 || error.status === 404);
      if (!isRefused) return "unknown";
    }
  }
  return "none";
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
async function whatIsGone(platform: RulingPlatform): Promise<RulingResult> {
  try {
    await platform.list();
    return { kind: "noLonger" };
  } catch (error: unknown) {
    return failureOf(error) === "notFound" ? { kind: "lost" } : plainResult(error);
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
    if (code === "ARBITRATION_ALREADY_RULED") {
      const others = unanswered.filter((each) => !isSameRuling(each, body));
      const earlier = await earlierOf(platform, others);
      if (earlier === "ended") return { kind: "ended" };
      return typeof earlier === "string"
        ? { kind: "alreadyRuled" }
        : { kind: "stands", isEarlier: true };
    }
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
      return failure === "notFound" ? whatIsGone(platform) : plainResult(other);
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
  /** What he had sent stands. */
  | { kind: "stands"; ruling: ReviewArbitrationRequest }
  /** It could not be found out: nothing is known, so nothing is told. */
  | { kind: "unknown" };

/** Asks for the very unit: a list that does not have it says nothing yet. */
export async function findUnit(
  platform: Pick<RulingPlatform, "send" | "read">,
  unanswered: readonly ReviewArbitrationRequest[],
): Promise<Whereabouts> {
  try {
    await platform.read();
    return { kind: "his" };
  } catch (error: unknown) {
    if (failureOf(error) !== "notFound") return { kind: "unknown" };
  }
  const earlier = await earlierOf(platform, unanswered);
  if (earlier === "none") return { kind: "noLonger" };
  return typeof earlier === "string" ? { kind: "unknown" } : { kind: "stands", ruling: earlier };
}
