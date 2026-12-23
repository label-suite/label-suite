import { useCallback, useId, useRef, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";

import type { AnnotationTaskData } from "@/api/generated/label-suite.schemas";
import { OutputTypeTags } from "@/components/output-type-tags";
import { RunStageBadge } from "@/components/run-stage-badge";
import { Badge, TASK_BADGE_SHAPE } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { workspaceHref, type TaskAddress } from "@/lib/annotation-address";
import { requestListFocus, useRestoreListFocus } from "@/lib/list-focus";

import { LIST_FOCUS_KEY } from "./list-focus-key";
import {
  isInfoCardTarget,
  QUICK_REVIEW_TARGET,
  RETRY_TITLE_TARGET,
  TITLE_TARGET,
} from "./pagination-focus";
import { TASK_ACTION_WIDTH, TASK_SUMMARY_CARD, TaskSummaryLayout } from "./task-summary-layout";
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
function QuickEntry({
  task,
  address,
  quickRef,
}: TaskInfoCardProps & { quickRef: RefObject<HTMLButtonElement | null> }) {
  const { t } = useTranslation("annotationList");
  const reason = useId();
  const quickReview = useQuickReview();

  if (task.actingRole === "reviewer") {
    return (
      <Button
        ref={quickRef}
        type="button"
        variant="cta"
        size="md"
        className={TASK_ACTION_WIDTH}
        onClick={() => {
          // Changing the address mounts the page again; focus is asked back to this button.
          requestListFocus(LIST_FOCUS_KEY, QUICK_REVIEW_TARGET);
          quickReview();
        }}
      >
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
          className={TASK_ACTION_WIDTH}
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
    <Button asChild variant="cta" size="md" className={TASK_ACTION_WIDTH}>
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
  const quick = useRef<HTMLButtonElement>(null);
  const find = useCallback(
    (target: string) =>
      target === TITLE_TARGET || target === RETRY_TITLE_TARGET
        ? title.current
        : target === QUICK_REVIEW_TARGET
          ? quick.current
          : null,
    [],
  );
  useRestoreListFocus({ key: LIST_FOCUS_KEY, accepts: isInfoCardTarget, find });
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
          action={<QuickEntry task={task} address={address} quickRef={quick} />}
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

/**
 * The card while the first read is under way (annotation-list-shell ui-design
 * §畫面狀態 loading): the same card with bars where the name and the summary
 * will be, so nothing jumps when the numbers arrive. It tells nothing of the
 * task, and the list card below it says 「載入中」 once.
 */
export function TaskInfoCardSkeleton() {
  const { t } = useTranslation("annotationList");

  return (
    <section aria-label={t("summary.label")} aria-busy="true" data-testid="list-task-info-card">
      <Card className={TASK_SUMMARY_CARD}>
        <div aria-hidden="true" className="flex flex-col gap-(--space-sm)">
          <Skeleton animation="shimmer" className="h-5 w-48" />
          <Skeleton animation="shimmer" className="h-4 w-80 max-w-full" />
          <Skeleton animation="shimmer" className="mt-1 h-1.5 w-full rounded-full" />
        </div>
      </Card>
    </section>
  );
}
