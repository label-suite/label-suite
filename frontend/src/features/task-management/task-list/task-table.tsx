import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { SortableHead } from "@/components/list-controls/sortable-head";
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
 * all keep them (spec 03-01 §空狀態與載入失敗). The task name and the update
 * time sort the list. The body is the caller's.
 */
export function TaskTable({ busy, children }: TaskTableProps) {
  const { t } = useTranslation("taskList");

  return (
    // A size container, so a message row can keep its content within the visible width.
    <DataTable label={t("table.label")} busy={busy} sortable containerClassName="@container">
      <DataTableHeader>
        <DataTableRow>
          {TASK_COLUMNS.map((column) => {
            if (column === "name") return <SortableHead key={column} column="task_name" />;
            if (column === "updatedAt") return <SortableHead key={column} column="updated_at" />;
            return <DataTableHead key={column}>{t(`table.${column}`)}</DataTableHead>;
          })}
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

/**
 * One body row spanning every column, for the empty states and the load error
 * (`.empty-state-td`). On a phone the table is wider than its scroll region,
 * so the content sticks to the region's left edge at the region's visible
 * width: it stays centred on screen and its button never needs a sideways
 * scroll (ui-design §版面與控制項對照 空狀態與錯誤, 390).
 */
export function TaskTableMessageRow({ children }: TaskTableMessageRowProps) {
  return (
    <DataTableRow className="hover:bg-transparent">
      <DataTableCell colSpan={TASK_COLUMNS.length} className="px-5 py-10 whitespace-normal">
        <div className="sticky left-5 w-[calc(100cqw-2.5rem)]">{children}</div>
      </DataTableCell>
    </DataTableRow>
  );
}
