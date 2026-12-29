import { useCallback, useId, useRef, type ReactNode, type RefObject } from "react";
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
import { useRequestListFocus, useRestoreListFocus } from "@/lib/list-focus";
import { coverageText, groupedCount, reviewSummaryText } from "@/lib/review-summary";

import type { NotifyWorkspace } from "../annotation-workspace/workspace-notice";
import { useFocusDestinations } from "./focus-destination";
import { LIST_FOCUS_KEY } from "./list-focus-key";
import {
  isInfoCardTarget,
  QUICK_REVIEW_TARGET,
  RETRY_TITLE_TARGET,
  TITLE_TARGET,
} from "./pagination-focus";
import { UnsubmittedNote } from "./review/unsubmitted-note";
import type { ReviewProgress } from "./review/use-review-progress";
import { TASK_ACTION_WIDTH, TASK_SUMMARY_CARD, TaskSummaryLayout } from "./task-summary-layout";
import { countText, joinSummary, workStatsText } from "./work-summary";

/** What the quick entry needs. */
interface QuickEntryProps {
  /** The task as the acting role sees it in the stage. */
  task: AnnotationTaskData;
  /** What the address says; the link into the workspace carries its view. */
  address: TaskAddress;
}

/** Props of {@link TaskInfoCard}. */
export interface TaskInfoCardProps extends QuickEntryProps {
  /** The reviews of the whole task; null for an annotator. */
  review: ReviewProgress | null;
  /** Shows a notice. */
  notify: NotifyWorkspace;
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
}: QuickEntryProps & { quickRef: RefObject<HTMLButtonElement | null> }) {
  const { t } = useTranslation("annotationList");
  const reason = useId();
  const quickReview = useQuickReview();
  const request = useRequestListFocus(LIST_FOCUS_KEY);
  const where = useFocusDestinations();

  if (task.actingRole === "reviewer") {
    return (
      <Button
        ref={quickRef}
        type="button"
        variant="cta"
        size="md"
        className={TASK_ACTION_WIDTH}
        onClick={() => {
          // Once the page shows the address this leads to, the focus comes back to this button.
          request(QUICK_REVIEW_TARGET, { to: where.withNotice() });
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

/** What the card says of the progress, for whichever role. */
interface CardProgress {
  /** The line under the name; null without any. */
  summary: string | null;
  /** Everything is done. */
  isCompleted: boolean;
  /** The bar. */
  bar: ReactNode;
}

/** An annotator's own progress; without any the bar is at 0. */
function useOwnProgress(task: AnnotationTaskData): CardProgress {
  const { t } = useTranslation("annotationList");
  const stats = task.workStats;
  return {
    summary: joinSummary([stats === null ? null : workStatsText(stats, t), countText(task, t)]),
    isCompleted: stats?.allSubmitted === true,
    bar: (
      <Progress
        value={stats?.completionRate ?? 0}
        aria-label={t("summary.progressName", { task: task.taskName })}
      />
    ),
  };
}

/**
 * The progress of all reviews of the task. Round and count come from the summary
 * as well, never from the task's own read, so the numbers are of the round that is
 * named (reviewer-list-summary design D12).
 */
function useReviewProgress(
  { taskName }: AnnotationTaskData,
  review: ReviewProgress | null,
): CardProgress | null {
  const { t } = useTranslation("annotationList");
  const { t: tCommon } = useTranslation("common");
  if (review === null) return null;
  const { summary } = review;
  return {
    summary: joinSummary([
      reviewSummaryText(summary, tCommon),
      countText(summary, t, groupedCount),
    ]),
    isCompleted: summary.isCompleted,
    bar: (
      <Progress
        value={summary.coverageRate}
        aria-label={tCommon("reviewSummary.progressName", { task: taskName })}
        aria-valuetext={coverageText(summary, tCommon)}
      />
    ),
  };
}

/**
 * The task information card (annotation-list-shell ui-design §任務資訊卡): the
 * name, the progress summary, the output types, the stage and status badges,
 * the quick entry and the progress bar. An annotator's says how far he is, a
 * reviewer's how far the reviews of the whole task are. Whether it is completed
 * and every rate are written as the backend gave them, never counted again.
 */
export function TaskInfoCard({ task, address, review, notify }: TaskInfoCardProps) {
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
  const own = useOwnProgress(task);
  const { summary, isCompleted, bar } = useReviewProgress(task, review) ?? own;
  const unsubmittedCount = review?.summary.unsubmittedItemCount ?? 0;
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
              <p
                className="text-(length:--text-caption) text-muted-foreground"
                data-testid={review === null ? undefined : "list-review-summary"}
              >
                {summary}
              </p>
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
              <Badge
                variant={isCompleted ? "success" : "info"}
                className={TASK_BADGE_SHAPE}
                data-testid="list-task-status"
              >
                {isCompleted ? t("status.completed") : t("status.inProgress")}
              </Badge>
            </div>
          }
          action={<QuickEntry task={task} address={address} quickRef={quick} />}
          note={
            review === null || unsubmittedCount === 0 ? null : (
              <UnsubmittedNote
                key={`${address.taskId}|${address.runType}`}
                count={unsubmittedCount}
                unsubmitted={review.unsubmitted}
                address={address}
                notify={notify}
              />
            )
          }
          progress={bar}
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
  const bar = (className: string) => (
    <Skeleton animation="shimmer" className={className} aria-hidden="true" />
  );

  return (
    <section aria-label={t("summary.label")} aria-busy="true" data-testid="list-task-info-card">
      <Card className={TASK_SUMMARY_CARD}>
        {/* The same layout as the card with the height of what it will hold, so nothing moves below. */}
        <TaskSummaryLayout
          title={bar("h-6 w-48")}
          summary={
            <>
              {bar("h-5 w-full max-w-prose")}
              {bar("h-5 w-2/3 max-w-prose @4xl:hidden")}
            </>
          }
          tags={bar("h-6 w-28")}
          badges={bar("h-6 w-36")}
          action={bar("h-11 w-34.5")}
          progress={bar("h-1.5 w-full rounded-full")}
        />
      </Card>
    </section>
  );
}
