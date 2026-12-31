import type * as React from "react";
import { useTranslation } from "react-i18next";

import type { TaskDetailData } from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";

import { MembersTab } from "./members/members-tab";
import type { ConditionPlace } from "./overview/condition-list";
import { OverviewSkeleton } from "./overview/overview-skeleton";
import { OverviewTab } from "./overview/overview-tab";
import { SettingsTab } from "./settings/settings-tab";
import type { GuardLeave } from "./settings/use-section-editor";
import type { SettingsSection } from "./settings/use-settings-section";
import { TabNotAvailable } from "./tab-not-available";
import { TabPanelFrame } from "./tab-panel-frame";
import { TaskDetailHeader } from "./task-detail-header";
import { TaskDetailTabs, TaskDetailTabsSkeleton } from "./task-detail-tabs";
import { TaskPageLoadError } from "./task-page-load-error";
import type { TaskDetailState } from "./use-task-detail";
import { MEMBER_MANAGEMENT_TAB, type TaskDetailTab } from "./use-task-detail-params";
import { ProgressTab } from "./progress/progress-tab";
import { isTabOpen, requestTabFocus, visibleTabs } from "./visible-tabs";

/** Props of {@link TaskDetailView}. */
export interface TaskDetailViewProps {
  /** The read and its Retry. */
  detail: TaskDetailState;
  /** The selected tab, tidied. */
  tab: TaskDetailTab;
  /** Switches in place to a tab, and to a section of the settings tab at once. */
  onSelectTab: (tab: TaskDetailTab, section?: SettingsSection) => void;
  /** The address the same switch goes to. */
  tabHref: (tab: TaskDetailTab, section?: SettingsSection) => string;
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
  /** What the project leader rules on, for 「標記進度」. */
  rulings: React.ReactNode;
  /** The pool of final exceptions, below it. */
  exceptions: React.ReactNode;
}

/** The tab, and the section of the settings tab, a condition is dealt with in. */
const PLACES: Record<ConditionPlace, readonly [tab: TaskDetailTab, section?: SettingsSection]> = {
  basic: ["settings", "basic"],
  sampling: ["settings", "sampling"],
  review: ["settings", "review"],
  members: [MEMBER_MANAGEMENT_TAB],
  progress: ["annotation-progress"],
};

/** Props of {@link TabContent}. */
interface TabContentProps extends Pick<
  TaskDetailViewProps,
  "tabHref" | "settingsKey" | "guardLeave" | "onAccessLoss" | "notify" | "rulings" | "exceptions"
> {
  /** The tab shown. */
  tab: TaskDetailTab;
  /** The task read. */
  task: TaskDetailData;
  /** Reads the whole page again. */
  retryAll: () => void;
  /** Goes to a tab, or a section of the settings tab, through the leave guard. */
  goTo: TaskDetailViewProps["onSelectTab"];
}

/** The shown tab's content; the tabs still to come say so in one sentence. */
function TabContent({
  tab,
  task,
  retryAll,
  tabHref,
  settingsKey,
  guardLeave,
  onAccessLoss,
  notify,
  rulings,
  exceptions,
  goTo,
}: TabContentProps) {
  if (!isTabOpen(tab, task.viewer.roles)) return <TabNotAvailable />;
  if (tab === "overview") {
    return (
      <OverviewTab
        task={task}
        editKey={settingsKey}
        onRetry={retryAll}
        onAccessLoss={onAccessLoss}
        notify={notify}
        travel={{
          hrefFor: (to) => tabHref(...PLACES[to]),
          onGo: (to) => {
            goTo(...PLACES[to]);
          },
        }}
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
        onOpenMembers={() => {
          goTo(MEMBER_MANAGEMENT_TAB);
        }}
      />
    );
  }
  if (tab === "annotation-progress") {
    return (
      <ProgressTab
        isDraft={task.status === "draft"}
        rulings={rulings}
        exceptions={exceptions}
        overviewHref={tabHref("overview")}
        onOverview={() => {
          goTo("overview");
        }}
      />
    );
  }
  // The one that is left: another tab with its content would not compile here.
  tab satisfies typeof MEMBER_MANAGEMENT_TAB;
  return <MembersTab task={task} onRetry={retryAll} onAccessLoss={onAccessLoss} notify={notify} />;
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
  guardLeave,
  ...content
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
          {...content}
          tab={shown}
          task={task}
          retryAll={detail.retryAll}
          tabHref={tabHref}
          guardLeave={guardLeave}
          goTo={(...place) => {
            guardLeave(() => {
              requestTabFocus(tabHref(...place));
              onSelectTab(...place);
            });
          }}
        />
      </TabPanelFrame>
    </>
  );
}
