/**
 * Site-wide route addresses (frontend-agent-rules F1: what several features
 * share moves down to lib/). Paths and the shape of their query strings only;
 * no business rule decides here who may follow them.
 */
/** The dashboard, the signed-in landing page (07-shared X1). */
export const DASHBOARD_HREF = "/dashboard/dashboard";

/** The task list (07-shared X2). */
export const TASK_LIST_HREF = "/task-management/task-list";

/** New Task, the task list's "New Task" target (docs/prototype/navigation.mdx Outgoing). */
export const TASK_NEW_HREF = "/task-management/task-new";

/** The task detail page, without a query string. */
const TASK_DETAIL_PATH = "/task-management/task-detail";

/**
 * The link to one task's detail page (docs/prototype/navigation.mdx Outgoing).
 * Builds the string only; whether the person may open it is the caller's and
 * the server's call.
 *
 * @param taskId The task's id, encoded so it stays one `task_id` value.
 * @returns `/task-management/task-detail?task_id=<taskId>`.
 */
export function taskDetailHref(taskId: string): string {
  return `${TASK_DETAIL_PATH}?task_id=${encodeURIComponent(taskId)}`;
}

/** The dataset analysis list, the sidebar's dataset analysis target (07-01 §導覽項目與可見性). */
export const DATASET_ANALYSIS_LIST_HREF = "/dataset/dataset-analysis-list";

/** User management, the System Administration item's own target and first submenu entry. */
export const USER_MANAGEMENT_HREF = "/admin/user-management";

/** Role settings, the System Administration submenu's second entry. */
export const ROLE_SETTINGS_HREF = "/admin/role-settings";

/** The signed-in person's profile settings. */
export const PROFILE_HREF = "/account/profile";

/** The annotation module's entry page, without a query string. */
export const ANNOTATION_LIST_PATH = "/annotation/annotation-list";

/**
 * The link into the annotation list (spec 04-01 §路由上下文與回退): the entry
 * mark only. It never names a task, a task type or an output type (Hard Rule 5).
 *
 * @returns `/annotation/annotation-list?entry=nav`.
 */
export function annotationEntryHref(): string {
  const query = new URLSearchParams({ entry: "nav" });
  return `${ANNOTATION_LIST_PATH}?${query.toString()}`;
}
