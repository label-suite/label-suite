/**
 * What the annotation list's address says and the ways to change its page
 * (annotation-list-shell ui-design §網址參數, design D7). The reading and the
 * tidy form come from `lib/annotation-address`; `limit` and `page` go through
 * the shared `lib/use-page-params`, whose own-parameter rules are the list's.
 */
import { useMemo } from "react";
import { useSearchParams } from "react-router";

import {
  readListAddress,
  tidyListOwn,
  tidyListOwnForWrite,
  type ListAddress,
} from "@/lib/annotation-address";
import { usePageParams, type PageParamsControl } from "@/lib/use-page-params";

/** The address and the page controls of one annotation list. */
export interface AnnotationListParams {
  /** What the address says, after the rules of each parameter. */
  address: ListAddress;
  /** The page, the page size and the ways to change them; every change drops the notice. */
  page: PageParamsControl;
  /** The address is in its tidy form, so a read may start. */
  ready: boolean;
}

/** Reads the annotation list's address and tidies it by replacing. */
export function useAnnotationListParams(): AnnotationListParams {
  const [search] = useSearchParams();
  const page = usePageParams({ tidyOwn: tidyListOwn, writeOwn: tidyListOwnForWrite });
  const address = useMemo(() => readListAddress(search), [search]);
  return { address, page, ready: page.isTidy };
}
