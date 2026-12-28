import { DataTableCell, DataTableRow } from "@/components/ui/data-table";
import { Skeleton } from "@/components/ui/skeleton";

import { USER_COLUMNS, type UserColumn } from "./user-columns";

/** How many placeholder rows the first read shows (ui-design §畫面狀態 loading). */
const SKELETON_ROWS = 5;

/** Bar widths per column, close to the text each will hold (UXC-08). */
const BAR_WIDTHS = {
  name: "w-24",
  email: "w-44",
  role: "w-16",
  status: "w-12",
  createdAt: "w-20",
  actions: "",
} as const satisfies Record<UserColumn, string>;

/**
 * The body of the account table while there are no rows to show
 * (user-management ui-design §畫面狀態 loading): five rows of bars as tall as
 * their text and two small button-sized bars for the actions, so nothing jumps
 * when the rows arrive. They stand under the table's own head, which stays
 * (user-list-controls design D5). The bars are hidden from assistive
 * technology.
 */
export function UserSkeletonRows() {
  return Array.from({ length: SKELETON_ROWS }, (_, row) => (
    <DataTableRow key={row}>
      {USER_COLUMNS.map((column) => (
        <DataTableCell key={column}>
          {column === "actions" ? (
            <span className="flex gap-(--space-sm)">
              <Skeleton className="h-7.5 w-12" />
              <Skeleton className="h-7.5 w-12" />
            </span>
          ) : (
            <Skeleton className={`h-4 ${BAR_WIDTHS[column]}`} />
          )}
        </DataTableCell>
      ))}
    </DataTableRow>
  ));
}

/** The bar under the skeleton rows, where the pagination goes. */
export function UserSkeletonFooter() {
  return (
    <div className="border-t border-border px-(--space-lg) py-(--space-md)">
      <Skeleton className="h-8 w-full" />
    </div>
  );
}
