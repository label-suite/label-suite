/**
 * Which tabs a caller sees and how the tab row and its panel refer to each
 * other (spec 03-03 §六個分頁 第 1、2 條; ui-design §響應式與 a11y).
 */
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
 * The address of the tab a switch asked to focus. The workspace shell remounts
 * the page on every in-tab address change, so the focus a click, an arrow key
 * or 「前往成員管理」 gave is lost; the tab row drawn for that address takes it
 * back once ({@link takeTabFocus}).
 */
let focusOnMount: string | null = null;

/** Asks the tab row drawn next for `href` to focus its selected tab. */
export function requestTabFocus(href: string): void {
  focusOnMount = href;
}

/** The address a switch asked to focus, taken once. */
export function takeTabFocus(): string | null {
  const href = focusOnMount;
  focusOnMount = null;
  return href;
}
