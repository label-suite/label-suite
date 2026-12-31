/**
 * The reviewer's rows (reviewer-list-rows ui-design §資料來源). The rules are
 * the annotator's list's: read again on every mount, kept until the tab closes,
 * and only another page or condition of the same list keeps its rows on screen.
 * The language counts as another list here, for the rows hold names and words
 * in it.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";

import { getListReviewUnitsQueryKey, listReviewUnits } from "@/api/generated/label-suite";
import type {
  ListReviewUnitsParams,
  ReviewListUnitData,
  ReviewUnitPageData,
} from "@/api/generated/label-suite.schemas";
import { reviewStateFilter, type TaskAddress } from "@/lib/annotation-address";
import { deviceTimeZone } from "@/lib/date";
import { useKeepsOldRows } from "@/lib/use-keeps-old-rows";
import { toApiRange, type PageParams } from "@/lib/use-page-params";

import { guardedRead } from "../../guarded-read";
import { useDeferredResults } from "./use-deferred-results";
import { KEEP_UNTIL_TAB_CLOSES, areaOf, isPastEnd, runTypeOf, type ListRead } from "../list-read";

/** The only role this read is for. */
const ROLE = "reviewer";

/** An answer of the list, with a number of its own: what is read for its rows afterwards belongs to it. */
interface ReviewListAnswer {
  /** Grows with every answer. */
  serial: number;
  /** The page. */
  page: ReviewUnitPageData;
}

let answers = 0;

/** The rows while there is no answer; one value, so that nothing seems to change. */
const NO_UNITS: readonly ReviewListUnitData[] = [];

/** Two reads are of the same list when the task (in the url), the stage and the language are the same. */
function sameList(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a[0] === b[0] && runTypeOf(a) === runTypeOf(b) && languageOf(a) === languageOf(b);
}

/** The language a read was asked in: the last part of its key. */
function languageOf(key: readonly unknown[]): unknown {
  const last = key.at(-1);
  return typeof last === "object" && last !== null && "language" in last
    ? last.language
    : undefined;
}

/** What the list asks the platform for; the search goes with the zone its times are compared in. */
function unitParamsOf(address: TaskAddress, pages: PageParams): ListReviewUnitsParams {
  const { q } = address.view;
  const state = reviewStateFilter(address);
  return {
    runType: address.runType,
    ...(state === undefined ? {} : { state }),
    ...(q === "" ? {} : { search: q, timeZone: deviceTimeZone() }),
    ...toApiRange(pages),
  };
}

/** The run of the rows; rows that failed to be read again are not drawn, so they are of none. */
function runIdOf(read: { data: ReviewListAnswer | undefined; isError: boolean }) {
  return read.isError ? undefined : read.data?.page.runId;
}

/**
 * Reads the reviewer's list.
 *
 * @param address What the address says; it names no task while there is none.
 * @param pages The page and the page size.
 * @param enabled The address is tidy, names a task and is a reviewer's.
 */
export function useReviewList(address: TaskAddress, pages: PageParams, enabled: boolean): ListRead {
  const client = useQueryClient();
  const { i18n } = useTranslation("annotationList");
  const { taskId } = address;
  const params = unitParamsOf(address, pages);
  const queryKey = [
    ...getListReviewUnitsQueryKey(taskId, ROLE, params),
    { language: i18n.language },
  ];
  const read = useQuery<ReviewListAnswer>({
    queryKey,
    queryFn: async ({ signal }) => {
      const answer = await guardedRead(client, signal, (guarded) =>
        listReviewUnits(taskId, ROLE, params, undefined, guarded),
      );
      answers += 1;
      return { serial: answers, page: answer.data };
    },
    enabled,
    ...KEEP_UNTIL_TAB_CLOSES,
    placeholderData: (previous, previousQuery) =>
      previousQuery !== undefined && sameList(previousQuery.queryKey, queryKey)
        ? previous
        : undefined,
  });

  const page = read.data?.page;
  const rowCount = page?.items.length ?? 0;
  const { isPlaceholderData, isError, refetch } = read;
  const keepsOldRows = useKeepsOldRows({ isPlaceholderData, isError, rowCount });
  const reread = useCallback(() => void refetch(), [refetch]);
  const { units, isFailed, denial } = useDeferredResults({
    taskId,
    runType: address.runType,
    serial: read.data?.serial ?? 0,
    units: page?.items ?? NO_UNITS,
    isSettled: enabled && !read.isFetching && !isPlaceholderData && !isError,
    conditions: JSON.stringify(queryKey),
    reread,
  });
  return {
    error: denial ?? read.error,
    isError: isError || denial !== null,
    isFetching: read.isFetching,
    refetch: reread,
    isPastEnd: isPastEnd(read, rowCount, page?.total ?? 0),
    runId: runIdOf(read),
    area: () => {
      // A part that could not be read is a failure of the list, never an answer that is not there.
      if (isFailed) return { kind: "error", retry: reread, retrying: read.isFetching };
      return areaOf({
        read,
        page,
        rows: () => ({ units }),
        rowCount,
        // `unitCount` does not look at the conditions.
        isFiltered: ({ unitCount }) => unitCount > 0,
        keepsOldRows,
        address,
      });
    },
  };
}
