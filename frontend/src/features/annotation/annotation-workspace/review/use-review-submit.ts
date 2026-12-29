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

import type { WorkspaceScope } from "../annotation-workspace-cache";
import type { OutputType } from "../answering/answer-blocks";
import { faultsOf, noticeOfFaults } from "../submission/answer-faults";
import type { AnswerErrorCode } from "../submission/check-sent-answer";
import type { WorkspacePage } from "../submission/use-answer-writes";
import { useLeadTime } from "../submission/use-lead-time";
import type { WorkspaceNotice } from "../workspace-notice";
import { blockOf, reviewOutcome, type ReviewBlock, type ReviewProblem } from "./review-check";
import type { DraftOutcomes } from "./review-model";
import type { UnitReading } from "./review-reads";
import type { KeptReview } from "./review-snapshot";
import { sendReview, sentOutputs, type ReviewResult } from "./send-review";
import { unitName } from "./unit-name";
import { beginReview, discardReview, endReview, getReview } from "./unsaved-reviews";
import { useReview } from "./use-review";

/** What keeps a review from going out, for who shows where it is. */
export interface BlockedReview extends Pick<ReviewBlock, "reason"> {
  /** The output types that keep it. */
  keys: readonly string[];
}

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

/** Does what a result asks of the workspace; what is told was told already. */
function follow(result: ReviewResult, of: string, review: KeptReview, ports: ReviewPorts): void {
  switch (result.kind) {
    case "stands":
      ports.replace(review.unit.unitId, null);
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
  useLeadTime(isOpen && review?.unit.branch === "reviewable" ? review.clock : null);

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
      const tellBlocked = (problems: readonly ReviewProblem[], of: KeptReview): boolean => {
        const { outputTypes, page, t: words } = latest.current;
        const block = blockOf(problems);
        if (block === null) return false;
        page.notify(blockedNotice(block, problems, of, outputTypes, words));
        const keys = block.places.flatMap((place) => outputTypes[place]?.key ?? []);
        onBlocked({ reason: block.reason, keys });
        return true;
      };
      const now = getReview(key);
      if (now === null) return;
      const { unit, outputTypes, item } = now;
      const { problems } = reviewOutcome(sentOutputs(now), unit.answer.outputs, outputTypes, item);
      if (tellBlocked(problems, now)) return;
      const sent = beginReview(key);
      if (sent === null) return;
      void sendReview(client, scope, sent).then((result) => {
        // What stands is not to be changed any more, not even for a moment.
        if (result.kind === "stands" || result.kind === "elsewhere") discardReview(key);
        endReview(key);
        const { page, ports, t: words } = latest.current;
        const isHere = mounted.current && latest.current.key === key;
        if (result.kind === "invalid" && isHere) {
          tellBlocked(result.problems, sent);
          return;
        }
        const notice = noticeOf(result, words);
        if (notice !== null) page.notify(isHere ? notice : named(notice, sent, words));
        if (mounted.current) follow(result, key, sent, ports);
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
