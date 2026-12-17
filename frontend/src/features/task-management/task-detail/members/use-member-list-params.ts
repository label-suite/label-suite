/**
 * The member list's page and page size in the URL (task-members-settings design
 * D12; ui-design §網址狀態; spec task-members 「成員清單的頁碼記在網址的 mm_page
 * 與 mm_limit」): `mm_page` and `mm_limit` through the shared page parameters'
 * prefix option, every write replacing the history entry. An invalid value is
 * replaced away as soon as the tab is drawn; a page past the last one is
 * replaced away once the list's total is known (S71). Other parameters stay.
 * Only member management mounts this hook, so other tabs keep any `mm_*`.
 */
import { useCallback, useEffect } from "react";
import { useSearchParams } from "react-router";

import {
  readPageParams,
  usePageParams,
  writePageParams,
  type PageParamsControl,
} from "@/lib/use-page-params";

/** The URL prefix of the member list's parameters. */
export const MEMBER_LIST_PREFIX = "mm_";

/** The page parameters and the way to fit them to the list's total. */
export interface MemberListParams extends PageParamsControl {
  /** Replaces `mm_page` away when the list of `total` rows has no such page. */
  fitTotal: (total: number) => void;
}

/** Reads and writes `mm_page` and `mm_limit`, tidying invalid values away. */
export function useMemberListParams(): MemberListParams {
  const control = usePageParams({ prefix: MEMBER_LIST_PREFIX });
  const [search, setSearch] = useSearchParams();
  const { params, setPage } = control;

  const raw = search.toString();
  useEffect(() => {
    const current = new URLSearchParams(raw);
    const tidy = writePageParams(
      current,
      readPageParams(current, MEMBER_LIST_PREFIX),
      MEMBER_LIST_PREFIX,
    );
    if (tidy.toString() !== current.toString()) setSearch(tidy, { replace: true });
  }, [raw, setSearch]);

  const fitTotal = useCallback(
    (total: number) => {
      const pages = Math.max(1, Math.ceil(total / params.limit));
      if (params.page > pages) setPage(1);
    },
    [params.page, params.limit, setPage],
  );

  return { ...control, fitTotal };
}
