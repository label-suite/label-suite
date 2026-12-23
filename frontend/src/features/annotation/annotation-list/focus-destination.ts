/**
 * Where an action on the list leads, as the exact path and query (lib/list-focus
 * serves a request only under that address). Each one is made the way the page
 * writes the address itself, so it equals the address that arrives.
 */
import { useLocation } from "react-router";

import { tidyListOwnForWrite, writeListSearch } from "@/lib/annotation-address";
import { readPageParams, writePageParams, type PageParams } from "@/lib/use-page-params";

/** The path with its query; the bare path when there is none. */
function address(pathname: string, query: URLSearchParams): string {
  const text = query.toString();
  return text === "" ? pathname : `${pathname}?${text}`;
}

/** The addresses the actions on this page lead to, from where the page is now. */
export interface FocusDestinations {
  /** Another page or page size (a page size goes back to the first page). */
  page: (change: Partial<PageParams>) => string;
  /** The status and the search taken off, on the first page. */
  cleared: () => string;
  /** The address with the no-actionable notice added. */
  withNotice: () => string;
}

/** Reads where the page is now and names where an action leads. */
export function useFocusDestinations(): FocusDestinations {
  const { pathname, search } = useLocation();
  return {
    page: (change) => address(pathname, writeListSearch(new URLSearchParams(search), change)),
    cleared: () => {
      const current = new URLSearchParams(search);
      const next = tidyListOwnForWrite(current);
      next.delete("status");
      next.delete("q");
      return address(pathname, writePageParams(next, { ...readPageParams(current), page: 1 }));
    },
    withNotice: () => {
      const next = new URLSearchParams(search);
      next.set("notice", "no_actionable_review");
      return address(pathname, next);
    },
  };
}
