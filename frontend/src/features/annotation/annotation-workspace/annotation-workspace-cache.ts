/**
 * What the annotation workspace keeps in memory (annotation-workspace-open
 * ui-design §資料來源; design D3, D7). The keys of its three reads, and every
 * way they are let go of: with the tab that holds them, when the role is gone,
 * when the reader's own share has changed, and item by item while he moves on.
 *
 * The keys are the workspace's own, not the generated ones: a generated key
 * holds every query parameter, so the frame's would change with the item and
 * be read again at every move. The frame and the left column are read once per
 * language; an item has no text that depends on it.
 */
import type { QueryClient, QueryKey } from "@tanstack/react-query";

import {
  ANNOTATION_WORKSPACE_PATH,
  readTaskAddress,
  type AnnotationRole,
  type AnnotationRunType,
  type TaskAddress,
} from "@/lib/annotation-address";

/** Marks every key of the workspace. */
const ROOT = "annotationWorkspace";

/** What the workspace's reads belong to. */
export interface WorkspaceScope {
  /** The task. */
  taskId: string;
  /** The acting role of the URL. */
  role: AnnotationRole;
  /** The annotation stage of the URL. */
  runType: AnnotationRunType;
}

/** The scope a workspace address names. */
export function scopeOf(address: Pick<TaskAddress, "taskId" | "role" | "runType">): WorkspaceScope {
  return { taskId: address.taskId, role: address.role, runType: address.runType };
}

function scopeKey({ taskId, role, runType }: WorkspaceScope) {
  return [ROOT, taskId, role, runType] as const;
}

/**
 * The frame's key. It never holds the item: moving on does not read it again.
 *
 * @param scope The task, the role and the stage.
 * @param language The interface language the answer is written in.
 */
export function frameKey(scope: WorkspaceScope, language: string) {
  return [...scopeKey(scope), "frame", language] as const;
}

/** The start of the key of every page of the left column in one language. */
export function queueKey(scope: WorkspaceScope, language: string) {
  return [...scopeKey(scope), "queue", language] as const;
}

/**
 * The key of one page of the left column.
 *
 * @param scope The task, the role and the stage.
 * @param language The interface language the summaries are written in.
 * @param offset How many rows are before this page.
 */
export function queuePageKey(scope: WorkspaceScope, language: string, offset: number) {
  return [...queueKey(scope, language), offset] as const;
}

/** The key of one item's content, read while it is the item in the address. */
export function itemKey(scope: WorkspaceScope, datasetItemId: string) {
  return [...scopeKey(scope), "item", datasetItemId] as const;
}

/**
 * The key of an item read before the reader gets there. It is only ever drawn
 * first: the item is read again under its own key, so what was read ahead is
 * never taken for what he may still read.
 */
export function aheadKey(scope: WorkspaceScope, datasetItemId: string) {
  return [...scopeKey(scope), "ahead", datasetItemId] as const;
}

/**
 * The key of the newest answer to the same frame or the same page in another
 * language. That answer stays on the screen after a change of language until
 * the new words are there.
 *
 * @param client The app's query cache.
 * @param key The key of the frame or of a page of the left column.
 * @returns The key; one that holds nothing when there is no such answer.
 */
export function otherLanguageKey(
  client: QueryClient,
  key: ReturnType<typeof frameKey> | ReturnType<typeof queuePageKey>,
): QueryKey {
  const page: unknown = key[6];
  const newest = client
    .getQueryCache()
    .findAll({ queryKey: key.slice(0, 5), predicate: ({ queryKey }) => queryKey[6] === page })
    .filter(({ state }) => state.data !== undefined)
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
    .at(0);
  return newest?.queryKey ?? key;
}

/**
 * Drops the reads no open workspace tab holds. A tab holds one task, in one
 * role and in the stage its address names now.
 *
 * @param client The app's query cache.
 * @param openUrls Path and query of every open workspace tab.
 */
export function releaseAnnotationWorkspaceCaches(
  client: QueryClient,
  openUrls: readonly string[],
): void {
  const held = new Set<string>();
  for (const url of openUrls) {
    const [path, query] = url.split("?");
    if (path !== ANNOTATION_WORKSPACE_PATH) continue;
    const address = readTaskAddress(new URLSearchParams(query));
    if (address !== null) held.add(JSON.stringify(scopeKey(scopeOf(address))));
  }
  client.removeQueries({
    queryKey: [ROOT],
    predicate: ({ queryKey }) => !held.has(JSON.stringify(queryKey.slice(0, 4))),
  });
}

/**
 * Drops everything that was read of a task in a role, once it may no longer be
 * read: both stages, every language, and the item read ahead. A read under way
 * is cancelled, so its answer cannot come back.
 *
 * @param client The app's query cache.
 * @param scope The task and the role; the stage does not matter.
 */
export function dropWorkspace(client: QueryClient, scope: WorkspaceScope): void {
  client.removeQueries({ queryKey: [ROOT, scope.taskId, scope.role] });
}

/** Drops every page of the left column, in every language: the reader's own share has changed. */
export function dropQueue(client: QueryClient, scope: WorkspaceScope): void {
  client.removeQueries({ queryKey: [...scopeKey(scope), "queue"] });
}

/**
 * Drops the items that are neither named nor on the screen, so the long texts
 * of hundreds of items do not stay in memory.
 *
 * @param client The app's query cache.
 * @param scope The task, the role and the stage.
 * @param datasetItemIds The items to keep: the current, the one before and the one read ahead.
 */
export function keepItems(
  client: QueryClient,
  scope: WorkspaceScope,
  datasetItemIds: readonly string[],
): void {
  const kept = new Set<unknown>(datasetItemIds);
  for (const part of ["item", "ahead"]) {
    client.removeQueries({
      queryKey: [...scopeKey(scope), part],
      type: "inactive",
      predicate: ({ queryKey }) => !kept.has(queryKey.at(-1)),
    });
  }
}
