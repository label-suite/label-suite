import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";

import type { ReviewRemainingData } from "@/api/generated/label-suite.schemas";
import { listHrefWithNotice } from "@/lib/annotation-address";

import { countText } from "../numbers";

/** Props of {@link RemainingUnits}. */
export interface RemainingUnitsProps {
  /** What he can still review, as the platform worked it out for this reading. */
  remaining: ReviewRemainingData;
}

/**
 * How many units he can still review (spec 04-02 §定稿卡上的剩餘可處理量與歸零去向):
 * a sentence with the number, and nothing to press. Once there is none it says
 * what the list says, in the list's own words, with a link there that is the
 * card's only way out. Nothing leads away by itself.
 */
export function RemainingUnits({ remaining: { count, hasBlocked } }: RemainingUnitsProps) {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const [search] = useSearchParams();
  const className = "mb-2.5 text-(length:--text-label) leading-(--leading-body-zh)";
  if (count > 0) {
    return (
      <p data-testid="ws-finalized-remaining" className={className}>
        {t("review.final.remaining", { n: countText(count) })}
      </p>
    );
  }
  const notice = hasBlocked ? "own_annotation_first" : "no_actionable_review";
  return (
    <div data-testid="ws-finalized-remaining" className={className}>
      {hasBlocked ? null : (
        <p data-testid="ws-finalized-remaining-title" className="font-bold">
          {t("noActionableReview.title", { ns: "common" })}
        </p>
      )}
      <p data-testid="ws-finalized-remaining-message">
        {hasBlocked
          ? t("annotation.ownAnnotationFirst", { ns: "common" })
          : t("noActionableReview.description", { ns: "common" })}
      </p>
      <Link
        to={listHrefWithNotice(search, notice)}
        data-testid="ws-finalized-back-to-list"
        className="inline-flex min-h-11 items-center rounded-(--radius-sm) text-primary underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {t("review.final.back")}
      </Link>
    </div>
  );
}
