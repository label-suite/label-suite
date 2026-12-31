/**
 * What a ruling changes in the lists that were read (leader-rulings ui-design
 * §資料來源). It goes through the cache and not through the page that sent it:
 * that one may be gone, and another one may show the list by now.
 */
import type { QueryClient } from "@tanstack/react-query";

import type { LeaderRulingPageData } from "@/api/generated/label-suite.schemas";

import { dropAnnotationListReads } from "../annotation-list/annotation-list-cache";
import { leaderKey, unitReadKey, type LeaderScope } from "./leader-reads";

/** Reads both blocks again, where a page shows them. */
export function rereadBlocks(client: QueryClient, scope: LeaderScope): void {
  for (const block of ["rulings", "pool"])
    void client.refetchQueries({ queryKey: leaderKey(scope, block), type: "active" });
}

/** Reads a unit again, and the list, which says of it whether he can open it. */
export function rereadUnit(client: QueryClient, scope: LeaderScope, unitId: string): void {
  void client.refetchQueries({ queryKey: unitReadKey(scope, unitId), type: "active" });
  void client.refetchQueries({ queryKey: leaderKey(scope, "rulings"), type: "active" });
}

/** The page without the unit; a page that never had it stays as it is. */
function without(page: LeaderRulingPageData, unitId: string): LeaderRulingPageData {
  const row = page.items.find((each) => each.unitId === unitId);
  if (row === undefined) return page;
  const total = page.total - 1;
  return {
    ...page,
    items: page.items.filter((each) => each !== row),
    ...{ total, totalPages: Math.ceil(total / page.limit) },
    itemCount: page.itemCount - row.itemCount,
  };
}

/**
 * Takes a unit out of the list at once, in every language. What is being read may
 * be older than the ruling, so it is given up; {@link rereadBlocks} reads it again.
 */
export async function dropFromList(
  client: QueryClient,
  scope: LeaderScope,
  unitId: string,
): Promise<void> {
  const queryKey = leaderKey(scope, "rulings");
  // Giving up puts back what was there before the read began, so it comes first.
  await client.cancelQueries({ queryKey });
  client.setQueriesData<LeaderRulingPageData>({ queryKey }, (page) =>
    page === undefined ? undefined : without(page, unitId),
  );
  // The unit may be settled now, and a reviewer's list of the task says so.
  dropAnnotationListReads(client, scope.taskId);
}
