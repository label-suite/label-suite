import { useTranslation } from "react-i18next";

import { StepCard, type StepCardProps } from "./basic-info-card";

/** Props of {@link StepTwoSkeleton}. */
export interface StepTwoSkeletonProps {
  /** The card title's `h2`, focused when step two is entered. */
  titleRef?: StepCardProps["titleRef"];
}

/**
 * Step two's skeleton (ui-design §第二步骨架; #759 決議第 7 條): the card
 * titled 「標記設定檔」 and nothing inside it.
 */
export function StepTwoSkeleton({ titleRef }: StepTwoSkeletonProps) {
  const { t } = useTranslation("taskNew");
  return <StepCard title={t("cards.labelConfig")} titleRef={titleRef} />;
}
