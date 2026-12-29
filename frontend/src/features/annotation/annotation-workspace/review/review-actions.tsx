import { useTranslation } from "react-i18next";

import { ActionRow } from "../submission/action-row";
import { useReview } from "./use-review";

/** Props of {@link ReviewActions}. */
export interface ReviewActionsProps {
  /** The key of the unit on the page. */
  reviewKey: string;
}

/**
 * The row at the bottom of the middle column (annotation-review-unit ui-design
 * §決策草稿, §各分支). Until a review can be submitted it has no button: it says
 * that decisions are saved by themselves, or above it that the last one was
 * not, and then does not say both. A unit that can only be read has no row.
 */
export function ReviewActions({ reviewKey: key }: ReviewActionsProps) {
  const { t } = useTranslation("annotationWorkspace");
  const review = useReview(key);
  if (review?.unit.branch !== "reviewable") return null;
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
      writing={null}
      note={note}
      words={t(note === null ? "review.action.draft" : "review.action.closed")}
      region={t("review.action.region")}
    />
  );
}
