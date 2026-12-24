import { useRef } from "react";
import { useTranslation } from "react-i18next";

import { ListPagination } from "@/components/list-pagination";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { TaskAddress } from "@/lib/annotation-address";
import { useRequestListFocus } from "@/lib/list-focus";
import type { PageSize } from "@/lib/use-page-params";

import { NoActionableReview } from "../no-actionable-review";
import type { ListArea } from "./annotation-list-area";
import { AnnotationListEmpty } from "./annotation-list-empty";
import { AnnotationLoadError } from "./annotation-load-error";
import { AnnotationRow, AnnotationTable } from "./annotation-table";
import { AnnotationTableSkeleton } from "./annotation-table-skeleton";
import { useFocusDestinations } from "./focus-destination";
import { LIST_FOCUS_KEY } from "./list-focus-key";
import { LIMIT_TARGET, pageTarget, TABLE_TARGET } from "./pagination-focus";
import { useListCardFocus } from "./use-list-card-focus";
import { usePaginationWords } from "./use-pagination-words";

/** Props of {@link AnnotationListCard}. */
export interface AnnotationListCardProps {
  /** What the card shows. */
  area: ListArea;
  /** What the address says; a row's link into the workspace carries its view. */
  address: TaskAddress;
  /** Rows per page, for the page bar. */
  limit: PageSize;
  /** 「快速審核」 was pressed and nothing is left to review: the words replace the empty ones. */
  noActionable: boolean;
  /** The search box's keyword, which a change of the page takes along. */
  keyword?: string;
  /** Goes to another page. */
  onPageChange: (page: number) => void;
  /** Changes the page size. */
  onLimitChange: (limit: PageSize) => void;
  /** Clears the status and the search. */
  onClearFilters: () => void;
}

/** The reviewer's block: no header and no page bar (the reviewer's columns are #776's). */
function ReviewerBlock({
  area,
  noActionable,
}: Pick<AnnotationListCardProps, "area" | "noActionable">) {
  const { t } = useTranslation("common");

  return (
    <div className="px-(--space-md)">
      {noActionable ? <NoActionableReview /> : null}
      {area.kind === "skeleton" && !noActionable ? (
        <div aria-busy="true" className="flex flex-col gap-(--space-sm) py-(--space-md)">
          <p role="status" className="sr-only">
            {t("annotation.loading")}
          </p>
          <Skeleton animation="shimmer" className="h-4 w-48" />
        </div>
      ) : null}
      {area.kind === "error" ? (
        <AnnotationLoadError
          onRetry={area.retry}
          retrying={area.retrying}
          focusTarget={TABLE_TARGET}
        />
      ) : null}
      {area.kind === "empty" && !noActionable ? (
        <AnnotationListEmpty filtered={false} onClear={() => undefined} />
      ) : null}
    </div>
  );
}

/**
 * The card holding the list (annotation-list-shell ui-design §清單, §畫面狀態):
 * for an annotator the four headers always, and under them bars (with one
 * 「載入中」), the rows with the page bar, an empty view or the load error;
 * for a reviewer only the empty words, or the notice of 「快速審核」. A failed
 * read is never written as zero rows or as nothing to show.
 */
export function AnnotationListCard({
  area,
  address,
  limit,
  noActionable,
  keyword,
  onPageChange,
  onLimitChange,
  onClearFilters,
}: AnnotationListCardProps) {
  const { t } = useTranslation("common");
  const words = usePaginationWords();
  const root = useRef<HTMLDivElement>(null);
  useListCardFocus(area, root);
  const request = useRequestListFocus(LIST_FOCUS_KEY);
  const where = useFocusDestinations(keyword);
  const clearWithFocus = () => {
    request(TABLE_TARGET, { to: where.cleared() });
    onClearFilters();
  };

  return (
    <Card ref={root} className="min-w-0 gap-0 overflow-hidden py-0 shadow-none">
      {address.role === "reviewer" ? (
        <ReviewerBlock area={area} noActionable={noActionable} />
      ) : (
        <div aria-busy={area.kind === "skeleton" ? true : undefined}>
          {area.kind === "skeleton" ? (
            <p role="status" className="sr-only">
              {t("annotation.loading")}
            </p>
          ) : null}
          <AnnotationTable busy={area.kind === "rows" && area.busy}>
            {area.kind === "skeleton" ? <AnnotationTableSkeleton /> : null}
            {area.kind === "rows"
              ? area.items.map((item) => (
                  <AnnotationRow key={item.datasetItemId} item={item} address={address} />
                ))
              : null}
          </AnnotationTable>
          {area.kind === "empty" ? (
            <AnnotationListEmpty filtered={area.filtered} onClear={clearWithFocus} />
          ) : null}
          {area.kind === "error" ? (
            <AnnotationLoadError
              onRetry={area.retry}
              retrying={area.retrying}
              focusTarget={TABLE_TARGET}
            />
          ) : null}
        </div>
      )}
      {area.kind === "rows" && address.role !== "reviewer" ? (
        <ListPagination
          total={area.total}
          page={area.page}
          pageCount={area.totalPages}
          limit={limit}
          onPageChange={(page) => {
            request(pageTarget(page), { to: where.page({ page }) });
            onPageChange(page);
          }}
          onLimitChange={(next) => {
            request(LIMIT_TARGET, { to: where.page({ limit: next, page: 1 }) });
            onLimitChange(next);
          }}
          {...words}
        />
      ) : null}
    </Card>
  );
}
