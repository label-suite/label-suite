/**
 * What a publication that did not succeed does to the screen (ui-design
 * §發布被拒絕; api-contract §createTaskPublication 錯誤; spec task-publication
 * 「發布被擋下時說明原因並更新畫面」). Pure. Answers are sorted by status and
 * code; the backend's message is never shown. A `400` is always a refusal: a
 * code this version does not know is skipped, never read as "no result".
 * Numbers come from the overview read again after the refusal.
 */
import { classifyRejection, isAccessLoss, isApiError, traceIdOf } from "@/api/api-error";
import type {
  ErrorDetail,
  TaskOverviewData,
  TaskPublicationOptionData,
  TaskRevisionNotes,
} from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";

import type { Translate } from "./condition-rows";
import { annotatorGap, poolGap, publicationOption, reviewerGap } from "./next-step-conditions";
import { isAtRound, type OverviewText, type SeenRound } from "./overview-model";
import { latestRound } from "./sample-pool";

/** One of the three revision note fields. */
export type NoteField = keyof TaskRevisionNotes;

/** What is wrong with a revision note field. */
export type NoteProblem = "required" | "tooLong" | "invalidCharacters";

/** One revision note field's error. */
export interface NoteError {
  /** The field. */
  field: NoteField;
  /** What is wrong with it. */
  problem: NoteProblem;
}

/** The condition codes a `400` can name (api-contract §錯誤). */
const CONDITION_CODES = [
  "annotators_short",
  "reviewers_short",
  "non_arbiter_reviewers_short",
  "official_pool_short",
  "dataset_missing",
  "dataset_not_ready",
  "iaa_not_computed",
] as const;

/** A condition that did not hold when the publication was refused. */
export type ConditionCode = (typeof CONDITION_CODES)[number];

/** How a publication failed. */
export type PublicationFailure =
  /** Refused for its notes or its conditions; both empty when no code was known. */
  | { kind: "refused"; notes: NoteError[]; conditions: ConditionCode[] }
  /** The task moved on, or the key was used with other content. */
  | { kind: "changed" }
  /** The caller can no longer publish here, or no longer see the task. */
  | { kind: "accessLoss" }
  /** Nobody knows whether it was published; sending the same again is safe. */
  | { kind: "unknown"; traceId: string | null };

const NOTE_FIELDS: ReadonlyMap<string, NoteField> = new Map([
  ["revisionNotes.priorRoundFindings", "priorRoundFindings"],
  ["revisionNotes.guidelineChangeSummary", "guidelineChangeSummary"],
  ["revisionNotes.noChangeReason", "noChangeReason"],
]);

const NOTE_PROBLEMS: ReadonlyMap<string, NoteProblem> = new Map([
  ["note_required", "required"],
  ["too_long", "tooLong"],
  ["invalid_characters", "invalidCharacters"],
]);

function refusedBy(errors: readonly ErrorDetail[]): PublicationFailure {
  const notes = errors.flatMap((item): NoteError[] => {
    const field = NOTE_FIELDS.get(item.field);
    const problem = NOTE_PROBLEMS.get(item.code);
    return field === undefined || problem === undefined ? [] : [{ field, problem }];
  });
  const conditions = CONDITION_CODES.filter((code) => errors.some((item) => item.code === code));
  return { kind: "refused", notes, conditions };
}

/** Sorts a failed publication. */
export function classifyPublicationError(error: unknown): PublicationFailure {
  if (isAccessLoss(error) || classifyRejection(error) === "notFound") return { kind: "accessLoss" };
  if (isApiError(error) && error.kind === "http") {
    if (error.status === 400) return refusedBy(error.fieldErrors ?? []);
    if (error.status === 409) return { kind: "changed" };
  }
  return { kind: "unknown", traceId: traceIdOf(error) };
}

/** Why the latest round's IAA stops the publication, or null once it is computed. */
function iaaGap(overview: TaskOverviewData): OverviewText | null {
  const status = latestRound(overview)?.iaaStatus;
  if (status === "pending") return { key: "overview.conditions.gaps.iaaPending" };
  if (status === "failed") return { key: "overview.conditions.gaps.iaaFailed" };
  return null;
}

/**
 * The refused conditions that still do not hold, worded in their order: the
 * pool, the IAA, then the people in one sentence.
 */
