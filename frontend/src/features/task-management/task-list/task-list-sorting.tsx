import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { ListSorting } from "@/components/list-controls/list-sorting";
import type { ListSort } from "@/lib/list-sort";

/** Props of {@link TaskListSorting}. */
export interface TaskListSortingProps {
  /** How the list is sorted now. */
  sort: ListSort;
  /** Another sort was chosen. */
  onSort: (sort: ListSort) => void;
  /** The toolbar and the table card. */
  children: ReactNode;
}

/**
 * The two columns the task list can be sorted by (spec 03-01 §表頭排序), for
 * the heads and the phone's sort button inside. A date is shown, but the
 * order follows the full time.
 */
export function TaskListSorting({ sort, onSort, children }: TaskListSortingProps) {
  const { t } = useTranslation("taskList");

  return (
    <ListSorting
      columns={[
        { key: "task_name", label: t("table.name"), kind: "name" },
        { key: "updated_at", label: t("table.updatedAt"), kind: "date" },
      ]}
      sort={sort}
      onSort={onSort}
    >
      {children}
    </ListSorting>
  );
}
