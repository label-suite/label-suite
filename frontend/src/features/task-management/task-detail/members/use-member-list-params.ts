/**
 * The member list's page, page size and order in the URL (task-members-settings design
 * D12; ui-design §網址狀態; spec task-members 「成員清單的頁碼記在網址的 mm_page
 * 與 mm_limit」): `mm_page` and `mm_limit` through the shared page parameters'
 * prefix option, which replaces an invalid value away as soon as the tab is
 * drawn and replaces the history entry on every write; a page past the last
 * one is replaced away once the list's total is known (S71). `mm_sort` is the
 * order, `<column>.<direction>` (member-list-sorting design D5): tidied and
 * written with the page, the default left out, and another order starts at the
 * first page. Other parameters stay. Only member management mounts this hook, so other tabs keep any `mm_*`.
 */
import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";

import { readSort, writeSort, type ListSort } from "@/lib/list-sort";
import { usePageParams, type PageParamsControl } from "@/lib/use-page-params";

/** The URL prefix of the member list's parameters. */
export const MEMBER_LIST_PREFIX = "mm_";

const SORT_KEY = `${MEMBER_LIST_PREFIX}sort`;

/** The columns the list can be sorted by, as the URL and the API name them. */
const SORT_COLUMNS = ["name", "review_load", "joined_at", "last_active"] as const;

/** The list's own order: who joined first comes first. */
export const DEFAULT_SORT: ListSort = { column: "joined_at", direction: "asc" };

function readMemberSort(search: URLSearchParams): ListSort {
  return readSort(search.get(SORT_KEY), SORT_COLUMNS, DEFAULT_SORT);
}

/** The query `base` with the order `sort`; the default is left out. */
function withSort(base: URLSearchParams, sort: ListSort): URLSearchParams {
  const search = new URLSearchParams(base);
  const value = writeSort(sort, DEFAULT_SORT);
  if (value === null) search.delete(SORT_KEY);
  else if (search.get(SORT_KEY) !== value || search.getAll(SORT_KEY).length > 1)
    search.set(SORT_KEY, value);
  return search;
}

/** The rule that only tidies: the order as the URL holds it. */
function tidySort(search: URLSearchParams): URLSearchParams {
  return withSort(search, readMemberSort(search));
}

/** The page parameters, the order, and the way to fit the page to the list's total. */
export interface MemberListParams extends PageParamsControl {
  /** How the list is sorted. */
  sort: ListSort;
  /** Sets the order and goes back to the first page; keeps the page size. */
  setSort: (sort: ListSort) => void;
  /** Replaces `mm_page` away when the list of `total` rows has no such page. */
  fitTotal: (total: number) => void;
}

/** Reads and writes `mm_page`, `mm_limit` and `mm_sort`, tidying invalid values away. */
export function useMemberListParams(): MemberListParams {
  const control = usePageParams({ prefix: MEMBER_LIST_PREFIX, tidyOwn: tidySort });
  const { params, setPage, update } = control;
  // Read only: the shared hook makes every write.
  const [search] = useSearchParams();
  const sort = useMemo(() => readMemberSort(search), [search]);

  const setSort = useCallback(
    (next: ListSort) => {
      update((current) => withSort(current, next), { page: 1 });
    },
    [update],
  );

  const fitTotal = useCallback(
    (total: number) => {
      const pages = Math.max(1, Math.ceil(total / params.limit));
      if (params.page > pages) setPage(1);
    },
    [params.page, params.limit, setPage],
  );

  return { ...control, sort, setSort, fitTotal };
}
