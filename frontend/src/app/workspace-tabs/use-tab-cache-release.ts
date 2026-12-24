/**
 * Ends cached reads with the workspace tabs that hold them. A page whose reads
 * live "until the tab closes" keeps them with no time limit and adds a release
 * here; every change of the open tabs (a close, close all, or a tab's address
 * changing) hands each release the open tabs' URLs, and the release drops the
 * reads no open tab still holds. The tab rules in features/app-shell know no
 * page; this app-layer file is where the two meet (frontend-agent-rules F1).
 */
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import {
  releaseAnnotationListCaches,
  releaseAnnotationWorkspaceCaches,
} from "@/features/annotation";
import { getWorkspaceTabsSnapshot, subscribeWorkspaceTabs } from "@/features/app-shell";
import { releaseTaskListCaches } from "@/features/task-management";

/** Drops the reads of one page kind that no open tab, given by URL, still holds. */
type CacheRelease = (client: QueryClient, openUrls: readonly string[]) => void;

/** The pages whose reads live until their tab closes (task-list ui-design §讀取設定與快取; annotation-list-shell and annotation-workspace-open ui-design §資料來源). */
const RELEASES: readonly CacheRelease[] = [
  releaseTaskListCaches,
  releaseAnnotationListCaches,
  releaseAnnotationWorkspaceCaches,
];

/** Runs every release whenever the set of open tab URLs changes. */
export function useTabCacheRelease(): void {
  const client = useQueryClient();

  useEffect(() => {
    let last = "";
    return subscribeWorkspaceTabs(() => {
      const urls = getWorkspaceTabsSnapshot().state.tabs.map((tab) => tab.url);
      const signature = [...urls].sort().join("\n");
      if (signature === last) return;
      last = signature;
      for (const release of RELEASES) release(client, urls);
    });
  }, [client]);
}
