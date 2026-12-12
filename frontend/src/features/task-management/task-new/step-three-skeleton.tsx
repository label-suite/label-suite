import { useTranslation } from "react-i18next";

import { StepCard, type StepCardProps } from "./basic-info-card";

/** Props of {@link StepThreeSkeleton}. */
export interface StepThreeSkeletonProps {
  /** The card title's `h2`, focused when step three is entered. */
  titleRef?: StepCardProps["titleRef"];
}

/**
 * Step three's skeleton (design D5; clarification Q7, M10): the card titled
 * 「啟動設定」 and nothing inside it. #762 replaces it with the real step.
 */
export function StepThreeSkeleton({ titleRef }: StepThreeSkeletonProps) {
  const { t } = useTranslation("taskNew");
  return <StepCard title={t("cards.startup")} titleRef={titleRef} />;
}
