import type * as React from "react";
import { useTranslation } from "react-i18next";

import { OverviewSkeleton } from "./overview/overview-skeleton";
import { TabNotAvailable } from "./tab-not-available";
import { TabPanelFrame } from "./tab-panel-frame";
import { TaskDetailHeader } from "./task-detail-header";
import { TaskDetailTabs, TaskDetailTabsSkeleton } from "./task-detail-tabs";
import { TaskPageLoadError } from "./task-page-load-error";
import type { TaskDetailState } from "./use-task-detail";
import type { TaskDetailTab } from "./use-task-detail-params";
import { visibleTabs } from "./visible-tabs";

/** Props of {@link TaskDetailView}. */
export interface TaskDetailViewProps {
  /** The read and its Retry. */
  detail: TaskDetailState;
  /** The selected tab, tidied. */
  tab: TaskDetailTab;
  /** Switches tabs in place. */
  onSelectTab: (tab: TaskDetailTab) => void;
  /** Each tab's address. */
  tabHref: (tab: TaskDetailTab) => string;
  /** The page's not-found or denied screen; drawn in place of the tabs and content. */
  blocked: React.ReactNode;
  /** The overview's content, drawn when the overview is selected. */
  overview: React.ReactNode;
}

/**
 * The task detail's screen for one model (ui-design §元件樹 TaskDetailView,
 * §畫面狀態): the header, the tab row and the selected tab's frame once the
 * task is read; skeletons with one 「載入中」 on the first read; the page
 * error under a fallback header; and the page's blocked screen under the
 * same header. It draws from its props only.
 */
export function TaskDetailView({
  detail,
  tab,
  onSelectTab,
  tabHref,
  blocked,
  overview,
}: TaskDetailViewProps) {
  const { t } = useTranslation("taskDetail");

  if (detail.kind === "loading") {
    return (
      <>
        <TaskDetailHeader state={{ kind: "loading" }} />
        <TaskDetailTabsSkeleton />
        <div aria-busy="true">
          <p role="status" className="sr-only">
            {t("loading")}
          </p>
          <OverviewSkeleton />
        </div>
      </>
    );
  }
  if (detail.kind !== "ready") {
    return (
      <>
        <TaskDetailHeader state={{ kind: "fallback" }} />
        {detail.kind === "error" ? <TaskPageLoadError onRetry={detail.retryAll} /> : blocked}
      </>
    );
  }

  const { task } = detail;
  // A tab the roles do not see is drawn as the overview until the URL is tidied.
  const shown = visibleTabs(task.viewer.roles).includes(tab) ? tab : "overview";
  return (
    <>
      <TaskDetailHeader
        state={{ kind: "ready", id: task.id, name: task.name, status: task.status }}
      />
      <TaskDetailTabs
        roles={task.viewer.roles}
        tab={shown}
        onSelect={onSelectTab}
        hrefFor={tabHref}
      />
      <TabPanelFrame tab={shown} state="content" onRetry={detail.retryAll}>
        {shown === "overview" ? overview : <TabNotAvailable />}
      </TabPanelFrame>
    </>
  );
}
