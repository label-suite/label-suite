/**
 * What the annotation workspace keeps in memory (annotation-workspace-open
 * ui-design §資料來源; design D3, D7). The keys of its reads, and every
 * way they are let go of: with the tab that holds them, when the role is gone,
 * when the reader's own share has changed, and item by item while he moves on.
 *
 * The keys are the workspace's own, not the generated ones: a generated key
 * holds every query parameter, so the frame's would change with the item and
 * be read again at every move. The frame and the left column are read once per
 * language; an item has no text that depends on it.
 */
import type { QueryClient, QueryFilters, QueryKey } from "@tanstack/react-query";

import type { ApiResponse } from "@/api/mutator";
import type {
  AnnotationWorkspaceItemContentData,
  AnnotationWorkspaceItemDataPageResponse,
} from "@/api/generated/label-suite.schemas";
import {
  ANNOTATION_WORKSPACE_PATH,
  readTaskAddress,
  readWorkspaceRole,
  type AnnotationRunType,
  type TaskAddress,
  type WorkspaceRole,
} from "@/lib/annotation-address";

import { roundOf, type FrameAnswer } from "./workspace-rules";

/** Marks every key of the workspace. */
const ROOT = "annotationWorkspace";

/** What the workspace's reads belong to. */
export interface WorkspaceScope {
  /** The task. */
  taskId: string;
  /** The acting role of the URL. */
  role: WorkspaceRole;
  /** The annotation stage of the URL. */
  runType: AnnotationRunType;
}

