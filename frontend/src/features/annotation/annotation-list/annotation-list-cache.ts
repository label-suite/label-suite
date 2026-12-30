/**
 * Ends the annotation list's cached reads with the tabs that hold them
 * (annotation-list-shell ui-design §狀態管理; as the task list does): the
 * reads live until the tab closes, so the app calls this with the open
 * workspace tabs' URLs whenever they change; features/app-shell never imports
 * this feature (frontend-agent-rules F1).
 */
import type { QueryClient } from "@tanstack/react-query";

import { readListAddress } from "@/lib/annotation-address";
import { ANNOTATION_LIST_PATH } from "@/lib/route-paths";

/** The paths of the reads. */
const PICKER_PATH = "/api/v1/annotation-tasks";
const TASK_READ =
  /\/api\/v1\/tasks\/([^/]+)\/acting-roles\/([^/]+)\/(?:annotation-(?:task|items)|review-units|review-items\/[^/]+|review-summary|unsubmitted-items)$/;

/** What a task read is held by: the task, the role and the stage. */
function identity(taskId: string, role: string, runType: string): string {
  return `${taskId}|${role}|${runType}`;
}

/** The run type a cached read was asked for. */
function runTypeOf(key: readonly unknown[]): string {
  const params = key[1];
  if (typeof params === "object" && params !== null && "runType" in params) {
    return String(params.runType);
  }
  return "";
}

/**
 * Drops every read no open annotation list tab holds: a task's card and rows
 * once no tab shows that task in that role and stage, and the pickable tasks
 * once no tab is on the picker.
 *
 * @param client The app's query cache.
 * @param openUrls Path and query of every open workspace tab.
 */
export function releaseAnnotationListCaches(
  client: QueryClient,
  openUrls: readonly string[],
): void {
  const held = new Set<string>();
  let picking = false;
  for (const url of openUrls) {
    const [path = "", query = ""] = url.split("?");
    if (path !== ANNOTATION_LIST_PATH) continue;
    const address = readListAddress(new URLSearchParams(query));
    if (address.taskId === null) picking ||= address.entry;
    else held.add(identity(address.taskId, address.role, address.runType));
  }
  client.removeQueries({
    predicate: ({ queryKey }) => {
      const [path] = queryKey;
      if (typeof path !== "string") return false;
      if (path === PICKER_PATH) return !picking;
      const match = TASK_READ.exec(path);
      if (match === null) return false;
      const [, taskId = "", role = ""] = match;
      return !held.has(identity(taskId, role, runTypeOf(queryKey)));
    },
  });
}

/**
 * Forgets what was read of a task's list, and the pickable tasks with their
 * progress, because an answer of the reader was written: the list is new the
 * next time it is shown.
 *
 * @param client The app's query cache.
 * @param taskId The task.
 */
export function dropAnnotationListReads(client: QueryClient, taskId: string): void {
  client.removeQueries({
    type: "inactive",
    predicate: ({ queryKey: [path] }) =>
      typeof path === "string" && (path === PICKER_PATH || TASK_READ.exec(path)?.[1] === taskId),
  });
}
