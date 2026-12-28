import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { ListSorting } from "@/components/list-controls/list-sorting";
import type { ListSort } from "@/lib/list-sort";

/** Props of {@link UserListSorting}. */
export interface UserListSortingProps {
  /** How the list is sorted now. */
  sort: ListSort;
  /** Another sort was chosen. */
  onSort: (sort: ListSort) => void;
  /** The toolbar and the list. */
  children: ReactNode;
}

/**
 * The three columns the account list can be sorted by (spec 06-01 §帳號列表
 * 第 12 條), for the heads and the phone's sort button inside.
 */
export function UserListSorting({ sort, onSort, children }: UserListSortingProps) {
  const { t } = useTranslation("admin");

  return (
    <ListSorting
      columns={[
        { key: "name", label: t("table.name"), kind: "name" },
        { key: "email", label: t("table.email"), kind: "text" },
        { key: "created_at", label: t("table.createdAt"), kind: "date" },
      ]}
      sort={sort}
      onSort={onSort}
    >
      {children}
    </ListSorting>
  );
}
