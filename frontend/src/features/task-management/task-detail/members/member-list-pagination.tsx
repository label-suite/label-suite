import { useTranslation } from "react-i18next";

import { NativeSelect } from "@/components/ui/list-toolbar";
import { Pagination, PaginationControls, PaginationInfo } from "@/components/ui/pagination";
import { PAGE_SIZES, type PageSize } from "@/lib/use-page-params";

/** Props of {@link MemberListPagination}. */
export interface MemberListPaginationProps {
  /** Every row across all pages. */
  total: number;
  /** The current page, 1-based. */
  page: number;
  /** Rows per page. */
  limit: PageSize;
  /** Goes to another page. */
  onPageChange: (page: number) => void;
  /** Changes the page size. */
  onLimitChange: (limit: PageSize) => void;
}

/**
 * The member list's pagination (ui-design §元件樹 MemberListPagination; spec
 * 03-03 §成員管理 第 20 條): the task list's combination — 「共 N 筆 · 第 X / Y
 * 頁」 and 「每頁顯示」 on the left, previous, page numbers and next on the
 * right — worded from the task detail language file.
 */
export function MemberListPagination({
  total,
  page,
  limit,
  onPageChange,
  onLimitChange,
}: MemberListPaginationProps) {
  const { t } = useTranslation("taskDetail");
  const pages = Math.max(1, Math.ceil(total / limit));
  const shown = Math.min(page, pages);

  return (
    <Pagination aria-label={t("members.pagination.label")}>
      <PaginationInfo>
        <span>{t("members.pagination.info", { total, page: shown, pages })}</span>
        <label className="inline-flex items-center gap-(--space-sm)">
          <span>{t("members.pagination.pageSize")}</span>
          <NativeSelect
            size="sm"
            value={String(limit)}
            onChange={(event) => {
              const size = PAGE_SIZES.find((value) => String(value) === event.target.value);
              if (size !== undefined) onLimitChange(size);
            }}
          >
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {t("members.pagination.pageSizeOption", { size })}
              </option>
            ))}
          </NativeSelect>
        </label>
      </PaginationInfo>
      <PaginationControls
        page={shown}
        pageCount={pages}
        onPageChange={onPageChange}
        previousLabel={t("members.pagination.previous")}
        nextLabel={t("members.pagination.next")}
      />
    </Pagination>
  );
}
