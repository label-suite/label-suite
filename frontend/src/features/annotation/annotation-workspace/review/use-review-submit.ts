/**
 * 「送出審核」 (annotation-review-submission ui-design §操作列, §寫入的結果): looks
 * at the whole review before it goes out, sends the snapshot on the screen, and
 * does what its result asks for. A review belongs to its unit, not to the page:
 * he may have gone on to another unit, or to another tab, before the answer
 * comes, and then the result changes its own unit only.
 */
import { useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import type { ReviewSubmissionData } from "@/api/generated/label-suite.schemas";

import type { WorkspaceScope } from "../annotation-workspace-cache";
import type { OutputType } from "../answering/answer-blocks";
import { faultsOf, noticeOfFaults } from "../submission/answer-faults";
import type { AnswerErrorCode } from "../submission/check-sent-answer";
import type { WorkspacePage } from "../submission/use-answer-writes";
import { useLeadTime } from "../submission/use-lead-time";
import type { WorkspaceNotice } from "../workspace-notice";
import { blockOf, reviewOutcome, type ReviewBlock, type ReviewProblem } from "./review-check";
import { showReviewed } from "./review-cache";
import type { DraftOutcomes } from "./review-model";
import type { UnitReading } from "./review-reads";
import { canDecide, sentOutputs, type KeptReview } from "./review-snapshot";
import { sendReview, type ReviewResult } from "./send-review";
import { unitName } from "./unit-name";
import { beginReview, discardReview, endReview, getReview } from "./unsaved-reviews";
import { useReview } from "./use-review";

/** What keeps a review from going out, for who shows where it is. */
export interface BlockedReview extends Pick<ReviewBlock, "reason"> {
  /** The output types that keep it. */
  keys: readonly string[];
}

/** The unit the platform gives next. */
export type NextUnit = NonNullable<ReviewSubmissionData["actionable"]["next"]>;

/** What a result may do with the workspace. */
export interface ReviewPorts extends Pick<DraftOutcomes, "owed" | "denied" | "gone" | "taken"> {
  /**
   * A review of the unit stands: reads what is there now, and never draws what
   * was there before.
   *
   * @param unitId The unit.
   * @param reading The unit as it is now, when that was read already.
   */
  replace: (unitId: string, reading: UnitReading | null) => void;
  /** Goes on to the unit the platform gives next. */
  goOn: (next: NextUnit) => void;
  /** Nothing is left for him to review: goes to the list, which says why. */
  finish: (unitId: string, hasBlocked: boolean) => void;
  /** Reads the frame and the left column again. */
  reread: () => void;
}

/** What {@link useReviewSubmit} needs. */
export interface ReviewSubmitOptions {
  /** The task, the role and the stage. */
  scope: WorkspaceScope;
  /** The key of the unit he is at. */
  key: string;
  /** What is kept is of this opening. */
  isOpen: boolean;
  /** The task's output types with their names in the language of now. */
  outputTypes: readonly OutputType[];
  page: WorkspacePage;
  ports: ReviewPorts;
}

type T = TFunction<"annotationWorkspace">;

/** The one sentence for what keeps the review, with every output type it is about. */
function blockedNotice(
  block: ReviewBlock,
  problems: readonly ReviewProblem[],
  review: KeptReview,
  outputTypes: readonly OutputType[],
  t: T,
): WorkspaceNotice {
  const { reason, places } = block;
  if (reason !== "invalid") {
    const names = places.flatMap((place) => outputTypes[place]?.name ?? []);
    const list = names.join(t("answer.separator"));
    return { variant: "warning", message: t(`review.submit.blocked.${reason}`, { list }) };
  }
  // Only codes of an answer are left: the review's own three were looked for first.
  const errors = problems.map(({ field, code }) => ({ field, code: code as AnswerErrorCode }));
  const words = faultsOf(errors, outputTypes, review.outputs, review.item, t);
  return { variant: "warning", ...noticeOfFaults(errors, words, review.item, t) };
}

/** What is told of a result; null for one the page shows by itself. */
function noticeOf(result: ReviewResult, t: T): WorkspaceNotice | null {
  switch (result.kind) {
    case "stands":
      return { variant: "success", message: t("review.notice.submitted") };
    case "answerChanged":
      return { variant: "error", message: t("review.notice.answerChanged") };
    case "elsewhere":
      return { variant: "warning", message: t("review.notice.elsewhere") };
    case "tooLarge":
      return { variant: "error", message: t("notice.tooLarge") };
    case "unsure":
      return { variant: "error", message: t("notice.unsure"), traceId: result.traceId };
    default:
      return null;
  }
}

/** Where he goes once his review stands: he stays with a unit it settled. */
function followStanding(
  { state, actionable: { next, hasBlocked } }: Extract<ReviewResult, { kind: "stands" }>,
  unitId: string,
  ports: ReviewPorts,
): void {
  if (state === "finalized") ports.replace(unitId, null);
  else if (next === null) ports.finish(unitId, hasBlocked);
  else ports.goOn(next);
}

/** Does what a result asks of the workspace; what is told was told already. */
function follow(result: ReviewResult, of: string, review: KeptReview, ports: ReviewPorts): void {
  switch (result.kind) {
    case "stands":
      followStanding(result, review.unit.unitId, ports);
      return;
    case "elsewhere":
      ports.replace(review.unit.unitId, result.reading);
      return;
    case "taken":
      ports.taken(of);
      return;
    case "gone":
      ports.gone();
      return;
    case "owed":
      ports.owed();
      return;
    case "denied":
      ports.denied();
  }
}

/** The same for a unit he has left: it never takes him away from where he is. */
function followElsewhere(result: ReviewResult, of: string, ports: ReviewPorts): void {
  if (result.kind === "denied") ports.denied();
  else if (result.kind === "taken" || result.kind === "gone") ports.taken(of);
  else if (result.kind === "stands" || result.kind === "elsewhere" || result.kind === "owed")
    ports.reread();
}

/**
 * Sends the review of the unit on the page.
 *
 * @returns Called when 「送出審核」 is pressed; it is given what to do with what
 *   keeps the review from going out.
 */
export function useReviewSubmit(
  options: ReviewSubmitOptions,
): (onBlocked: (blocked: BlockedReview) => void) => void {
  const { scope, key, isOpen } = options;
  const client = useQueryClient();
  const { t } = useTranslation("annotationWorkspace");
  const review = useReview(key);
  useLeadTime(isOpen && review !== null && canDecide(review) ? review.clock : null);

  const latest = useRef({ ...options, t });
  latest.current = { ...options, t };
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  return useCallback(
    (onBlocked) => {
      /** Tells what keeps the review; of a unit he has left, with its name and nothing more. */
      const tellBlocked = (
        problems: readonly ReviewProblem[],
        of: KeptReview,
        isHere: boolean,
      ): boolean => {
        const { outputTypes, page, t: words } = latest.current;
        const block = blockOf(problems);
        if (block === null) return false;
        const notice = blockedNotice(block, problems, of, outputTypes, words);
        page.notify(isHere ? notice : named(notice, of, words));
        const keys = block.places.flatMap((place) => outputTypes[place]?.key ?? []);
        if (isHere) onBlocked({ reason: block.reason, keys });
        return true;
      };
      const drawn = getReview(key);
      if (drawn === null) return;
      const { unit, outputTypes, item } = drawn;
      const outputs = sentOutputs(drawn);
      const { problems } = reviewOutcome(outputs, unit.answer.outputs, outputTypes, item);
      if (tellBlocked(problems, drawn, true)) return;
      const sent = beginReview(key);
      if (sent === null) return;
      void sendReview(client, scope, sent).then((result) => {
        // What stands is not to be changed any more, not even for a moment.
        if (result.kind === "stands" || result.kind === "elsewhere") discardReview(key);
        endReview(key);
        if (result.kind === "stands") {
          const { unitId, branch } = sent.unit;
          const isFirst = branch === "reviewable";
          showReviewed(client, scope, { unitId, state: result.state, isFirst });
        }
        const { page, ports, t: words, scope: now } = latest.current;
        // The page may be gone, or show another task by now.
        const isOfPage =
          mounted.current && now.taskId === scope.taskId && now.runType === scope.runType;
        const isHere = isOfPage && latest.current.key === key;
        if (result.kind === "invalid") {
          tellBlocked(result.problems, sent, isHere);
          return;
        }
        const notice = noticeOf(result, words);
        if (notice !== null) page.notify(isHere ? notice : named(notice, sent, words));
        if (isHere) follow(result, key, sent, ports);
        else if (isOfPage) followElsewhere(result, key, ports);
      });
    },
    [client, scope, key],
  );
}

/** A notice about a unit he has left begins with its name. */
function named(notice: WorkspaceNotice, { title }: KeptReview, t: T): WorkspaceNotice {
  const place = t("review.place", { unit: unitName(title, t) });
  return { ...notice, message: t("review.notice.of", { place, message: notice.message }) };
}
