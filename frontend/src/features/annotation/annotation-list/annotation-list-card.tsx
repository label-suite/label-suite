import { useRef } from "react";
import { useTranslation } from "react-i18next";

import type { OutputTypeOption } from "@/api/generated/label-suite.schemas";
import { ListPagination } from "@/components/list-pagination";
import { Card } from "@/components/ui/card";
import type { TaskAddress } from "@/lib/annotation-address";
import { useRequestListFocus } from "@/lib/list-focus";
import type { PageSize } from "@/lib/use-page-params";

import { NoActionableReview } from "../no-actionable-review";
import { OwnAnnotationFirst } from "../own-annotation-first";
import type { ListArea } from "./annotation-list-area";
import { AnnotationListEmpty } from "./annotation-list-empty";
import { AnnotationLoadError } from "./annotation-load-error";
import { AnnotationRow, AnnotationTable } from "./annotation-table";
import { AnnotationTableSkeleton } from "./annotation-table-skeleton";
import { useFocusDestinations } from "./focus-destination";
import { LIST_FOCUS_KEY } from "./list-focus-key";
import { LIMIT_TARGET, pageTarget, TABLE_TARGET } from "./pagination-focus";
import { REVIEW_LAYOUT } from "./review/review-columns";
import { ReviewRows } from "./review/review-row";
import { ReviewTableSkeleton } from "./review/review-table-skeleton";
import { useListCardFocus } from "./use-list-card-focus";
import { usePaginationWords } from "./use-pagination-words";

/** Props of {@link AnnotationListCard}. */
export interface AnnotationListCardProps {
  /** What the card shows. */
  area: ListArea;
  /** What the address says; a row's link into the workspace carries its view. */
  address: TaskAddress;
  /** What the task's output types are called; a reviewer's statistics name them. */
  outputTypes?: readonly OutputTypeOption[];
  /** Rows per page, for the page bar. */
  limit: PageSize;
  /** 「快速審核」 was pressed and nothing is left to review: without rows, the words replace the empty ones. */
  noActionable: boolean;
  /** He was sent back because he has to annotate the item first: those words replace the empty ones. */
  isOwnFirst?: boolean;
  /** The search box's keyword, which a change of the page takes along. */
  keyword?: string;
  /** Goes to another page. */
  onPageChange: (page: number) => void;
  /** Changes the page size. */
  onLimitChange: (limit: PageSize) => void;
  /** Clears the status and the search. */
  onClearFilters: () => void;
}

/** The words of a notice, which stand where the list would say that it is empty. */
function Notice({ noActionable, isOwnFirst }: { noActionable: boolean; isOwnFirst: boolean }) {
  return (
    <>
      {noActionable ? <NoActionableReview /> : null}
      {isOwnFirst ? <OwnAnnotationFirst /> : null}
    </>
  );
}

/** The table's rows: bars while there is no answer, then the acting role's own. */
function Rows({
  area,
  address,
  outputTypes = [],
}: Pick<AnnotationListCardProps, "area" | "address" | "outputTypes">) {
  if (area.kind === "skeleton") {
    return address.role === "reviewer" ? <ReviewTableSkeleton /> : <AnnotationTableSkeleton />;
  }
  if (area.kind !== "rows") return null;
  if (area.units !== undefined)
    return <ReviewRows units={area.units} address={address} outputTypes={outputTypes} />;
  return area.items.map((item) => (
    <AnnotationRow key={item.datasetItemId} item={item} address={address} />
  ));
}

/**
 * The card holding the list (annotation-list-shell ui-design §清單, §畫面狀態):
 * the acting role's headers always, and under them bars (with one 「載入中」),
 * the rows with the page bar, an empty view or the load error. A failed read
 * is never written as zero rows or as nothing to show. A reviewer's notice
 * takes the place of the empty words; over rows it is the view's to show.
 */
export function AnnotationListCard({
  area,
  address,
  outputTypes,
  limit,
  noActionable,
  isOwnFirst = false,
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
  const isTold = noActionable || isOwnFirst;
  const isLoading = area.kind === "skeleton" && !isTold;

  return (
    <Card ref={root} className="min-w-0 gap-0 overflow-hidden py-0 shadow-none">
      <div aria-busy={isLoading ? true : undefined}>
        {isLoading ? (
          <p role="status" className="sr-only">
            {t("annotation.loading")}
          </p>
        ) : null}
        <AnnotationTable
          busy={area.kind === "rows" && area.busy}
          layout={address.role === "reviewer" ? REVIEW_LAYOUT : undefined}
        >
          {area.kind === "skeleton" && isTold ? null : (
            <Rows area={area} address={address} outputTypes={outputTypes} />
          )}
        </AnnotationTable>
        {area.kind === "rows" ? null : (
          <Notice noActionable={noActionable} isOwnFirst={isOwnFirst} />
        )}
        {area.kind === "empty" && !isTold ? (
          <AnnotationListEmpty filtered={area.filtered} onClear={onClearFilters} />
        ) : null}
        {area.kind === "error" ? (
          <AnnotationLoadError
            onRetry={area.retry}
            retrying={area.retrying}
            focusTarget={TABLE_TARGET}
          />
        ) : null}
      </div>
      {area.kind === "rows" ? (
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
