import type * as React from "react";
import { useTranslation } from "react-i18next";

import type { TaskDetailData } from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";

import { MembersTab } from "./members/members-tab";
import { OverviewSkeleton } from "./overview/overview-skeleton";
import { OverviewTab } from "./overview/overview-tab";
import { SettingsTab } from "./settings/settings-tab";
import type { GuardLeave } from "./settings/use-section-editor";
import { TabNotAvailable } from "./tab-not-available";
import { TabPanelFrame } from "./tab-panel-frame";
import { TaskDetailHeader } from "./task-detail-header";
import { TaskDetailTabs, TaskDetailTabsSkeleton } from "./task-detail-tabs";
import { TaskPageLoadError } from "./task-page-load-error";
import type { TaskDetailState } from "./use-task-detail";
import { MEMBER_MANAGEMENT_TAB, type TaskDetailTab } from "./use-task-detail-params";
import { requestTabFocus, visibleTabs } from "./visible-tabs";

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
  /** The settings edit store's key for this workspace tab and task. */
  settingsKey: string;
  /** Asks first while the settings tab has unsaved changes, then runs the action. */
  guardLeave: GuardLeave;
  /** A tab's read or save found the permission gone. */
  onAccessLoss: () => void;
  /** Raises the shell's notice. */
  notify: (notice: ToastNotice) => void;
}

/** Props of {@link TabContent}. */
interface TabContentProps extends Pick<
  TaskDetailViewProps,
  "settingsKey" | "guardLeave" | "onAccessLoss" | "notify"
> {
  /** The tab shown. */
  tab: TaskDetailTab;
  /** The task read. */
  task: TaskDetailData;
  /** Reads the whole page again. */
  retryAll: () => void;
  /** Switches to member management through the leave guard. */
  openMembers: () => void;
}

/** The shown tab's content; the three tabs still to come say so in one sentence. */
function TabContent({
  tab,
  task,
  retryAll,
  settingsKey,
  guardLeave,
  onAccessLoss,
  notify,
  openMembers,
}: TabContentProps) {
  if (tab === "overview") {
    return (
      <OverviewTab
        task={task}
        editKey={settingsKey}
        onRetry={retryAll}
        onAccessLoss={onAccessLoss}
        notify={notify}
      />
    );
  }
  if (tab === "settings") {
    return (
      <SettingsTab
        task={task}
        editKey={settingsKey}
        guardLeave={guardLeave}
        onRetry={retryAll}
        onAccessLoss={onAccessLoss}
        notify={notify}
        onOpenMembers={openMembers}
      />
    );
  }
  if (tab === MEMBER_MANAGEMENT_TAB) {
    return (
      <MembersTab task={task} onRetry={retryAll} onAccessLoss={onAccessLoss} notify={notify} />
    );
  }
  return <TabNotAvailable />;
}

/**
 * The task detail's screen for one model (ui-design §元件樹 TaskDetailView,
 * §畫面狀態): the header, the tab row and the selected tab's frame once the
 * task is read; skeletons with one 「載入中」 on the first read; the page
 * error under a fallback header; and the page's blocked screen under the
 * same header. It draws from its props only. Switching tabs and the
 * breadcrumb go through `guardLeave`, so unsaved settings are asked about
 * first (task-settings-edit design D12, D13).
 */
export function TaskDetailView({
  detail,
  tab,
  onSelectTab,
  tabHref,
  blocked,
  settingsKey,
  guardLeave,
  onAccessLoss,
  notify,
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
        state={{
          kind: "ready",
          name: task.name,
          status: task.status,
          currentRoundNo: task.currentRoundNo,
        }}
        guardLeave={guardLeave}
      />
      <TaskDetailTabs
        roles={task.viewer.roles}
        tab={shown}
        onSelect={(next) => {
          // The tab already shown is no switch: nothing to ask, the edit stays.
          if (next === shown) return;
          guardLeave(() => {
            onSelectTab(next);
          });
        }}
        hrefFor={tabHref}
      />
      <TabPanelFrame tab={shown} state="content" onRetry={detail.retryAll}>
        <TabContent
          tab={shown}
          task={task}
          retryAll={detail.retryAll}
          settingsKey={settingsKey}
          guardLeave={guardLeave}
          onAccessLoss={onAccessLoss}
          notify={notify}
          openMembers={() => {
            guardLeave(() => {
              requestTabFocus(tabHref(MEMBER_MANAGEMENT_TAB));
              onSelectTab(MEMBER_MANAGEMENT_TAB);
            });
          }}
        />
      </TabPanelFrame>
    </>
  );
}
