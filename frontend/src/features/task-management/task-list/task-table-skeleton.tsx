import { DataTableCell, DataTableRow } from "@/components/ui/data-table";
import { Skeleton } from "@/components/ui/skeleton";

import { TASK_COLUMNS, type TaskColumn } from "./task-columns";

/** How many placeholder rows the first read shows (spec 03-01 §空狀態與載入失敗 第 7 條). */
const SKELETON_ROWS = 5;

/** Bar widths per column, close to the text each will hold (UXC-08). */
const BAR_WIDTHS = {
  name: "w-36",
  outputTypes: "w-28",
  stage: "w-16",
  status: "w-16",
  updatedAt: "w-20",
  actions: "",
} as const satisfies Record<TaskColumn, string>;

/**
 * The skeleton rows of the first read (task-list ui-design §元件樹
 * TaskTableSkeleton; S70): five rows of bars as tall as their text, two small
 * button-sized bars for the actions. The bars are hidden from assistive
 * technology; the view's status line reads 「載入中」 instead.
 */
export function TaskTableSkeleton() {
  return Array.from({ length: SKELETON_ROWS }, (_, row) => (
    <DataTableRow key={row} aria-hidden="true">
      {TASK_COLUMNS.map((column) => (
        <DataTableCell key={column}>
          {column === "actions" ? (
            <span className="flex gap-(--space-sm)">
              <Skeleton className="h-7.5 w-14" />
              <Skeleton className="h-7.5 w-14" />
            </span>
          ) : (
            <Skeleton className={`h-4 ${BAR_WIDTHS[column]}`} />
          )}
        </DataTableCell>
      ))}
    </DataTableRow>
  ));
}
