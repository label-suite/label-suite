import { useCallback, useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";

import type { TaskViewerDataRolesItem } from "@/api/generated/label-suite.schemas";
import { BlockedIdentifier, BlockedScreen } from "@/components/blocked-screen";
import { FinalExceptionCard, type LeaderScope } from "@/features/annotation";
import { reportCurrentTaskRoles, showToast, useWorkspaceTabsSnapshot } from "@/features/app-shell";
import {
  SettingsLeaveDialog,
  TaskDetailView,
  discardUnsavedWork,
  settingsEditKey,
  useTaskDetail,
  useTaskDetailParams,
  type LeaderPlace,
  type TaskDetailModel,
} from "@/features/task-management";
import { TASK_LIST_HREF } from "@/lib/route-paths";

import { useTaskDetailTabMarks } from "./use-task-detail-tab-marks";
import { useTaskDetailUnsaved } from "./use-task-detail-unsaved";

const FRAME =
  "mx-auto flex w-full max-w-7xl min-w-0 flex-col px-(--space-md) pt-(--space-md) pb-(--space-xl) md:p-(--space-lg)";

/** The roles of the last task read, kept with the task they belong to. */
interface KnownRoles {
  taskId: string;
  roles: readonly TaskViewerDataRolesItem[];
}

/** Props of {@link BlockedContent}. */
interface BlockedContentProps {
  /** The refusal to draw. */
  kind: "notFound" | "denied";
  /** The URL's task id, or null when it names none. */
  taskId: string | null;
}

/** The not-found or denied screen in the content area, under the page's own h1 (Q12). */
function BlockedContent({ kind, taskId }: BlockedContentProps) {
  const { t } = useTranslation("taskDetail");
  const description =
    taskId === null ? (
      t("notFound.noTaskId")
    ) : (
      <Trans
        t={t}
        i18nKey={`${kind}.description`}
        components={{ identifier: <BlockedIdentifier value={taskId} /> }}
      />
    );
  return (
    <BlockedScreen
      kind={kind}
      headingLevel={2}
      title={t(`${kind}.title`)}
      description={description}
      backTo={TASK_LIST_HREF}
      backLabel={t(`${kind}.back`)}
    />
  );
}

/** What somebody who is no project leader is told when he is sent back to the overview. */
const REFUSED = {
  memberManagement: "notices.reviewerMemberManagement",
  exceptionPool: "notices.reviewerExceptionPool",
} as const satisfies Record<LeaderPlace, string>;

/** What the project leader's blocks are of: the task as it is now. A draft has no run. */
function scopeOf(detail: TaskDetailModel): LeaderScope | null {
  if (detail.kind !== "ready" || detail.task.annotationStage === null) return null;
  return { taskId: detail.task.id, runType: detail.task.annotationStage };
}

/** The model the view draws: a tab that is leaving keeps the loading screen. */
function shownModel(model: TaskDetailModel, leaving: boolean): TaskDetailModel {
  return leaving ? { kind: "loading" } : model;
}

/**
 * /task-management/task-detail (spec 03-03; task-detail-overview ui-design
 * §頁面與路由, §元件樹; design D4, D6): a composition layer inside the
 * signed-in shell. It reads the URL and the task, hands the tab side to
 * {@link useTaskDetailTabMarks}, and draws the view, with the not-found or
 * denied screen in its content area, and wires the settings tab's unsaved
 * edits to the workspace tab ({@link useTaskDetailUnsaved}). While a task is
 * shown it reports the caller's roles in it to the task-role source, and
 * none once the page leaves (task-members-settings design D11). The browser title
 * is always 「Label Suite — 任務詳情」 and never carries the task's name.
 */
export function TaskDetailPage() {
  const { t } = useTranslation("taskDetail");
  const tabId = useWorkspaceTabsSnapshot().state.activeId;
  const [search] = useSearchParams();
  const [known, setKnown] = useState<KnownRoles | null>(null);
  const notifyReviewer = useCallback(
    (from: LeaderPlace) => {
      const message = t(REFUSED[from]);
      showToast({ variant: "error", message, placement: "bottom-end" });
    },
    [t],
  );
  const params = useTaskDetailParams({
    roles: known !== null && known.taskId === search.get("task_id") ? known.roles : null,
    onReviewerRedirect: notifyReviewer,
  });
  const detail = useTaskDetail({ taskId: params.taskId, checkKey: `${tabId ?? ""}:${params.tab}` });
  const screen = useTaskDetailTabMarks(detail, tabId);
  const settingsKey = settingsEditKey(tabId ?? "", params.taskId ?? "");
  const leave = useTaskDetailUnsaved(settingsKey);
  const documentTitle = t("documentTitle", { ns: "common", page: t("documentPage") });

  const scope = scopeOf(detail);
  // Another workspace tab may show the same task in the same place: it starts from its own reads.
  const blockKey = `${tabId ?? ""}:${params.taskId ?? ""}`;

  const readyRoles = detail.kind === "ready" ? detail.task.viewer.roles : null;
  useEffect(() => {
    if (readyRoles !== null && params.taskId !== null) {
      setKnown({ taskId: params.taskId, roles: readyRoles });
    }
  }, [readyRoles, params.taskId]);

  // The sidebar's current task role: this task's roles while shown, none after.
  useEffect(() => {
    if (readyRoles === null) return;
    reportCurrentTaskRoles(readyRoles);
    return () => {
      reportCurrentTaskRoles(null);
    };
  }, [readyRoles]);

  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  // A refused page keeps no settings edit: it may hold what the caller can no longer see.
  const refused = detail.kind === "denied" || detail.kind === "notFound";
  useEffect(() => {
    if (refused) discardUnsavedWork(settingsKey);
  }, [refused, settingsKey]);

  const blocked =
    detail.kind === "notFound" || (detail.kind === "denied" && screen === "denied") ? (
      <BlockedContent kind={detail.kind} taskId={params.taskId} />
    ) : null;

  return (
    <div className={FRAME}>
      <TaskDetailView
        detail={{ ...shownModel(detail, screen === "leaving"), retryAll: detail.retryAll }}
        tab={params.tab}
        onSelectTab={params.selectTab}
        tabHref={params.tabHref}
        blocked={blocked}
        settingsKey={settingsKey}
        guardLeave={leave.guardLeave}
        onAccessLoss={detail.recheckAccess}
        notify={showToast}
        rulings={null}
        exceptions={
          scope === null ? null : (
            <FinalExceptionCard key={blockKey} scope={scope} onAccessLoss={detail.recheckAccess} />
          )
        }
      />
      <SettingsLeaveDialog {...leave.dialog} />
    </div>
  );
}
