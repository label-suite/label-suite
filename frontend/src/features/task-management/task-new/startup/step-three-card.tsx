import { useTranslation } from "react-i18next";

import { StepCard, type StepCardProps } from "../basic-info-card";
import type { StepThreeCondition } from "../draft-conditions";
import { StepNotice } from "../step-notice";
import type { StartupState } from "./task-new-startup-store";
import { SamplingSection } from "./sampling-section";

/** Props of {@link StepThreeCard}. */
export interface StepThreeCardProps {
  /** The card title's `h2`, focused when step three is entered. */
  titleRef?: StepCardProps["titleRef"];
  /** Step three's content. */
  startup: StartupState;
  /** Step three's condition. */
  condition: StepThreeCondition;
  /** Called with the count exactly as typed. */
  onSamplingChange: (raw: string) => void;
  /** Called with data isolation's new state. */
  onIsolationChange: (enabled: boolean) => void;
}

/**
 * Step three 「啟動設定」 (ui-design §第三步「啟動設定」; spec 03-02 §啟動設定):
 * the card title, the notice to invite members after creating (S175) as its
 * first element, and the 「抽樣設定」 box.
 */
export function StepThreeCard({
  titleRef,
  startup,
  condition,
  onSamplingChange,
  onIsolationChange,
}: StepThreeCardProps) {
  const { t } = useTranslation("taskNew");
  return (
    <StepCard title={t("cards.startup")} titleRef={titleRef}>
      <StepNotice>{t("startup.notice")}</StepNotice>
      <SamplingSection
        samplingRaw={startup.samplingRaw}
        condition={condition}
        isolationEnabled={startup.isolationEnabled}
        onSamplingChange={onSamplingChange}
        onIsolationChange={onIsolationChange}
      />
    </StepCard>
  );
}
