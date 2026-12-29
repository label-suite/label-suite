/**
 * The open unit as the page draws it, and the ways to change it. What is kept
 * is outside the page (`unsaved-reviews.ts`), so nothing is lost with it.
 */
import { useCallback, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import {
  useItemAnswer,
  type ItemAnswer,
  type OutputAnswer,
  type UpdateAnswer,
} from "../answering/use-item-answer";
import type { NotifyWorkspace } from "../workspace-notice";
import type { KeptReview } from "./review-snapshot";
import {
  changeCorrection,
  getReview,
  isSendingReview,
  subscribeUnsavedReviews,
} from "./unsaved-reviews";

/** What is kept of a unit; null while nothing is. */
export function useReview(key: string): KeptReview | null {
  return useSyncExternalStore(subscribeUnsavedReviews, () => getReview(key));
}

/** Whether the review of a unit is on its way. */
export function useIsSending(key: string): boolean {
  return useSyncExternalStore(subscribeUnsavedReviews, () => isSendingReview(key));
}

const NOTHING: readonly OutputAnswer[] = [];

/**
 * The correction and the ways to change it. When a change takes a decision
 * back, he is told, for the decision may be out of sight; the focus stays.
 *
 * @param key The unit.
 * @param review What is kept of it.
 * @param notify Shows a notice.
 */
export function useCorrection(
  key: string,
  review: KeptReview | null,
  notify: NotifyWorkspace,
): ItemAnswer {
  const { t } = useTranslation("annotationWorkspace");
  const update = useCallback<UpdateAnswer>(
    (change) => {
      const reset = changeCorrection(key, change);
      if (reset.length > 0) notify({ variant: "warning", message: t("review.notice.reset") });
    },
    [key, notify, t],
  );
  return useItemAnswer(review?.outputs ?? NOTHING, update);
}
