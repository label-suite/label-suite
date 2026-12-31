import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import type {
  TaskDetailData,
  TaskOverviewData,
  TaskProgressConditionDataKey,
} from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";

import { TabLoadError } from "../tab-load-error";
import { isTabOpen } from "../visible-tabs";
import { BackToDraftDialog } from "./back-to-draft-dialog";
import { LEADER_TAB } from "./completion-conditions";
import type { ConditionTravel } from "./condition-link";
import type { Translate } from "./condition-rows";
import { DecisionBox } from "./decision-box";
import { NextStepCard, type NextStepCardProps } from "./next-step-card";
import { nextStepConditions } from "./next-step-conditions";
import { overviewModel } from "./overview-model";
import { OverviewMetrics } from "./overview-metrics";
import { OverviewSection } from "./overview-section";
import { OverviewSkeleton } from "./overview-skeleton";
import { PublishConfirmDialog } from "./publish-confirm-dialog";
import { RevisionNotesDialog } from "./revision-notes-dialog";
import { SamplePoolSplit } from "./sample-pool-split";
import { StageStepper } from "./stage-stepper";
import { TrialRoundTable } from "./trial-round-table";
import { usePublishWork } from "./publish-store";
import { useLifecycleFlow } from "./use-lifecycle-flow";
import { usePublishFlow } from "./use-publish-flow";
import { useTaskOverview } from "./use-task-overview";

/** Props of {@link OverviewTab}. */
export interface OverviewTabProps {
  /** The task read by the page; everything drawn comes from the overview, which must agree with it. */
  task: TaskDetailData;
  /** Reads the whole page again, from the error card. */
  onRetry: () => void;
  /** Where an unfinished publication is kept (`settingsEditKey`). */
  editKey: string;
  /** The read found the permission gone. */
  onAccessLoss: () => void;
  /** Raises the shell's notice. */
  notify: (notice: ToastNotice) => void;
  /** How the conditions' links travel to where they are dealt with. */
  travel: ConditionTravel;
}

/** Props of {@link OverviewContent}. */
interface OverviewContentProps extends Pick<
  NextStepCardProps,
  "travel" | "missingAnswers" | "sending" | "onPublish" | "onLifecycle"
> {
  /** The overview, once read. */
  overview: TaskOverviewData;
  /** The conditions that are dealt with in 「標記進度」. */
  places: readonly TaskProgressConditionDataKey[];
}

/** The overview's skeleton, with one 「載入中」 for screen readers. */
function OverviewLoading() {
  const { t } = useTranslation("taskDetail");
  return (
    <div aria-busy="true">
      <p role="status" className="sr-only">
        {t("loading")}
      </p>
      <OverviewSkeleton />
    </div>
  );
}

/** The overview's six blocks in their card. */
function OverviewContent({ overview, places, ...card }: OverviewContentProps) {
  const { t } = useTranslation("taskDetail");
  const translate: Translate = (key, options) => t(key, options ?? {});
  const model = overviewModel(overview);

  return (
    <OverviewSection title={t("overview.title")}>
      <StageStepper step={model.step} />
      <DecisionBox title={model.decision.title} description={model.decision.description} />
      <OverviewMetrics metrics={model.metrics} />
      <SamplePoolSplit summary={model.samplePool.summary} segments={model.samplePool.segments} />
      <NextStepCard
        nextStep={model.nextStep}
        conditions={nextStepConditions(overview, translate, places)}
        {...card}
      />
      <TrialRoundTable
        rounds={overview.rounds}
        cycles={overview.cycles}
        status={overview.status}
        emptyKey={model.roundsEmptyKey}
      />
    </OverviewSection>
  );
}

/**
 * The overview tab (spec task-overview; ui-design §元件樹 OverviewTab): its
 * own read's skeleton, its own load error with the page's Retry, the page's
 * lost-permission handling (the skeleton stays while the page reads the task
 * again), and once read, one card titled 「任務狀態與執行控制」 holding, top to
 * bottom, the four-step indicator, the decision box, the four figures, the
 * sample pool split, the next-step card and the trial round history, with the
 * three dialogs its actions may need. It shows aggregates only.
 */
export function OverviewTab({
  task,
  editKey,
  onRetry,
  onAccessLoss,
  notify,
  travel,
}: OverviewTabProps) {
  const read = useTaskOverview(task.id, task);
  const flow = usePublishFlow(editKey, task.id, read.overview, notify);
  const lifecycle = useLifecycleFlow(editKey, task.id, read.overview, notify);
  const sending = usePublishWork(editKey).sending?.action ?? null;
  const lost = read.status === "accessLoss";

  useEffect(() => {
    if (lost) onAccessLoss();
  }, [lost, onAccessLoss]);

  const { overview } = read;
  const places = isTabOpen("annotation-progress", task.viewer.roles) ? LEADER_TAB : [];
  // Someone who may not act any more has no dialog; while the overview is unread, one stays.
  const mayAct = overview?.publications !== null;
  return (
    <>
      {read.status === "failed" ? <TabLoadError onRetry={onRetry} /> : null}
      {read.status === "loading" || lost ? <OverviewLoading /> : null}
      {overview === null ? null : (
        <OverviewContent
          overview={overview}
          places={places}
          travel={travel}
          missingAnswers={flow.missingAnswers}
          sending={sending}
          onPublish={flow.start}
          onLifecycle={lifecycle.start}
        />
      )}
      <PublishConfirmDialog
        publication={mayAct ? flow.confirming : null}
        submitting={flow.publishing !== null}
        onCancel={flow.cancel}
        onConfirm={flow.confirm}
        onClosed={flow.closed}
      />
      <RevisionNotesDialog
        roundNo={mayAct ? flow.notesRoundNo : null}
        submitting={flow.publishing !== null}
        onCancel={flow.cancel}
        draft={flow.notes}
        onChange={flow.changeNotes}
        onSubmit={flow.submitNotes}
        onClosed={flow.closed}
        notify={notify}
      />
      <BackToDraftDialog
        open={mayAct && lifecycle.reason !== null}
        reason={lifecycle.reason ?? ""}
        submitting={sending === "returned_to_draft"}
        onChange={lifecycle.changeReason}
        onCancel={lifecycle.cancel}
        onSubmit={lifecycle.submitReason}
        onClosed={lifecycle.closed}
      />
    </>
  );
}
