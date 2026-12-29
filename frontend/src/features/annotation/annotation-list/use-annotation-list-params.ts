/**
 * What the annotation list's address says and the ways to change it
 * (annotation-list-shell ui-design §網址參數, design D7; annotator-list-view
 * ui-design §篩選列). The reading and the tidy form come from
 * `lib/annotation-address`; `limit` and `page` go through the shared
 * `lib/use-page-params`, and the search box is `lib/use-keyword-box`: its text
 * is written after a pause, and every other change takes it along.
 */
import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";

import {
  SEARCH_MAX_LENGTH,
  annotatorStatusFilter,
  readListAddress,
  reviewStateFilter,
  rewriteListOwn,
  tidyListOwn,
  tidyListOwnForWrite,
  type AnnotatorStatus,
  type ListAddress,
  type ListView,
  type ReviewState,
} from "@/lib/annotation-address";
import { useKeywordBox, type KeywordBox } from "@/lib/use-keyword-box";
import {
  usePageParams,
  type PageParams,
  type PageParamsControl,
  type PageSize,
} from "@/lib/use-page-params";

/** The page part: the page, the page size and the ways to change them. */
export type ListPageControl = Pick<PageParamsControl, "params" | "setPage" | "setLimit">;

/** The address of one annotation list, its search box and the ways to change them. */
export interface AnnotationListParams extends Pick<
  KeywordBox,
  "text" | "setText" | "composition" | "keyword"
> {
  /** What the address says, after the rules of each parameter. */
  address: ListAddress;
  /** The page and the page size; every change drops the notice. */
  page: ListPageControl;
  /** The address is in its tidy form, so a read may start. */
  ready: boolean;
  /** The acting role's applied status, or null for every status. */
  status: AnnotatorStatus | ReviewState | null;
  /** Applies one of the acting role's statuses and goes back to the first page. */
  setStatus: (status: AnnotatorStatus | ReviewState | null) => void;
  /** 「清除篩選」 shows: a status is applied, or the box holds more than blanks. */
  showClear: boolean;
  /** Clears the status, the search and the text still waiting; first page, same page size. */
  clearFilters: () => void;
  /** Fixes a page past the last one: the first page, with the search the address has. */
  correctOverflow: () => void;
}

/** Reads the annotation list's address and tidies it by replacing. */
export function useAnnotationListParams(): AnnotationListParams {
  const [search] = useSearchParams();
  const { params, isTidy, update, setPage } = usePageParams({
    tidyOwn: tidyListOwn,
    writeOwn: tidyListOwnForWrite,
  });
  const address = useMemo(() => readListAddress(search), [search]);
  const { text, setText, composition, keyword, noteWrite } = useKeywordBox({
    applied: address.view.q,
    apply: (q) => {
      update(rewriteListOwn({ q }), { page: 1 });
    },
    maxLength: SEARCH_MAX_LENGTH,
  });

  /** Writes one change, the box's keyword as the search unless it sets one. */
  const write = useCallback(
    (change: Partial<Pick<ListView, "status" | "q">>, pages: Partial<PageParams>) => {
      noteWrite(change.q);
      update(rewriteListOwn({ q: keyword, ...change }), pages);
    },
    [update, keyword, noteWrite],
  );
  const status = annotatorStatusFilter(address) ?? reviewStateFilter(address) ?? null;

  return {
    address,
    ready: isTidy,
    page: {
      params,
      setPage: useCallback(
        (page: number) => {
          write({}, { page: Math.max(1, page) });
        },
        [write],
      ),
      setLimit: useCallback(
        (limit: PageSize) => {
          write({}, { limit, page: 1 });
        },
        [write],
      ),
    },
    text,
    setText,
    composition,
    keyword,
    status,
    setStatus: useCallback(
      (next: AnnotatorStatus | ReviewState | null) => {
        write({ status: next }, { page: 1 });
      },
      [write],
    ),
    showClear: status !== null || keyword !== "",
    clearFilters: useCallback(() => {
      setText("");
      write({ status: null, q: "" }, { page: 1 });
    }, [write, setText]),
    correctOverflow: useCallback(() => {
      setPage(1);
    }, [setPage]),
  };
}
