import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { isSameSort, type ListSort } from "@/lib/list-sort";

import { SortingContext, type SortColumn, type Sorting } from "./sorting-context";
import { directionKey, spacedLabel } from "./words";

export type { SortColumn } from "./sorting-context";

/** Props of {@link ListSorting}. */
export interface ListSortingProps {
  /** The columns that can be sorted, in the order of the head. */
  columns: readonly SortColumn[];
  /** How the list is sorted now. */
  sort: ListSort;
  /** Another sort was chosen. Not called for the same one again. */
  onSort: (sort: ListSort) => void;
  /** The toolbar and the table. */
  children: ReactNode;
}

/**
 * What to say when the sort changes: a sentence once the list has taken over
 * the one the user asked for, and nothing for a change of its own or of the
 * language. The sentence is kept as it was said.
 */
function useSpokenSort(columns: readonly SortColumn[], sort: ListSort) {
  const { t, i18n } = useTranslation("listControls");
  const { language } = i18n;
  const [asked, setAsked] = useState<ListSort | null>(null);
  const [seen, setSeen] = useState({ sort, language });
  const [said, setSaid] = useState("");

  const moved = !isSameSort(seen.sort, sort);
  if (moved || seen.language !== language) {
    const column = columns.find((each) => each.key === sort.column);
    setSeen({ sort, language });
    if (moved) setAsked(null);
    setSaid(
      moved && asked !== null && isSameSort(asked, sort) && column !== undefined
        ? t("sorted", {
            label: spacedLabel(column.label, language),
            direction: t(directionKey(column.kind, sort.direction)),
          })
        : "",
    );
  }
  return { said, ask: setAsked };
}

/**
 * Sorting of one list (spec 03-01 §表頭排序): the sortable heads and the
 * phone's menu inside take their columns and the sort from here, and a change
 * is said once. It neither sorts rows nor writes the address. Two lists on a
 * page each have their own.
 */
export function ListSorting({ columns, sort, onSort, children }: ListSortingProps) {
  const { said, ask } = useSpokenSort(columns, sort);
  const sorting = useMemo<Sorting>(
    () => ({
      columns,
      sort,
      choose: (next) => {
        if (isSameSort(next, sort)) return;
        ask(next);
        onSort(next);
      },
    }),
    [columns, sort, ask, onSort],
  );
  return (
    <SortingContext value={sorting}>
      {children}
      <span role="status" className="sr-only">
        {said}
      </span>
    </SortingContext>
  );
}
