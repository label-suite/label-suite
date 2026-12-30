/**
 * The workspace's three reads (annotation-workspace-open ui-design §資料來源):
 * the frame, the left column page by page, and one item. Each follows the
 * session it started under (guarded-read), stays cached until the tab closes,
 * and is read again when the page mounts, so a switch back to the tab draws
 * the last answer first. A read that nothing shows any more is cancelled.
 */
import { useQueries, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import {
  getAnnotationWorkspace,
  getAnnotationWorkspaceItem,
  getListAnnotationWorkspaceItemsQueryOptions,
  listAnnotationWorkspaceItems,
} from "@/api/generated/label-suite";

import { guardedRead } from "../guarded-read";
import {
  aheadKey,
  frameKey,
  itemKey,
  otherLanguageKey,
  queueKey,
  queuePageKey,
  type ItemReading,
  type WorkspaceScope,
} from "./annotation-workspace-cache";
import { PAGE_SIZE, roundOf, type FrameAnswer } from "./workspace-rules";

/** The only role these reads take; the hook asks for nothing in another one. */
const ROLE = "annotator";

/** The reads stay until the tab closes, and every mount reads them again. */
export const READ_ON_MOUNT = {
  staleTime: 0,
  refetchOnMount: "always",
  gcTime: Number.POSITIVE_INFINITY,
} as const;

/** What a read of one page gives. */
type PageAnswer = Awaited<ReturnType<typeof listAnnotationWorkspaceItems>>;

let answers = 0;

/** What a read of the workspace says of itself. */
interface Reading<Data> {
  data: Data | undefined;
  error: unknown;
  isError: boolean;
  isFetching: boolean;
  isPlaceholderData: boolean;
  dataUpdatedAt: number;
  refetch: () => Promise<unknown>;
}

/**
 * The read, which keeps the copy that stood in for it when it fails
 * (annotation-answering design D12): the query library drops that copy with
 * the error, and what the annotator is answering would go with it. The read
 * still says that it failed. The copy comes out of the cache, so one that had
 * to go with the role is not there any more.
 */
export function keepingStandIn<Data>(
  read: Reading<Data>,
  standIn: () => Data | undefined,
): Reading<Data> {
  const { data, error, isError, isFetching, isPlaceholderData, dataUpdatedAt, refetch } = read;
  const kept = isError && data === undefined ? standIn() : undefined;
  return {
    data: data ?? kept,
    error,
    isError,
    isFetching,
    isPlaceholderData: isPlaceholderData || kept !== undefined,
    dataUpdatedAt,
    refetch,
  };
}

/** What every read needs to know. */
export interface ReadOptions {
  /** The task, the role and the stage. */
  scope: WorkspaceScope;
  /** The interface language. */
  language: string;
  /** Whether anything may be read. */
  enabled: boolean;
}

/**
 * The frame. It is asked about the item of the address at the moment the
 * request is sent, and the answer remembers which one that was.
 *
 * @param options The scope, the language and whether to read.
 * @param sampleNow Gives the item of the address now.
 */
export function useFrameRead({ scope, language, enabled }: ReadOptions, sampleNow: () => string) {
  const client = useQueryClient();
  const queryKey = frameKey(scope, language);
  const standIn = () => client.getQueryData<FrameAnswer>(otherLanguageKey(client, queryKey));
  const read = useQuery<FrameAnswer>({
    queryKey,
    queryFn: async ({ signal }) => {
      const asked = sampleNow();
      const { data } = await guardedRead(client, signal, (guarded) =>
        getAnnotationWorkspace(
          scope.taskId,
          ROLE,
          { runType: scope.runType, datasetItemId: asked },
          undefined,
          guarded,
        ),
      );
      answers += 1;
      return { serial: answers, asked, frame: data };
    },
    enabled,
    ...READ_ON_MOUNT,
    placeholderData: standIn,
  });
  return keepingStandIn(read, standIn);
}

/** The newest frame in the cache, in any language, so what is already there is not taken for news. */
export function cachedSerial(client: QueryClient, scope: WorkspaceScope): number {
  const cached = client.getQueriesData<FrameAnswer>({ queryKey: frameKey(scope, "").slice(0, -1) });
  return Math.max(0, ...cached.map(([, answer]) => answer?.serial ?? 0));
}

/** The round of the newest frame in the cache, in any language; null when there is none. */
export function cachedRound(client: QueryClient, scope: WorkspaceScope): string | null {
  const newest = client
    .getQueriesData<FrameAnswer>({ queryKey: frameKey(scope, "").slice(0, -1) })
    .flatMap(([, answer]) => answer ?? [])
    .sort((a, b) => b.serial - a.serial)
    .at(0);
  return newest === undefined ? null : roundOf(newest.frame);
}

/** The pages of the left column that are on the screen, one read each. */
export function useQueueReads({ scope, language, enabled }: ReadOptions, pages: readonly number[]) {
  const client = useQueryClient();
  return useQueries({
    queries: pages.map((page) => {
      const offset = page * PAGE_SIZE;
      const params = { runType: scope.runType, limit: PAGE_SIZE, offset };
      const queryKey = queuePageKey(scope, language, offset);
      return getListAnnotationWorkspaceItemsQueryOptions(scope.taskId, ROLE, params, {
        query: {
          queryKey,
          queryFn: ({ signal }) =>
            guardedRead(client, signal, (guarded) =>
              listAnnotationWorkspaceItems(scope.taskId, ROLE, params, undefined, guarded),
            ),
          enabled,
          ...READ_ON_MOUNT,
          placeholderData: () =>
            client.getQueryData<PageAnswer>(otherLanguageKey(client, queryKey)),
        },
      });
    }),
  });
}

/** The loaded page an item is on, from 0; null when it is on none. */
export function cachedPageOf(
  client: QueryClient,
  scope: WorkspaceScope,
  language: string,
  sample: string,
): number | null {
  for (const [, answer] of client.getQueriesData<PageAnswer>({
    queryKey: queueKey(scope, language),
  })) {
    if (answer?.data.items.some(({ datasetItemId }) => datasetItemId === sample) === true) {
      return answer.data.offset / PAGE_SIZE;
    }
  }
  return null;
}

/** Sends the read of one item, and notes when its answer came. */
export async function readItem(
  client: QueryClient,
  scope: WorkspaceScope,
  id: string,
  signal: AbortSignal,
): Promise<ItemReading> {
  const { data, meta } = await guardedRead(client, signal, (guarded) =>
    getAnnotationWorkspaceItem(
      scope.taskId,
      ROLE,
      id,
      { runType: scope.runType },
      undefined,
      guarded,
    ),
  );
  return { data, meta, receivedAt: performance.now() };
}

/** The item of the address. What was read ahead is drawn first and read again all the same. */
export function useItemRead({ scope, enabled }: ReadOptions, sample: string) {
  const client = useQueryClient();
  const standIn = () => client.getQueryData<ItemReading>(aheadKey(scope, sample));
  const read = useQuery<ItemReading>({
    queryKey: itemKey(scope, sample),
    queryFn: ({ signal }) => readItem(client, scope, sample, signal),
    enabled,
    ...READ_ON_MOUNT,
    placeholderData: standIn,
  });
  return {
    ...keepingStandIn(read, standIn),
    isFetchedAfterMount: read.isFetchedAfterMount,
  };
}

/**
 * Reads an item before the reader gets there. Whatever goes wrong only drops
 * this copy: the page does not move and nobody is told.
 */
export function readAhead(client: QueryClient, scope: WorkspaceScope, id: string): void {
  const queryKey = aheadKey(scope, id);
  if (client.getQueryState(queryKey) !== undefined) return;
  if (client.getQueryData(itemKey(scope, id)) !== undefined) return;
  client
    .query({
      queryKey,
      queryFn: ({ signal }) => readItem(client, scope, id, signal),
      gcTime: Number.POSITIVE_INFINITY,
    })
    .catch(() => {
      client.removeQueries({ queryKey, exact: true });
    });
}
