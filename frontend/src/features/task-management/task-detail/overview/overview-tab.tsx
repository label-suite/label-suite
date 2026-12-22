import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import type { TaskDetailData } from "@/api/generated/label-suite.schemas";

import { TabLoadError } from "../tab-load-error";
import { DecisionBox } from "./decision-box";
import { NextStepCard } from "./next-step-card";
import { overviewModel } from "./overview-model";
import { OverviewMetrics } from "./overview-metrics";
import { OverviewSection } from "./overview-section";
import { OverviewSkeleton } from "./overview-skeleton";
import { SamplePoolSplit } from "./sample-pool-split";
import { StageStepper } from "./stage-stepper";
import { TrialRoundTable } from "./trial-round-table";
import { useTaskOverview } from "./use-task-overview";

/** Props of {@link OverviewTab}. */
export interface OverviewTabProps {
  /** The task read by the page; only its id and the caller's own permissions are used. */
  task: TaskDetailData;
  /** Reads the whole page again, from the error card. */
  onRetry: () => void;
  /** The read found the permission gone. */
  onAccessLoss: () => void;
}

/**
 * The overview tab (spec task-overview; ui-design §元件樹 OverviewTab): its
 * own read's skeleton, its own load error with the page's Retry, the page's
 * lost-permission handling (the skeleton stays while the page reads the task
 * again), and once read, one card titled 「任務狀態與執行控制」 holding, top to
 * bottom, the four-step indicator, the decision box, the four figures, the
 * sample pool split, the next-step card and the trial round history. It shows
 * aggregates only.
 */
export function OverviewTab({ task, onRetry, onAccessLoss }: OverviewTabProps) {
  const { t } = useTranslation("taskDetail");
  const read = useTaskOverview(task.id);
  const lost = read.status === "accessLoss";

  useEffect(() => {
    if (lost) onAccessLoss();
  }, [lost, onAccessLoss]);

  if (read.status === "failed") return <TabLoadError onRetry={onRetry} />;
  if (read.overview === null) {
    return (
      <div aria-busy="true">
        <p role="status" className="sr-only">
          {t("loading")}
        </p>
        <OverviewSkeleton />
      </div>
    );
  }

  const model = overviewModel(read.overview, task.viewer);
  return (
    <OverviewSection title={t("overview.title")}>
      <StageStepper step={model.step} />
      <DecisionBox title={model.decision.title} description={model.decision.description} />
      <OverviewMetrics metrics={model.metrics} />
      <SamplePoolSplit summary={model.samplePool.summary} segments={model.samplePool.segments} />
      <NextStepCard nextStep={model.nextStep} />
      <TrialRoundTable rounds={read.overview.rounds} emptyKey={model.roundsEmptyKey} />
    </OverviewSection>
  );
}
