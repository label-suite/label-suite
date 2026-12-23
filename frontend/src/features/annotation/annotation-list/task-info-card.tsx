import { useId, useRef, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";

import type { AnnotationTaskData } from "@/api/generated/label-suite.schemas";
import { OutputTypeTags } from "@/components/output-type-tags";
import { RunStageBadge } from "@/components/run-stage-badge";
import { Badge, TASK_BADGE_SHAPE } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { workspaceHref, type TaskAddress } from "@/lib/annotation-address";
import { useRestoreListFocus } from "@/lib/list-focus";

import { LIST_FOCUS_KEY } from "./list-focus-key";
import { TASK_SUMMARY_CARD, TaskSummaryLayout } from "./task-summary-layout";
import { countText, joinSummary, workStatsText } from "./work-summary";

/** Props of {@link TaskInfoCard}. */
export interface TaskInfoCardProps {
  /** The task as the acting role sees it in the stage. */
  task: AnnotationTaskData;
  /** What the address says; the link into the workspace carries its view. */
  address: TaskAddress;
}

/** Adds `notice` to the address by replacing, so it is not a history entry of its own. */
function useQuickReview(): () => void {
  const [, setSearch] = useSearchParams();
  return () => {
    setSearch(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.set("notice", "no_actionable_review");
        return next;
      },
      { replace: true },
    );
  };
}

/** The quick entry: a link with a target, a disabled button without, 「快速審核」 for a reviewer. */
function QuickEntry({ task, address }: TaskInfoCardProps) {
  const { t } = useTranslation("annotationList");
  const reason = useId();
  const quickReview = useQuickReview();

  if (task.actingRole === "reviewer") {
    return (
      <Button type="button" variant="cta" size="md" onClick={quickReview}>
        {t("quick.review")}
      </Button>
    );
  }
  if (task.resumeDatasetItemId === null) {
    return (
      <>
        <Button
          type="button"
          variant="cta"
          size="md"
          aria-disabled="true"
          aria-describedby={reason}
          data-testid="list-quick-continue-btn"
        >
          {t("quick.continue")}
        </Button>
        <span id={reason} className="sr-only">
          {t("quick.noTarget")}
        </span>
      </>
    );
  }
  return (
    <Button asChild variant="cta" size="md">
      <Link
        to={workspaceHref(address, task.resumeDatasetItemId)}
        data-testid="list-quick-continue-btn"
      >
        {t("quick.continue")}
      </Link>
    </Button>
  );
}

/**
 * The task information card (annotation-list-shell ui-design §任務資訊卡): the
 * name, the progress summary, the output types, the stage and status badges,
 * the quick entry and the progress bar. The status reads only `allSubmitted`;
 * the rate is written as the backend gave it, never counted again. A
 * reviewer's card has no numbers before #776: the bar is empty and skipped by
 * screen readers.
 */
export function TaskInfoCard({ task, address }: TaskInfoCardProps) {
  const { t } = useTranslation("annotationList");
  const { t: tCommon } = useTranslation("common");
  const title = useRef<HTMLHeadingElement>(null);
  const find = useCallback((target: string) => (target === "title" ? title.current : null), []);
  useRestoreListFocus(LIST_FOCUS_KEY, find);
  const isAnnotator = task.actingRole === "annotator";
  const stats = isAnnotator ? task.workStats : null;
  const summary = joinSummary([
    stats === null ? null : workStatsText(stats, t),
    countText(task, t),
  ]);
  const completed = stats?.allSubmitted === true;
  const names = task.outputTypes.map((type) => type.name).join(tCommon("outputTypes.separator"));

  return (
    <section aria-label={t("summary.label")} data-testid="list-task-info-card">
      <Card className={TASK_SUMMARY_CARD}>
        <TaskSummaryLayout
          title={
            <h2
              ref={title}
              tabIndex={-1}
              className="text-(length:--text-body) font-semibold text-foreground outline-none"
            >
              {task.taskName}
            </h2>
          }
          summary={
            summary === null ? null : (
              <p className="text-(length:--text-caption) text-muted-foreground">{summary}</p>
            )
          }
          tags={
            <OutputTypeTags
              label={tCommon("outputTypes.label", { names })}
              tags={task.outputTypes}
            />
          }
          badges={
            <div className="flex items-center gap-1">
              <RunStageBadge stage={task.runType} label={tCommon(`runStage.${task.runType}`)} />
              <Badge variant={completed ? "success" : "info"} className={TASK_BADGE_SHAPE}>
                {completed ? t("status.completed") : t("status.inProgress")}
              </Badge>
            </div>
          }
          action={<QuickEntry task={task} address={address} />}
          progress={
            isAnnotator ? (
              <Progress
                value={stats?.completionRate ?? 0}
                aria-label={t("summary.progressName", { task: task.taskName })}
              />
            ) : (
              <Progress
                value={0}
                aria-hidden="true"
                aria-label={t("summary.progressName", { task: task.taskName })}
              />
            )
          }
        />
      </Card>
    </section>
  );
}
