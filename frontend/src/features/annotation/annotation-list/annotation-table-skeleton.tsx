import { DataTableCell, DataTableRow } from "@/components/ui/data-table";
import { Skeleton } from "@/components/ui/skeleton";

import { CELL_DIVIDER, COLUMNS, type Column } from "./annotation-columns";

/** How many placeholder rows the first read shows. */
const SKELETON_ROWS = 5;

const BAR_WIDTHS = {
  id: "w-24",
  status: "w-16",
  completedAt: "w-28",
  actions: "",
} as const satisfies Record<Column, string>;

/**
 * Five rows of bars as tall as their text (spec 04-01 §空的與找不到 第 1 條). The
 * bars are hidden from assistive technology; the card's one 「載入中」 line is
 * what is read.
 */
export function AnnotationTableSkeleton() {
  return Array.from({ length: SKELETON_ROWS }, (_, row) => (
    <DataTableRow key={row} aria-hidden="true" className="group">
      {COLUMNS.map((column) => (
        <DataTableCell key={column} className={CELL_DIVIDER}>
          {column === "actions" ? (
            <Skeleton className="h-7.5 w-14" />
          ) : (
            <Skeleton className={`h-4 ${BAR_WIDTHS[column]}`} />
          )}
        </DataTableCell>
      ))}
    </DataTableRow>
  ));
}
