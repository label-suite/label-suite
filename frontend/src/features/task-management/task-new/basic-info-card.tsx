import type { ReactNode, Ref } from "react";
import { useTranslation } from "react-i18next";

import { Card } from "@/components/ui/card";

/** Props of {@link BasicInfoCard} and the step two card. */
export interface StepCardProps {
  /** The card title's `h2`, focused when its step is entered. */
  titleRef?: Ref<HTMLHeadingElement>;
  /** The card's content. */
  children?: ReactNode;
}

/** Props of {@link StepCard}. */
export interface TitledStepCardProps extends StepCardProps {
  /** The card's title. */
  title: string;
}

/** A step's card, framed without a shadow, with its `h2` title, focusable by script only (`tabIndex=-1`). */
export function StepCard({ title, titleRef, children }: TitledStepCardProps) {
  return (
    <Card className="gap-(--space-lg) px-(--space-lg) shadow-none">
      <h2
        ref={titleRef}
        tabIndex={-1}
        className="border-b border-border pb-(--space-md) text-(length:--text-body) font-semibold text-foreground outline-none"
      >
        {title}
      </h2>
      {children}
    </Card>
  );
}

/** Step one's card 「基本資料」 (ui-design §元件樹 BasicInfoCard). */
export function BasicInfoCard({ titleRef, children }: StepCardProps) {
  const { t } = useTranslation("taskNew");
  return (
    <StepCard title={t("cards.basicInfo")} titleRef={titleRef}>
      {children}
    </StepCard>
  );
}
