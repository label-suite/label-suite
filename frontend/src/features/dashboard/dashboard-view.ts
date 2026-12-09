/**
 * Which dashboard layout to draw (dashboard-shell design D3; spec 02-01 §這一頁
 * 顯示哪一種版面). A pure function, so the priority rules are checked by unit
 * tests even where the browser cannot reach a layout yet.
 */
import type { TaskRole } from "@/lib/task-roles";

import type { DashboardEntryAccessState } from "./use-dashboard-entry-access";

/**
 * The slice of the task-role source this function reads. The role type comes
 * from lib/task-roles; the state shape is still declared here rather than
 * imported from features/app-shell, because features may not import each other
 * (frontend-agent-rules F1). The page passes the source's state, which satisfies
 * this shape structurally.
 */
export type DashboardTaskRoleState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; answer: { heldRoles: ReadonlySet<TaskRole> } };

/** The one layout the page draws. */
export type DashboardView =
  | "invalidRole"
  | "systemAdmin"
  | "loading"
  | "error"
  | "noTaskRole"
  | "noTaskRoleTwoCards"
  | "projectLeader"
  | "reviewer"
  | "annotator";

/**
 * Decides the layout from the system role and the task-role state.
 *
 * The system role is a plain string, not the generated enum: at run time the
 * server may still send a value outside the contract, and that must be judged
 * here. A `super_admin` never reads the task-role state.
 *
 * @param systemRole The signed-in person's system role as received.
 * @param taskRoleState The task-role source's state; ignored for `super_admin`.
 * @param entryAccess The two cells that decide card A; read only for a member with no task role.
 * @returns Exactly one view; project leader outranks reviewer outranks annotator.
 *   With no task role the layout waits for the two cells (`loading`), fails with them
 *   (`error`), and then is three cards or, when either cell is closed, two.
 */
export function resolveDashboardView(
  systemRole: string,
  taskRoleState: DashboardTaskRoleState,
  entryAccess: DashboardEntryAccessState,
): DashboardView {
  if (systemRole === "super_admin") {
    return "systemAdmin";
  }
  if (systemRole !== "user") {
    return "invalidRole";
  }
  if (taskRoleState.status === "loading") {
    return "loading";
  }
  if (taskRoleState.status === "error") {
    return "error";
  }
  const held = taskRoleState.answer.heldRoles;
  if (held.has("project_leader")) {
    return "projectLeader";
  }
  if (held.has("reviewer")) {
    return "reviewer";
  }
  if (held.has("annotator")) {
    return "annotator";
  }
  return noTaskRoleView(entryAccess);
}

/** The no-task-role layout once the two cells are known; the skeleton or the error before that. */
function noTaskRoleView(entryAccess: DashboardEntryAccessState): DashboardView {
  if (entryAccess.status === "error") {
    return "error";
  }
  if (entryAccess.status !== "ready") {
    return "loading";
  }
  return entryAccess.canCreateTask && entryAccess.canViewTaskList
    ? "noTaskRole"
    : "noTaskRoleTwoCards";
}
