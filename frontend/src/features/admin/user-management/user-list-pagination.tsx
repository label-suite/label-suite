import { useTranslation } from "react-i18next";

import { NativeSelect } from "@/components/ui/list-toolbar";
import { Pagination, PaginationControls, PaginationInfo } from "@/components/ui/pagination";

import { PAGE_SIZES, type PageSize } from "./use-user-list-params";

/** Props of {@link UserListPagination}. */
export interface UserListPaginationProps {
  /** Every match across all pages. */
  total: number;
  /** The current page, 1-based. */
  page: number;
  /** How many pages there are. */
  pageCount: number;
  /** Rows per page. */
  limit: PageSize;
  /** Goes to another page. */
  onPageChange: (page: number) => void;
  /** Changes the page size. */
  onLimitChange: (limit: PageSize) => void;
}

/**
 * The account list's pagination (user-management ui-design §元件樹
 * UserListPagination): 「共 N 筆 · 第 X / Y 頁」 and the page size on the left,
 * previous, page numbers and next on the right.
 */
export function UserListPagination(props: UserListPaginationProps) {
  const { t } = useTranslation("admin");
  const shownPage = Math.min(props.page, props.pageCount);

  return (
    <Pagination aria-label={t("pagination.label")}>
      <PaginationInfo>
        <span>
          {t("pagination.info", {
            total: props.total,
            page: shownPage,
            pages: props.pageCount,
          })}
        </span>
        <NativeSelect
          size="sm"
          aria-label={t("pagination.pageSize")}
          value={String(props.limit)}
          onChange={(event) => {
            const size = PAGE_SIZES.find((value) => String(value) === event.target.value);
            if (size !== undefined) props.onLimitChange(size);
          }}
        >
          {PAGE_SIZES.map((size) => (
            <option key={size} value={size}>
              {t("pagination.pageSizeOption", { size })}
            </option>
          ))}
        </NativeSelect>
      </PaginationInfo>
      <PaginationControls
        page={shownPage}
        pageCount={props.pageCount}
        onPageChange={props.onPageChange}
        previousLabel={t("pagination.previous")}
        nextLabel={t("pagination.next")}
      />
    </Pagination>
  );
}