function reasonsOf(
  codes: readonly ConditionCode[],
  option: TaskPublicationOptionData,
  overview: TaskOverviewData,
  t: Translate,
): string[] {
  const has = (...any: ConditionCode[]) => any.some((code) => codes.includes(code));
  const words = (text: OverviewText | null) =>
    text === null ? [] : [t(text.key, { ...text.values })];

  const pool = has("official_pool_short", "dataset_missing", "dataset_not_ready")
    ? words(poolGap(option, overview.status === "draft"))
    : [];
  const iaa = has("iaa_not_computed") ? words(iaaGap(overview)) : [];
  const people = [
    ...(has("annotators_short") ? words(annotatorGap(option)) : []),
    ...(has("reviewers_short", "non_arbiter_reviewers_short") ? words(reviewerGap(option)) : []),
  ];
  if (people.length === 0) return [...pool, ...iaa];
  const gaps = people.join(t("overview.publish.memberGapJoiner"));
  return [...pool, ...iaa, t("overview.publish.membersShort", { gaps })];
}

/** Joins the reasons; the joiner takes the place of a full stop before it. */
function joined(reasons: readonly string[], t: Translate): string {
  return reasons
    .map((reason, index) => (index === reasons.length - 1 ? reason : reason.replace(/[。.]$/, "")))
    .join(t("overview.publish.reasonJoiner"));
}

/**
 * The notice when the task could not be read again after a refusal: nothing
 * was published, and nothing on screen is up to date, so neither numbers nor
 * an update are claimed. The overview shows its load error with Retry.
 */
function unreadNotice(
  failure: Extract<PublicationFailure, { kind: "refused" | "changed" }>,
  t: Translate,
): ToastNotice {
  const atFields = failure.kind === "refused" && failure.notes.length > 0;
  return {
    variant: "error",
    message: atFields ? t("tabError.title") : t("overview.publish.notPublished"),
    description: atFields ? t("tabError.description") : t("tabError.title"),
    placement: "bottom-end",
  };
}

/**
 * The notice a failed publication raises, or null when the fields or the
 * page say it instead.
 *
 * @param kind What was being published.
 * @param overview The overview read again after the failure; null when that read failed.
 */
export function publicationNotice(
  failure: PublicationFailure,
  kind: TaskPublicationOptionData["kind"],
  overview: TaskOverviewData | null,
  t: Translate,
): ToastNotice | null {
  const placement = "bottom-end";
  if (failure.kind === "accessLoss") return null;
  if (failure.kind === "unknown") {
    const { traceId } = failure;
    return {
      variant: "error",
      message: t("overview.publish.noResult"),
      ...(traceId === null ? {} : { traceId }),
      placement,
    };
  }
  if (overview === null) return unreadNotice(failure, t);
  if (failure.kind === "refused") {
    const option = publicationOption(overview, kind);
    const reasons = option === null ? [] : reasonsOf(failure.conditions, option, overview, t);
    if (reasons.length > 0) return { variant: "error", message: joined(reasons, t), placement };
    if (failure.notes.length > 0) return null;
  }
  return { variant: "warning", message: t("overview.publish.changed"), placement };
}

/**
 * The line under a revision note field.
 *
 * @param length How many characters (code points) the field holds.
 */
export function noteErrorText(error: NoteError, length: number, t: Translate): string {
  if (error.problem === "required") return t(`overview.publish.noteErrors.${error.field}`);
  // Both languages separate the thousands the same way (ui-design §文案 N5).
  const count = new Intl.NumberFormat("en").format(length);
  return t(`overview.publish.noteErrors.${error.problem}`, { count });
}

/**
 * Whether the revision notes stay open, with their text, after a failure:
 * yes, unless access is gone or the task is known to have moved on from the
 * round they are for.
 *
 * @param seen The cycle and the latest round the publication was sent with.
 * @param overview The overview read again after the failure; null when that read failed.
 */
export function keepsRevisionNotes(
  failure: PublicationFailure,
  seen: SeenRound,
  overview: TaskOverviewData | null,
): boolean {
  if (failure.kind === "accessLoss") return false;
  if (failure.kind !== "changed" || overview === null) return true;
  return overview.status === "waiting_iaa_confirmation" && isAtRound(overview, seen);
}
