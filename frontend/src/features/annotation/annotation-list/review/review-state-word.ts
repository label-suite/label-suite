import { useTranslation } from "react-i18next";

import type { ReviewState } from "@/lib/annotation-address";

/** The words of a review unit's state. */
export interface ReviewStateWords {
  /** The state's own name, the same as in the workspace; the filter shows only this. */
  name: string;
  /** What the state means for the answer, on the pill only; none while it waits for review. */
  note: string | null;
}

/**
 * The words of each state of a review unit (spec 04-01 §每個數字都要寫出計數主體與
 * 分母 第 55–58 條). The name is read from the workspace's words, so the two
 * pages cannot differ. The search looks for both (`test_list_labels.py`).
 */
export function useReviewStateWords(): (state: ReviewState) => ReviewStateWords {
  const { t } = useTranslation("annotationList");
  return (state) => ({
    name: t(`review.state.${state}`, { ns: "annotationWorkspace" }),
    note: state === "pending" ? null : t(`review.notes.${state}`),
  });
}