/** The scope a workspace address names. */
export function scopeOf(
  address: Pick<TaskAddress, "taskId" | "runType"> & Pick<WorkspaceScope, "role">,
): WorkspaceScope {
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

/** The key of one review unit's content, read while it is the unit in the address. */
export function unitKey(scope: WorkspaceScope, unitId: string) {
  return [...scopeKey(scope), "unit", unitId] as const;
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
 * The key of one file of the instructions. A version never changes, so what was
 * read of it stays good.
 *
 * @param scope The task, the role and the stage.
 * @param guidelineId The version the file was opened from.
 * @param place Its place among the files; with its group where there are two.
 */
export function guidelineFileKey(
  scope: WorkspaceScope,
  guidelineId: string,
  place: number | string,
) {
  return [...scopeKey(scope), "file", guidelineId, place] as const;
}

/** Drops the files of every other version that nothing shows any more. */
export function keepGuidelineFiles(
  client: QueryClient,
  scope: WorkspaceScope,
  guidelineId: string,
): void {
  client.removeQueries({
    queryKey: [...scopeKey(scope), "file"],
    type: "inactive",
    predicate: ({ queryKey }) => queryKey[5] !== guidelineId,
  });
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
    const search = new URLSearchParams(query);
    const address = readTaskAddress(search);
    if (address === null) continue;
    const role = readWorkspaceRole(search);
    held.add(JSON.stringify(scopeKey(scopeOf({ ...address, role }))));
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

/**
 * Remembers that he confirmed a version of the instructions, in every frame that
 * is kept: each stage and each language. A frame being read may have been
 * answered before the confirmation, so it is given up and read again.
 *
 * @param client The app's query cache.
 * @param scope The task and the role; the stage does not matter.
 * @param guidelineId The version he confirmed.
 */
export async function confirmGuidelines(
  client: QueryClient,
  { taskId, role }: WorkspaceScope,
  guidelineId: string,
): Promise<void> {
  const frames: QueryFilters = {
    queryKey: [ROOT, taskId, role],
    predicate: ({ queryKey }) => queryKey[4] === "frame",
  };
  const beingRead = client
    .getQueryCache()
    .findAll({ ...frames, fetchStatus: "fetching" })
    .map(({ queryKey }) => queryKey);
  await client.cancelQueries(frames);
  client.setQueriesData<FrameAnswer>(frames, (answered) =>
    answered?.frame.guidelineId === guidelineId
      ? { ...answered, frame: { ...answered.frame, guidelineConfirmationRequired: false } }
      : undefined,
  );
  for (const queryKey of beingRead) {
    void client.refetchQueries({ queryKey, exact: true, type: "active" });
  }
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

/** One item as it was read or, after a write, as it is stored. */
export interface ItemReading extends Pick<
  ApiResponse<{ data: AnnotationWorkspaceItemContentData }>,
  "data" | "meta"
> {
  /** When the platform's answer came, as `performance.now()` gives it. */
  receivedAt: number;
}

/** What was read of an item last; `reading` itself when the item is not kept any more. */
export function newestReading(
  client: QueryClient,
  scope: WorkspaceScope,
  reading: ItemReading,
): ItemReading {
  const key = itemKey(scope, reading.data.datasetItemId);
  return client.getQueryData<ItemReading>(key) ?? reading;
}

/** What a write changed, for the reads that show it. */
export interface Written {
  /** The item with the answer that is stored now. */
  item: ItemReading;
  /** It was not submitted before and is now, so his progress goes on by one. */
  isFirstSubmission: boolean;
  /** When he pressed; a frame that came later may count it already. */
  pressedAt?: number;
}

/** What is read of an item by now, and whether that is being read again; null when it is not kept. */
export function itemNow(
  client: QueryClient,
  scope: WorkspaceScope,
  datasetItemId: string,
): { reading: ItemReading | undefined; isReading: boolean } | null {
  const state = client.getQueryState<ItemReading>(itemKey(scope, datasetItemId));
  if (state === undefined) return null;
  return { reading: state.data, isReading: state.fetchStatus !== "idle" };
}

/**
 * Reads an item and the left column again where a page shows them: what they are
 * by now is not known. What is being read may be older than the write and is given
 * up; a copy that stands in for the item stays until then.
 */
export async function rereadItem(
  client: QueryClient,
  scope: WorkspaceScope,
  datasetItemId: string,
): Promise<void> {
  const keys = [itemKey(scope, datasetItemId), [...scopeKey(scope), "queue"]];
  await Promise.all(keys.map((queryKey) => client.cancelQueries({ queryKey })));
  for (const queryKey of keys) void client.invalidateQueries({ queryKey });
}

/**
 * Puts what is stored now in the place of what was read of an item. A read
 * under way may have been answered before the write, so it is given up; so is
 * the copy that was read ahead. An item that is not kept any more stays away.
 *
 * @param client The app's query cache.
 * @param scope The task, the role and the stage.
 * @param item The item as it is now.
 * @param settle Runs in the same turn as the change, so both are drawn together.
 */
export async function putItem(
  client: QueryClient,
  scope: WorkspaceScope,
  item: ItemReading,
  settle?: () => void,
): Promise<void> {
  const { datasetItemId } = item.data;
  const queryKey = itemKey(scope, datasetItemId);
  await client.cancelQueries({ queryKey, exact: true });
  client.removeQueries({ queryKey: aheadKey(scope, datasetItemId), exact: true });
  settle?.();
  if (client.getQueryState(queryKey) !== undefined) client.setQueryData(queryKey, item);
}

/** Shows what became of an item in its row, in every language. */
function showInQueue(client: QueryClient, scope: WorkspaceScope, { data }: ItemReading): void {
  const { datasetItemId, answer } = data;
  const queue = [...scopeKey(scope), "queue"];
  client.setQueriesData<ApiResponse<AnnotationWorkspaceItemDataPageResponse>>(
    { queryKey: queue },
    (page) => {
      if (page === undefined) return undefined;
      const items = page.data.items.map((row) =>
        row.datasetItemId === datasetItemId ? { ...row, status: answer.status } : row,
      );
      return { ...page, data: { ...page.data, items } };
    },
  );
  void client.invalidateQueries({
    queryKey: queue,
    predicate: ({ state }) => state.fetchStatus === "fetching",
  });
}

/**
 * Shows a write at once in the item, in the left column and in the progress, in
 * every language. A page of the left column that is being read is read again,
 * for its answer may be older than the write. So may the frame's, which would
 * take the progress back: it is given up, and always read again by who calls this.
 *
 * @param client The app's query cache.
 * @param scope The task, the role and the stage.
 * @param written What the write changed.
 */
export async function showWritten(
  client: QueryClient,
  scope: WorkspaceScope,
  { item, isFirstSubmission, pressedAt = Number.POSITIVE_INFINITY }: Written,
): Promise<void> {
  const frames = [...scopeKey(scope), "frame"];
  // Giving up puts back what was there before the read began, so it comes first.
  if (isFirstSubmission) await client.cancelQueries({ queryKey: frames });
  await putItem(client, scope, item, () => {
    showInQueue(client, scope, item);
    if (!isFirstSubmission) return;
    for (const { queryKey, state } of client.getQueryCache().findAll({ queryKey: frames })) {
      const answered = state.data as FrameAnswer | undefined;
      const updatedAt = state.dataUpdatedAt;
      if (answered === undefined || updatedAt > pressedAt) continue;
      const { frame } = answered;
      if (roundOf(frame) !== roundOf(item.data)) continue;
      const submittedCount = Math.min(frame.submittedCount + 1, frame.itemCount);
      const counted: FrameAnswer = { ...answered, frame: { ...frame, submittedCount } };
      client.setQueryData(queryKey, counted, { updatedAt });
    }
  });
}

/** Forgets what was read of an item, so that the page waits for what it is now. */
export async function startItemOver(
  client: QueryClient,
  scope: WorkspaceScope,
  datasetItemId: string,
): Promise<void> {
  client.removeQueries({ queryKey: aheadKey(scope, datasetItemId), exact: true });
  await client.resetQueries({ queryKey: itemKey(scope, datasetItemId), exact: true });
}
