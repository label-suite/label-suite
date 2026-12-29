/**
 * The annotator's rows (annotation-list-shell ui-design §資料來源). Another
 * page of the same task and stage keeps its rows on screen; no other read does.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import {
  getListAnnotationItemsQueryKey,
  listAnnotationItems,
  useListAnnotationItems,
} from "@/api/generated/label-suite";
import type { ListAnnotationItemsParams } from "@/api/generated/label-suite.schemas";
import { annotatorStatusFilter, type TaskAddress } from "@/lib/annotation-address";
import { deviceTimeZone } from "@/lib/date";
import { useKeepsOldRows } from "@/lib/use-keeps-old-rows";
import { toApiRange, type PageParams } from "@/lib/use-page-params";

import { guardedRead } from "../guarded-read";
import { KEEP_UNTIL_TAB_CLOSES, areaOf, isPastEnd, runTypeOf, type ListRead } from "./list-read";

/** The only role this read is for. */
const ROLE = "annotator";

/** Two list reads are of the same list when the task and role (the url) and the stage are the same. */
function sameList(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a[0] === b[0] && runTypeOf(a) === runTypeOf(b);
}

/**
 * What the list asks the platform for. The search and the zone its times are
 * compared in go together.
 */
function itemParamsOf(address: TaskAddress, pages: PageParams): ListAnnotationItemsParams {
  const { q } = address.view;
  const status = annotatorStatusFilter(address);
  return {
    runType: address.runType,
    ...(status === undefined ? {} : { status }),
    ...(q === "" ? {} : { search: q, timeZone: deviceTimeZone() }),
    ...toApiRange(pages),
  };
}

/**
 * Reads the annotator's list.
 *
 * @param address What the address says; it names no task while there is none.
 * @param pages The page and the page size.
 * @param enabled The address is tidy, names a task and is an annotator's.
 */
export function useItemList(address: TaskAddress, pages: PageParams, enabled: boolean): ListRead {
  const client = useQueryClient();
  const { i18n } = useTranslation("annotationList");
  const { taskId } = address;
  const params = itemParamsOf(address, pages);
  // The answer is in the interface language, so the key holds it, last (annotation-list-cache reads the first two).
  const queryKey = [
    ...getListAnnotationItemsQueryKey(taskId, ROLE, params),
    { language: i18n.language },
  ];
  const read = useListAnnotationItems(taskId, ROLE, params, {
    query: {
      queryKey,
      queryFn: ({ signal }) =>
        guardedRead(client, signal, (guarded) =>
          listAnnotationItems(taskId, ROLE, params, undefined, guarded),
        ),
      enabled,
      ...KEEP_UNTIL_TAB_CLOSES,
      placeholderData: (previous, previousQuery) =>
        previousQuery !== undefined && sameList(previousQuery.queryKey, queryKey)
          ? previous
          : undefined,
    },
  });

  const page = read.data?.data;
  const rowCount = page?.items.length ?? 0;
  const { isPlaceholderData, isError } = read;
  const keepsOldRows = useKeepsOldRows({ isPlaceholderData, isError, rowCount });
  return {
    error: read.error,
    isError,
    isFetching: read.isFetching,
    refetch: () => void read.refetch(),
    isPastEnd: isPastEnd(read, rowCount, page?.total ?? 0),
    area: (task) =>
      areaOf({
        read,
        page,
        rows: ({ items }) => ({ items }),
        rowCount,
        // A filter only explains an empty list when the annotator has items at all.
        isFiltered: () => (task.itemCount ?? 0) > 0,
        keepsOldRows,
        address,
      }),
  };
}
