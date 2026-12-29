import { DataTableCell, DataTableRow } from "@/components/ui/data-table";
import { Skeleton } from "@/components/ui/skeleton";

import { REVIEW_CELL, REVIEW_COLUMNS, type ReviewColumn } from "./review-columns";

/** How many placeholder rows the first read shows. */
const SKELETON_ROWS = 5;

/** The bars of each column, one for each line of what it will hold. */
const BARS = {
  id: ["h-4 w-18"],
  annotator: ["h-4 w-14"],
  state: ["h-4 w-16"],
  completedAt: ["h-4 w-28"],
  summary: ["h-4 w-full", "h-4 w-full", "h-4 w-2/3"],
  result: ["h-7 w-20"],
  distribution: ["h-3.75 w-full", "h-3.75 w-full", "h-3.75 w-3/5"],
  activity: ["h-4 w-16", "h-4 w-28", "h-4 w-10"],
  actions: ["h-7.5 w-14"],
} as const satisfies Record<ReviewColumn, readonly string[]>;

/**
 * Five rows of bars as tall as their text, in the reviewer's nine columns. They
 * are hidden from assistive technology; the card's one 「載入中」 line is read.
 */
export function ReviewTableSkeleton() {
  return Array.from({ length: SKELETON_ROWS }, (_, row) => (
    <DataTableRow key={row} aria-hidden="true">
      {REVIEW_COLUMNS.map((column) => (
        <DataTableCell key={column} className={REVIEW_CELL}>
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
