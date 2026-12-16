import { useTranslation } from "react-i18next";

import type { TaskDetailData } from "@/api/generated/label-suite.schemas";

import { DecisionBox } from "./decision-box";
import { NextStepCard } from "./next-step-card";
import { overviewModel } from "./overview-model";
import { OverviewMetrics } from "./overview-metrics";
import { OverviewSection } from "./overview-section";
import { SamplePoolSplit } from "./sample-pool-split";
import { StageStepper } from "./stage-stepper";
import { TrialRoundTable } from "./trial-round-table";

/** Props of {@link OverviewTab}. */
export interface OverviewTabProps {
  /** The task read by the page; only its status and the caller's own permissions are used. */
  task: TaskDetailData;
}

/**
 * The overview tab (spec task-overview; ui-design §元件樹 OverviewTab): one
 * card titled 「任務狀態與執行控制」 holding, top to bottom, the four-step
 * indicator, the decision box, the four figures, the sample pool split, the
 * next-step card and the trial round history. It shows aggregates only.
 */
export function OverviewTab({ task }: OverviewTabProps) {
  const { t } = useTranslation("taskDetail");
  const model = overviewModel(task.status, task.viewer);

  return (
    <OverviewSection title={t("overview.title")}>
      <StageStepper step={model.step} />
      <DecisionBox
        titleKey={model.decision.titleKey}
        descriptionKey={model.decision.descriptionKey}
      />
      <OverviewMetrics metrics={model.metrics} />
      <SamplePoolSplit summaryKey={model.samplePool.summaryKey} />
      <NextStepCard nextStep={model.nextStep} />
      <TrialRoundTable emptyKey={model.roundsEmptyKey} />
    </OverviewSection>
  );
}
