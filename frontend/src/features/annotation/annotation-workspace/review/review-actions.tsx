import type { Ref } from "react";
import { useTranslation } from "react-i18next";

import type { AnnotationRunType } from "@/lib/annotation-address";

import { ActionRow } from "../submission/action-row";
import { consequenceOf } from "./review-check";
import { canDecide, type KeptReview } from "./review-snapshot";
import { useIsSending, useReview } from "./use-review";

/** Props of {@link ReviewActions}. */
export interface ReviewActionsProps {
  /** The key of the unit on the page. */
  reviewKey: string;
  /** The stage: only an official run leaves a final answer. */
  runType: AnnotationRunType;
  /** 「送出審核」 was pressed. */
  onSubmit: () => void;
  /** 「送出審核」, for the keys that press it. */
  submitRef?: Ref<HTMLButtonElement>;
}

/** What sending the review now would do (spec 04-02 §送出前的後果提示). */
function useConsequence(review: KeptReview | null, runType: AnnotationRunType): string {
  const { t } = useTranslation("annotationWorkspace");
  if (review === null) return "";
  const keys = review.outputTypes.map(({ key }) => key);
  const next = consequenceOf(review.decisions, review.edited, keys);
  return next === "finalized" && runType === "dry_run"
    ? t("review.submit.finalizedDryRun")
    : t(`review.submit.${next}`);
}

/**
 * The row at the bottom of the middle column (annotation-review-submission
 * ui-design §操作列): 「送出審核」 with what it would do beside it, and above them
 * that the last decision was not saved. The button is never off for what is
 * still to be done: a press tells which output types keep it. A unit that can
 * only be read has no row.
 */
export function ReviewActions(props: ReviewActionsProps) {
  const { reviewKey: key, runType, onSubmit, submitRef } = props;
  const { t } = useTranslation("annotationWorkspace");
  const review = useReview(key);
  const consequence = useConsequence(review, runType);
  const isSending = useIsSending(key);
  if (review === null || !canDecide(review)) return null;
  const { trouble } = review;
  const note =
    trouble === null
      ? null
      : t(trouble === "newer" ? "review.notice.newer" : "review.notice.notSaved");
  return (
    <ActionRow
      // Another unit has a line of its own; only one that changes while it is there is read out.
      key={key}
      state={null}
      writing={isSending ? "submission" : null}
      note={note}
      consequence={consequence}
      submit={{ words: t("review.submit.button"), testId: "ws-review-submit-btn" }}
      onPress={onSubmit}
      region={t("review.submit.region")}
      buttons={{ submit: submitRef }}
    />
  );
}
