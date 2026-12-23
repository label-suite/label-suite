/**
 * The addresses of the item list and the item workspace (workspace-tab-content
 * design D7). The task and the mode decide the tab; `sample_id` is only the
 * content, so the page stays while it changes.
 */

/** The item list's address. */
export const ITEM_LIST_HREF = "/dev/tabs/item-list";

/** The sample task the list is about. */
export const ITEM_TASK_ID = "T-1001";

/** How many items every sample task has. */
export const ITEM_COUNT = 5;

/** The item nobody can read, whatever the task: its address survives a reload. */
export const UNREADABLE_ITEM = "missing";

/** The address of `sample` of `taskId`; `role` null leaves the mode out. */
export function itemHref(
  sample: number,
  taskId: string = ITEM_TASK_ID,
  role: string | null = "annotator",
): string {
  const query = new URLSearchParams({ task_id: taskId });
  if (role !== null) query.set("role", role);
  query.set("sample_id", String(sample));
  return `/dev/tabs/item-workspace?${query.toString()}`;
}

/** The item number a `sample_id` names; anything else is the first item. */
export function itemNumber(sample: string | null): number {
  const n = Number(sample);
  return Number.isInteger(n) && n >= 1 && n <= ITEM_COUNT ? n : 1;
}
