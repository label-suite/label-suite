/**
 * The items of the run nobody has submitted yet, twenty at a time
 * (reviewer-list-summary ui-design §資料來源, §尚未送出的說明列). They are read
 * only when the summary counts any. When they cannot be read, the count on the
 * card stays; a page of another run is never put behind the ones before it.
 */
import { useInfiniteQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useCallback, useState } from "react";

import { getListUnsubmittedItemsQueryKey, listUnsubmittedItems } from "@/api/generated/label-suite";
import type {
  UnsubmittedItemData,
  UnsubmittedItemPageData,
} from "@/api/generated/label-suite.schemas";
import type { AnnotationRunType, TaskAddress } from "@/lib/annotation-address";

import { guardedRead } from "../../guarded-read";
import { failureOf } from "../../read-failure";
import { KEEP_UNTIL_TAB_CLOSES, type Read } from "../list-read";

/** The only role this read is for. */
const ROLE = "reviewer";

/** How many entries 「顯示更多」 adds. */
const PAGE_SIZE = 20;

/** What the card shows of these items. */
export type UnsubmittedItems =
  | {
      /** They are on their way. */
      kind: "reading";
    }
  | {
      /** They could not be read. */
      kind: "failed";
      /** Reads them again. */
      retry: () => void;
    }
  | {
      kind: "listed";
      /** The ones read so far, in the list's order. */
      items: readonly UnsubmittedItemData[];
      /** There are more of them. */
      hasMore: boolean;
      /** Some of them are being read, for the first time or again. */
      isReading: boolean;
      /** What reading the next ones failed with; null when it did not. */
      moreError: unknown;
      /** How often the list has begun anew at the first ones, for another round. */
      resets: number;
      /** Reads the next ones. */
      more: () => void;
    };

/** The read behind {@link UnsubmittedItems}. */
export interface UnsubmittedRead {
  /** The read as such, so that a refusal can be told. */
  read: Pick<Read<unknown>, "error" | "isError">;
  /** A request is out. */
  isFetching: boolean;
  /** The run of each page that was read. */
  runIds: readonly (string | null)[];
  /** Forgets all but the first page and reads that again. */
  restart: () => void;
  /** What the card shows. */
  shown: UnsubmittedItems;
}

/** What the cache holds: every page that was opened. */
type Pages = InfiniteData<UnsubmittedItemPageData>;

/** What each page is asked with, besides where it begins. */
function paramsOf(runType: AnnotationRunType) {
  return { runType, limit: PAGE_SIZE };
}

/** The pages before the first one of another run. */
function pagesOf(data: Pages | undefined, runId: string | null | undefined) {
  const pages = data?.pages ?? [];
  const other = pages.findIndex((page) => page.runId !== runId);
  return other === -1 ? pages : pages.slice(0, other);
}

/**
 * Reads the items nobody has submitted yet.
 *
 * @param address What the address says; it names no task while there is none.
 * @param runId The run of the summary; only items of that run are shown.
 * @param enabled There are such items, and the reader is a reviewer.
 */
export function useUnsubmittedItems(
  { taskId, runType }: Pick<TaskAddress, "taskId" | "runType">,
  runId: string | null | undefined,
  enabled: boolean,
): UnsubmittedRead {
  const client = useQueryClient();
  const read = useInfiniteQuery({
    queryKey: getListUnsubmittedItemsQueryKey(taskId, ROLE, paramsOf(runType)),
    queryFn: async ({ signal, pageParam }) => {
      const params = { ...paramsOf(runType), offset: pageParam };
      const answer = await guardedRead(client, signal, (guarded) =>
        listUnsubmittedItems(taskId, ROLE, params, undefined, guarded),
      );
      return answer.data;
    },
    initialPageParam: 0,
    getNextPageParam: ({ nextOffset }) => nextOffset,
    enabled,
    ...KEEP_UNTIL_TAB_CLOSES,
  });
  const { refetch, fetchNextPage, isFetching, isFetchNextPageError, error } = read;

  const [resets, setResets] = useState(0);
  const restart = useCallback(() => {
    if (!enabled) return;
    setResets((times) => times + 1);
    const queryKey = getListUnsubmittedItemsQueryKey(taskId, ROLE, paramsOf(runType));
    client.setQueryData<Pages>(queryKey, (data) =>
      data === undefined
        ? undefined
        : { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) },
    );
    void refetch();
  }, [client, enabled, taskId, runType, refetch]);

  const own = pagesOf(read.data, runId);
  const isWhole = own.length === read.data?.pages.length;
  const isUnread = read.isError && !isFetchNextPageError;
  const shown = (): UnsubmittedItems => {
    if (isUnread && !isFetching && failureOf(error) === "failed") {
      return { kind: "failed", retry: () => void refetch() };
    }
    if (isUnread || own.length === 0) return { kind: "reading" };
    return {
      kind: "listed",
      items: own.flatMap(({ items }) => items),
      hasMore: read.hasNextPage || !isWhole,
      // Pages of two runs are about to be read again.
      isReading: isFetching || !isWhole,
      moreError: isFetchNextPageError && failureOf(error) === "failed" ? error : null,
      resets,
      more: () => void fetchNextPage(),
    };
  };
  return {
    read,
    isFetching,
    runIds: enabled ? (read.data?.pages ?? []).map((page) => page.runId) : [],
    restart,
    shown: shown(),
  };
}
