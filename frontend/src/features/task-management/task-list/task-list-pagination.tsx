import { useTranslation } from "react-i18next";

import { NativeSelect } from "@/components/ui/list-toolbar";
import { Pagination, PaginationControls, PaginationInfo } from "@/components/ui/pagination";

import { PAGE_SIZES, type PageSize } from "./use-task-list-params";

/** Props of {@link TaskListPagination}. */
export interface TaskListPaginationProps {
  /** Every match across all pages. */
  total: number;
  /** The current page, 1-based. */
  page: number;
  /** How many pages there are. */
  totalPages: number;
  /** Rows per page. */
  limit: PageSize;
  /** Goes to another page. */
  onPageChange: (page: number) => void;
  /** Changes the page size. */
  onLimitChange: (limit: PageSize) => void;
}

/**
 * The task list's pagination (task-list ui-design §元件樹 TaskListPagination;
 * spec 03-01 §排序與分頁, Q31): 「共 N 筆 · 第 X / Y 頁」, 「每頁顯示」 and its
 * select on the left; previous, at most five page numbers and next on the right.
 */
export function TaskListPagination(props: TaskListPaginationProps) {
  const { t } = useTranslation("taskList");
  const page = Math.min(props.page, props.totalPages);

  return (
    <Pagination aria-label={t("pagination.label")}>
      <PaginationInfo>
        <span>{t("pagination.info", { total: props.total, page, pages: props.totalPages })}</span>
        <label className="inline-flex items-center gap-(--space-sm)">
          <span>{t("pagination.pageSize")}</span>
          <NativeSelect
            size="sm"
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
        </label>
      </PaginationInfo>
      <PaginationControls
        page={page}
        pageCount={props.totalPages}
        onPageChange={props.onPageChange}
        previousLabel={t("pagination.previous")}
        nextLabel={t("pagination.next")}
      />
    </Pagination>
  );
}
