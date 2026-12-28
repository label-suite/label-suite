import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { ListSorting } from "@/components/list-controls/list-sorting";
import { SortMenu } from "@/components/list-controls/sort-menu";
import { ListToolbar } from "@/components/ui/list-toolbar";
import type { ListSort } from "@/lib/list-sort";

/** Props of {@link MemberListSorting}. */
export interface MemberListSortingProps {
  /** How the list is sorted now. */
  sort: ListSort;
  /** Another sort was chosen. */
  onSort: (sort: ListSort) => void;
  /** The table's frame. */
  children: ReactNode;
}

/**
 * The four columns the member list can be sorted by (spec 03-03 §成員管理
 * 第 32 條), for the heads inside, and the phone's sort button above them. The
 * list has no filter, so from 768px there is no toolbar at all.
 */
export function MemberListSorting({ sort, onSort, children }: MemberListSortingProps) {
  const { t } = useTranslation("taskDetail");

  return (
    <ListSorting
      columns={[
        { key: "name", label: t("members.list.columns.name"), kind: "name" },
        { key: "review_load", label: t("members.list.columns.reviewLoad"), kind: "number" },
        { key: "joined_at", label: t("members.list.columns.joinedAt"), kind: "date" },
        { key: "last_active", label: t("members.list.columns.lastActivity"), kind: "date" },
      ]}
      sort={sort}
      onSort={onSort}
    >
      <ListToolbar layout="sort-only">
        <SortMenu />
      </ListToolbar>
      {children}
    </ListSorting>
  );
}
