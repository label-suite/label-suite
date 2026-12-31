/**
 * Which tabs a caller sees, which of them have their content, and how the tab row and its panel refer to each
 * other (spec 03-03 §六個分頁 第 1、2 條; ui-design §響應式與 a11y).
 */
import type * as React from "react";

import type { TaskViewerDataRolesItem } from "@/api/generated/label-suite.schemas";

import {
  MEMBER_MANAGEMENT_TAB,
  TASK_DETAIL_TABS,
  type TaskDetailTab,
} from "./use-task-detail-params";

/** The id of the one tabpanel the tabs control. */
export const TASK_DETAIL_PANEL_ID = "task-detail-panel";

/** The id of `tab`'s tab element, which names the panel while it is selected. */
export function taskDetailTabId(tab: TaskDetailTab): string {
  return `task-detail-tab-${tab}`;
}

/** The tabs `roles` see, in the fixed order: member management only with the project leader. */
export function visibleTabs(roles: readonly TaskViewerDataRolesItem[]): TaskDetailTab[] {
  const leader = roles.includes("project_leader");
  return TASK_DETAIL_TABS.filter((tab) => leader || tab !== MEMBER_MANAGEMENT_TAB);
}

/**
 * The tabs still to come (next-step-links design D5). This is the only list of
 * them: a tab taken out of it draws its content, and what links to it appears.
 */
const NOT_OPEN = ["annotation-results", "work-log"] as const satisfies readonly TaskDetailTab[];

/** The tab that has only what the project leader works on, until #1258 opens it to reviewers. */
const LEADER_ONLY = "annotation-progress" satisfies TaskDetailTab;

/** A tab with its content. */
export type OpenTab = Exclude<TaskDetailTab, (typeof NOT_OPEN)[number]>;

/** Whether `tab` has its content for `roles`; else it says that it is not open yet. */
export function isTabOpen(
  tab: TaskDetailTab,
  roles: readonly TaskViewerDataRolesItem[],
): tab is OpenTab {
  if (tab === LEADER_ONLY && !roles.includes("project_leader")) return false;
  return !NOT_OPEN.some((each) => each === tab);
}

/** True for a click the browser should handle itself: a modifier or another button. */
export function opensElsewhere(event: React.MouseEvent): boolean {
  return event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
}

/**
 * The address of the tab a switch asked to focus. A click or an arrow key on
 * the row leaves the focus there by itself; 「前往成員管理」 and a switch after
 * 「放棄變更」 start elsewhere, on an element that goes away, so the tab row
 * takes the focus once it shows that address ({@link takeTabFocus}).
 */
let focusWhenShown: string | null = null;

/** Asks the tab row to focus its selected tab once it shows `href`. */
export function requestTabFocus(href: string): void {
  focusWhenShown = href;
}

/** The address a switch asked to focus, taken once. */
export function takeTabFocus(): string | null {
  const href = focusWhenShown;
  focusWhenShown = null;
  return href;
}
