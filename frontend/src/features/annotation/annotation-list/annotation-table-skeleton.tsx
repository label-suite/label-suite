import { DataTableCell, DataTableRow } from "@/components/ui/data-table";
import { Skeleton } from "@/components/ui/skeleton";

import { CELL, COLUMNS, type Column } from "./annotation-columns";

/** How many placeholder rows the first read shows. */
const SKELETON_ROWS = 5;

/** The bars of each column, one for each line of what it will hold. */
const BARS = {
  id: ["h-4 w-24"],
  status: ["h-4 w-16"],
  completedAt: ["h-4 w-28"],
  summary: ["h-4 w-full", "h-4 w-full", "h-4 w-2/3"],
  activity: ["h-4 w-16", "h-4 w-28"],
  actions: ["h-7.5 w-14"],
} as const satisfies Record<Column, readonly string[]>;

/**
 * Five rows of bars as tall as their text (spec 04-01 §空的與找不到 第 1 條). The
 * bars are hidden from assistive technology; the card's one 「載入中」 line is
 * what is read.
 */
export function AnnotationTableSkeleton() {
  return Array.from({ length: SKELETON_ROWS }, (_, row) => (
    <DataTableRow key={row} aria-hidden="true" className="group">
      {COLUMNS.map((column) => (
        <DataTableCell key={column} className={CELL}>
          <div className="flex flex-col gap-1.5">
            {BARS[column].map((bar, line) => (
              <Skeleton key={line} className={bar} />
            ))}
          </div>
        </DataTableCell>
      ))}
    </DataTableRow>
  ));
}
