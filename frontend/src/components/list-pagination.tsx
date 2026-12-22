import { NativeSelect } from "@/components/ui/list-toolbar";
import { Pagination, PaginationControls, PaginationInfo } from "@/components/ui/pagination";
import { PAGE_SIZES, type PageSize } from "@/lib/use-page-params";

/** The words of {@link ListPagination}, already in the interface language. */
export interface ListPaginationLabels {
  /** The landmark's accessible name. */
  navigation: string;
  /** The previous button's accessible name. */
  previous: string;
  /** The next button's accessible name. */
  next: string;
  /** The page-size select's name; see `showPageSizeLabel`. */
  pageSize: string;
}

/** Props of {@link ListPagination}. */
export interface ListPaginationProps {
  /** Every match across all pages. */
  total: number;
  /** The current page, 1-based; may be past `pageCount` until the list corrects it. */
  page: number;
  /** How many pages there are; at least 1. */
  pageCount: number;
  /** Rows per page. */
  limit: PageSize;
  /** Goes to another page. */
  onPageChange: (page: number) => void;
  /** Changes the page size; called only with one of `PAGE_SIZES`. */
  onLimitChange: (limit: PageSize) => void;
  /** The words shown and read out. */
  labels: ListPaginationLabels;
  /** Shows `labels.pageSize` before the select; otherwise it is only the select's accessible name. */
  showPageSizeLabel?: boolean;
  /** Words the summary; `page` is never past `pageCount`. */
  formatInfo: (info: { total: number; page: number; pageCount: number }) => string;
  /** Words one page-size option. */
  formatPageSizeOption: (size: PageSize) => string;
}

/**
 * The pagination bar under a paged list (pagination.md, list-toolbar.md): the
 * summary and the page size on the left; previous, page numbers and next on
 * the right. It holds no state, reads no URL and knows no language: the list
 * passes the page, the words and what a change does, and decides whether the
 * bar shows at all.
 */
export function ListPagination({
  total,
  page,
  pageCount,
  limit,
  onPageChange,
  onLimitChange,
  labels,
  showPageSizeLabel = false,
  formatInfo,
  formatPageSizeOption,
}: ListPaginationProps) {
  const shownPage = Math.min(page, pageCount);
  const select = (
    <NativeSelect
      size="sm"
      aria-label={showPageSizeLabel ? undefined : labels.pageSize}
      value={String(limit)}
      onChange={(event) => {
        const size = PAGE_SIZES.find((value) => String(value) === event.target.value);
        if (size !== undefined) onLimitChange(size);
      }}
    >
      {PAGE_SIZES.map((size) => (
        <option key={size} value={size}>
          {formatPageSizeOption(size)}
        </option>
      ))}
    </NativeSelect>
  );

  return (
    <Pagination aria-label={labels.navigation}>
      <PaginationInfo>
        <span>{formatInfo({ total, page: shownPage, pageCount })}</span>
        {showPageSizeLabel ? (
          <label className="inline-flex items-center gap-(--space-sm)">
            <span>{labels.pageSize}</span>
            {select}
          </label>
        ) : (
          select
        )}
      </PaginationInfo>
      <PaginationControls
        page={shownPage}
        pageCount={pageCount}
        onPageChange={onPageChange}
        previousLabel={labels.previous}
        nextLabel={labels.next}
      />
    </Pagination>
  );
}
