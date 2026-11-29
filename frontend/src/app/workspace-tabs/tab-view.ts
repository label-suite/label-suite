/**
 * Turns the stored tabs into what components/app-shell draws (workspace-tabs
 * task 3.2): every title, chip and name resolved in the current language
 * (spec 07-02 §頁籤的標題), and the handlers. Re-rendering on a language
 * switch changes every title at once.
 */
import { useTranslation } from "react-i18next";

import type { ShellWorkspaceTab, ShellWorkspaceTabs } from "@/components/app-shell/types";
import {
  matchesTabFilter,
  resolveTaskName,
  tabTitle,
  type Translate,
  type WorkspaceTab,
  type WorkspaceTabsSnapshot,
} from "@/features/app-shell";
import { resolveLanguage, type AppLanguage } from "@/lib/i18n";

import type { TabActions } from "./use-tab-actions";

/** What {@link useTabView} reads. */
export interface TabViewOptions {
  /** The store snapshot. */
  snapshot: WorkspaceTabsSnapshot;
  /** The user's actions. */
  actions: TabActions;
  /** The overview menu is open. */
  overviewOpen: boolean;
  /** Opens or closes the overview menu. */
  onOverviewOpenChange: (open: boolean) => void;
  /** No tab is open after this location's judgement. */
  empty: boolean;
  /** The empty state's way back. */
  onBackToDashboard: () => void;
}

/** One tab as the view draws it. */
export function toShellTab(
  tab: WorkspaceTab,
  translate: Translate,
  language: AppLanguage,
): ShellWorkspaceTab {
  const title = tabTitle(tab, translate, language);
  const { title: snapshot } = tab.display;
  if ("pageNameKey" in snapshot) {
    return { id: tab.id, title, chip: null, name: title, iconNavKey: tab.display.iconNavKey };
  }
  return {
    id: tab.id,
    title,
    chip: { text: translate(snapshot.chipKey, snapshot.chipValues), tone: snapshot.chipTone },
    name: resolveTaskName(tab.taskName, tab.taskId, language) ?? translate(snapshot.kindNameKey),
    iconNavKey: tab.display.iconNavKey,
  };
}

/** The shell's view of the workspace tabs. */
export function useTabView(options: TabViewOptions): ShellWorkspaceTabs {
  const { t, i18n } = useTranslation("appShell");
  const translate: Translate = (key, values) => t(key, { ...values });
  const language = resolveLanguage(i18n.language);
  const { state } = options.snapshot;
  const { actions } = options;

  return {
    tabs: state.tabs.map((tab) => toShellTab(tab, translate, language)),
    activeId: state.activeId,
    canReopen: state.recentlyClosed.length > 0,
    onActivate: (id) => {
      actions.activate(id, options.overviewOpen);
    },
    onClose: actions.close,
    onReopen: actions.reopen,
    onCloseAll: actions.closeAllTabs,
    overviewOpen: options.overviewOpen,
    onOverviewOpenChange: options.onOverviewOpenChange,
    matchesFilter: (query, id) => {
      const tab = state.tabs.find((each) => each.id === id);
      return tab !== undefined && matchesTabFilter(query, tab, translate, language);
    },
    empty: options.empty,
    onBackToDashboard: options.onBackToDashboard,
  };
}
