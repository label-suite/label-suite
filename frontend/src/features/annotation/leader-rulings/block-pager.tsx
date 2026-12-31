import { useTranslation } from "react-i18next";

import { ListPagination } from "@/components/list-pagination";
import type { PageParamsControl } from "@/lib/use-page-params";

import { countText } from "../annotation-workspace/numbers";

/** Props of {@link BlockPager}. */
export interface BlockPagerProps {
  /** Which of the two blocks it pages: they count different things. */
  block: "pool" | "rulings";
  /** The block's page in the address. */
  pages: PageParamsControl;
  /** How many there are on every page together, and how many pages; null before it was read. */
  size: { total: number; totalPages: number } | null;
}

/** The page bar of a block; there is none while everything is on one page. */
export function BlockPager({ block, pages, size }: BlockPagerProps) {
  const { t } = useTranslation("annotationWorkspace");
  const { t: shared } = useTranslation("annotationList");
  if (size === null || size.totalPages <= 1) return null;
  return (
    <ListPagination
      total={size.total}
      page={pages.params.page}
      pageCount={size.totalPages}
      limit={pages.params.limit}
      onPageChange={pages.setPage}
      onLimitChange={pages.setLimit}
      labels={{
        navigation: t(`leader.${block}.pages`),
        previous: shared("pagination.previous"),
        next: shared("pagination.next"),
        pageSize: shared("pagination.pageSize"),
      }}
      formatInfo={({ total: all, page, pageCount }) =>
        t(`leader.${block}.info`, { total: countText(all), page, pages: pageCount })
      }
      formatPageSizeOption={(size) => t("leader.pageSize", { size })}
    />
  );
}
