/**
 * buildSidebarNav: every role-dependent sidebar decision in one pure function
 * (sidebar-nav design D3, D4; sidebar-task-role-disable design D3; spec 07-01
 * §導覽項目與可見性, §目前位置, §進入模組的條件). The view components only
 * draw what it returns.
 *
 * Two decisions stay apart (07-01 rule 12, Q30). Whether 標記作業 and
 * 資料集分析 are drawn disabled comes from the task roles the sidebar shows;
 * whether a click on one drawn clickable is blocked comes from the roles read
 * at that click (`clickTimeHeldRoles`), so an item drawn clickable while the
 * person has since lost the role can still send them to the landing page.
 */
import type { SessionUserDataRole } from "@/api/generated/label-suite.schemas";
import type {
  AdminSubKey,
  NavKey,
  ShellNavItem,
  ShellSubNavItem,
} from "@/components/app-shell/types";
import {
  DASHBOARD_HREF,
  DATASET_ANALYSIS_LIST_HREF,
  PROFILE_HREF,
  ROLE_SETTINGS_HREF,
  TASK_LIST_HREF,
  USER_MANAGEMENT_HREF,
  annotationEntryHref,
} from "@/lib/route-paths";
import type { TaskRole } from "@/lib/task-roles";

import type { BlockedNoticeKind } from "../blocked-notice-state";
import type { TaskRoleAnswer, TaskRoleSourceState } from "../task-role-source";

/**
 * The annotation list with the entry mark only (spec 07-01 Q6, Q17): never a
 * task, task type or output type (Hard Rule 5).
 */
export const ANNOTATION_HREF = annotationEntryHref();

/** What the current route declares in its `handle` (design D4). */
export interface SidebarRouteDeclaration {
  /** The item this page belongs to; exactly one is current. */
  navKey: NavKey;
  /** The System Administration submenu entry this page is. */
  adminSubKey?: AdminSubKey;
  /** A role label the page fixes, winning over task roles (07-01 §導覽項目與可見性 note). */
  roleIndicator?: "systemAdmin";
}

/** Everything the sidebar's rules depend on. */
export interface SidebarNavInput {
  /** The system role from this session query; display only, never authorization. */
  systemRole: SessionUserDataRole;
  /** The task-role source's answer; while it is loading or has failed, the no-task-role answer stands in. */
  taskRoles: TaskRoleAnswer;
  /**
   * The task-role source's status. Only a ready answer draws an item
   * disabled: while it loads or after it failed the sidebar reads as holding
   * no task role, but disables nothing on that guess (clarification Q7).
   */
  taskRolesStatus: TaskRoleSourceState["status"];
  /**
   * The held roles read at a click, for that click's decision only; absent
   * when the model is built for drawing, which then blocks nothing.
   */
  clickTimeHeldRoles?: ReadonlySet<TaskRole>;
  /** The deepest route's declaration; null marks no item current (the router test forbids it). */
  route: SidebarRouteDeclaration | null;
  /**
   * Where 標記作業 and 審核作業 go inside the annotation module while the page
   * has a readable task (07-01 Q34): the list's own address, so the same task
   * and view come back. Absent everywhere else, where the link carries the
   * entry mark only.
   */
  annotationHref?: string;
}

/** Why and where a plain click is sent instead of the item's own target. */
export interface SidebarNavBlock {
  /** Which explanation the landing page shows. */
  kind: BlockedNoticeKind;
  /** Where the click lands. */
  landing: string;
}

/** Why an item is drawn disabled: the hint that says how to get in. */
export interface SidebarNavDisabled {
  /** appShell key of the hint sentence (07-01 Q31). */
  hintKey: string;
}

/** One item with its entry condition. */
export interface SidebarNavEntry extends ShellNavItem {
  /** Set when the item is drawn disabled (07-01 §導覽項目與可見性 7–11); null otherwise. */
  disabled: SidebarNavDisabled | null;
  /**
   * Set when a plain click on the item drawn clickable must be blocked, from
   * the click-time roles (07-01 §進入模組的條件 3); null otherwise.
   */
  blocked: SidebarNavBlock | null;
}

/** What the sidebar shows. */
export interface SidebarNavModel {
  /** The items in display order. */
  items: SidebarNavEntry[];
  /** appShell key of the user summary's role label. */
  roleLabelKey: string;
}

const ROLE_LABEL_KEYS: Record<TaskRole, string> = {
  annotator: "role.annotator",
  reviewer: "role.reviewer",
  project_leader: "role.projectLeader",
};

/** Holds a project-leader role somewhere but no annotator or reviewer role anywhere (rule 5). */
function isProjectLeaderOnly({ heldRoles }: TaskRoleAnswer): boolean {
  return (
    heldRoles.has("project_leader") && !heldRoles.has("annotator") && !heldRoles.has("reviewer")
  );
}

/** The third item's name (07-01 §導覽項目與可見性 4–6). */
function thirdItemLabelKey(taskRoles: TaskRoleAnswer): string {
  const current = taskRoles.currentTaskRole;
  if (current === "reviewer") {
    return "nav.review";
  }
  if (current === "project_leader" || (current === null && isProjectLeaderOnly(taskRoles))) {
    return "nav.exceptionDisposition";
  }
  return "nav.annotation";
}

