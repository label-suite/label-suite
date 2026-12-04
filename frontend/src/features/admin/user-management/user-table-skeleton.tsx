import { useTranslation } from "react-i18next";

import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/ui/data-table";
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
 * The account table's first read (user-management ui-design §畫面狀態 loading,
 * §元件樹 UserTableSkeleton): the real header, five rows of bars as tall as
 * their text, two small button-sized bars for the actions and a bar where the
 * pagination goes, so nothing jumps when the rows arrive. The bars are hidden
 * from assistive technology; a status line reads 「載入中」 instead.
 */
export function UserTableSkeleton() {
  const { t } = useTranslation("admin");

  return (
    <div aria-busy="true">
      <p role="status" className="sr-only">
        {t("state.loading")}
      </p>
      <DataTable label={t("table.label")} busy>
        <DataTableHeader>
          <DataTableRow>
            {USER_COLUMNS.map((column) => (
              <DataTableHead key={column}>{t(`table.${column}`)}</DataTableHead>
            ))}
          </DataTableRow>
        </DataTableHeader>
        <DataTableBody>
          {Array.from({ length: SKELETON_ROWS }, (_, row) => (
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
          ))}
        </DataTableBody>
      </DataTable>
      <div className="border-t border-border px-(--space-lg) py-(--space-md)">
        <Skeleton className="h-8 w-full" />
      </div>
    </div>
  );
}
