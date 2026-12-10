import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/ui/data-table";

import { TASK_COLUMNS } from "./task-columns";

/** Props of {@link TaskTable}. */
export interface TaskTableProps {
  /** New rows are on the way: the old rows stay and the table reports `aria-busy`. */
  busy: boolean;
  /** The body rows. */
  children: ReactNode;
}

/**
 * The task table (task-list ui-design §元件樹 TaskTable): the six column
 * headers always drawn, so the skeleton, the empty states and the load error
 * all keep them (spec 03-01 §空狀態與載入失敗). The body is the caller's.
 */
export function TaskTable({ busy, children }: TaskTableProps) {
  const { t } = useTranslation("taskList");

  return (
    <DataTable label={t("table.label")} busy={busy}>
      <DataTableHeader>
        <DataTableRow>
          {TASK_COLUMNS.map((column) => (
            <DataTableHead key={column}>{t(`table.${column}`)}</DataTableHead>
          ))}
        </DataTableRow>
      </DataTableHeader>
      <DataTableBody>{children}</DataTableBody>
    </DataTable>
  );
}

/** Props of {@link TaskTableMessageRow}. */
export interface TaskTableMessageRowProps {
  /** What the row says: an empty state or the load error. */
  children: ReactNode;
}

/** One body row spanning every column, for the empty states and the load error (`.empty-state-td`). */
export function TaskTableMessageRow({ children }: TaskTableMessageRowProps) {
  return (
    <DataTableRow className="hover:bg-transparent">
      <DataTableCell colSpan={TASK_COLUMNS.length} className="px-5 py-10 whitespace-normal">
        {children}
      </DataTableCell>
    </DataTableRow>
  );
}
