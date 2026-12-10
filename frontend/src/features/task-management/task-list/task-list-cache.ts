/**
 * Ends the task list's cached reads with the tabs that hold them (task-list
 * ui-design §讀取設定與快取: the reads live until the tab closes, not five
 * minutes). The reads are kept with no time limit, so the app calls this with
 * the open workspace tabs' URLs whenever they change; features/app-shell never
 * imports this feature (frontend-agent-rules F1).
 */
import { hashKey, type QueryClient } from "@tanstack/react-query";

import {
  getGetTaskListAccessQueryKey,
  getGetTaskOutputTypeCatalogQueryKey,
  getListTasksQueryKey,
} from "@/api/generated/label-suite";
import { TASK_LIST_HREF } from "@/lib/route-paths";

import { readTaskListParams, toListTasksParams } from "./use-task-list-params";

/** The list reads' parameters each open task list tab asks for. */
function heldParams(openUrls: readonly string[]): Set<string> {
  const held = new Set<string>();
  for (const url of openUrls) {
    const [path = "", query = ""] = url.split("?");
    if (path !== TASK_LIST_HREF) continue;
    held.add(hashKey([toListTasksParams(readTaskListParams(new URLSearchParams(query), null))]));
  }
  return held;
}

/**
 * Drops every list read no open task list tab holds (in any language), and
 * once no task list tab is open, the output type catalog and New Task's
 * permission too.
 *
 * @param client The app's query cache.
 * @param openUrls Path and query of every open workspace tab.
 */
export function releaseTaskListCaches(client: QueryClient, openUrls: readonly string[]): void {
  const held = heldParams(openUrls);
  client.removeQueries({
    queryKey: getListTasksQueryKey(),
    predicate: (query) => !held.has(hashKey([query.queryKey[1]])),
  });
  if (held.size > 0) return;
  client.removeQueries({ queryKey: getGetTaskOutputTypeCatalogQueryKey() });
  client.removeQueries({ queryKey: getGetTaskListAccessQueryKey() });
}