/** The role label (07-01 §導覽項目與可見性 notes): a page's own label wins, then the current task role. */
function roleLabelKey({ route, taskRoles }: SidebarNavInput): string {
  if (route?.roleIndicator === "systemAdmin") {
    return "role.systemAdmin";
  }
  const current = taskRoles.currentTaskRole;
  return current === null ? "role.generalUser" : ROLE_LABEL_KEYS[current];
}

/** No task role anywhere (§進入模組的條件 1). */
function lacksAnnotationRole(heldRoles: ReadonlySet<TaskRole>): boolean {
  return heldRoles.size === 0;
}

/** Leads no task anywhere (§進入模組的條件 2, Q28). */
function lacksDatasetRole(heldRoles: ReadonlySet<TaskRole>): boolean {
  return !heldRoles.has("project_leader");
}

/** What the roles decide for one of the two checked items. */
interface CheckedItemInput {
  /** The link of the annotation item inside the module; see {@link SidebarNavInput.annotationHref}. */
  annotationHref: string | undefined;
  /** The roles the sidebar shows. */
  taskRoles: TaskRoleAnswer;
  /** Whether those roles are a ready answer. */
  known: boolean;
  /** The roles read at the click, if this build is for a click. */
  clickTimeHeldRoles: ReadonlySet<TaskRole> | undefined;
  /** This item is the page's current location. */
  current: boolean;
}

function annotationEntry({
  annotationHref,
  taskRoles,
  known,
  clickTimeHeldRoles,
  current,
}: CheckedItemInput): SidebarNavEntry {
  const labelKey = thirdItemLabelKey(taskRoles);
  // Exception disposition is handled from the task list, never the annotation list (07-01 Q15, Q18),
  // and is never checked.
  const exception = labelKey === "nav.exceptionDisposition";
  const disabled = !exception && known && lacksAnnotationRole(taskRoles.heldRoles);
  return {
    key: "annotation",
    labelKey,
    href: exception ? TASK_LIST_HREF : (annotationHref ?? ANNOTATION_HREF),
    current,
    disabled: disabled ? { hintKey: "navHint.annotation" } : null,
    // Rule 1: any task role in any task lets the person in.
    blocked:
      !exception &&
      !disabled &&
      clickTimeHeldRoles !== undefined &&
      lacksAnnotationRole(clickTimeHeldRoles)
        ? { kind: "annotation", landing: DASHBOARD_HREF }
        : null,
  };
}

function datasetEntry({
  taskRoles,
  known,
  clickTimeHeldRoles,
  current,
}: CheckedItemInput): SidebarNavEntry {
  const disabled = known && lacksDatasetRole(taskRoles.heldRoles);
  return {
    key: "datasetAnalysis",
    labelKey: "nav.datasetAnalysis",
    href: DATASET_ANALYSIS_LIST_HREF,
    current,
    disabled: disabled ? { hintKey: "navHint.datasetAnalysis" } : null,
    // Rule 2: project leader in any task.
    blocked:
      !disabled && clickTimeHeldRoles !== undefined && lacksDatasetRole(clickTimeHeldRoles)
        ? { kind: "datasetAnalysis", landing: TASK_LIST_HREF }
        : null,
  };
}

function adminEntry(route: SidebarRouteDeclaration | null): SidebarNavEntry {
  const sub = (key: AdminSubKey, labelKey: string, href: string): ShellSubNavItem => ({
    key,
    labelKey,
    href,
    current: route?.navKey === "systemAdmin" && route.adminSubKey === key,
  });
  return {
    key: "systemAdmin",
    labelKey: "nav.systemAdmin",
    href: USER_MANAGEMENT_HREF,
    current: route?.navKey === "systemAdmin",
    disabled: null,
    blocked: null,
    children: [
      sub("userManagement", "adminNav.userManagement", USER_MANAGEMENT_HREF),
      sub("roleSettings", "adminNav.roleSettings", ROLE_SETTINGS_HREF),
    ],
  };
}

/**
 * Builds the sidebar for one person on one page.
 *
 * @param input The system role, the task-role answer and the route's declaration.
 * @returns The items in display order, with exactly the declared one current,
 *   and the role label key.
 */
export function buildSidebarNav(input: SidebarNavInput): SidebarNavModel {
  const { systemRole, taskRoles, taskRolesStatus, clickTimeHeldRoles, route, annotationHref } =
    input;
  const currentKey = route?.navKey ?? null;
  const plain = (key: NavKey, labelKey: string, href: string): SidebarNavEntry => ({
    key,
    labelKey,
    href,
    current: currentKey === key,
    disabled: null,
    blocked: null,
  });
  const checked = (key: NavKey): CheckedItemInput => ({
    annotationHref,
    taskRoles,
    known: taskRolesStatus === "ready",
    clickTimeHeldRoles,
    current: currentKey === key,
  });

  const items: SidebarNavEntry[] = [
    plain("dashboard", "nav.dashboard", DASHBOARD_HREF),
    plain("taskManagement", "nav.taskManagement", TASK_LIST_HREF),
    annotationEntry(checked("annotation")),
    datasetEntry(checked("datasetAnalysis")),
  ];
  // Rules 2, 3: only a system admin sees System Administration; showing it is not authorization.
  if (systemRole === "super_admin") {
    items.push(adminEntry(route));
  }
  items.push(plain("profile", "nav.profile", PROFILE_HREF));

  return { items, roleLabelKey: roleLabelKey(input) };
}
