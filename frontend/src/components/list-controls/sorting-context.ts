/** What a sortable head and the sort menu take from the ListSorting around them (list-controls design D4). */
import { createContext, useContext } from "react";

import type { ListSort, SortKind } from "@/lib/list-sort";

/** A column a list can be sorted by. */
export interface SortColumn {
  /** Its key, as the address and the list's request have it. */
  key: string;
  /** Its name, in the interface language. */
  label: string;
  /** What its values are, which decides the words of its directions. */
  kind: SortKind;
}

/** What is shared: one set of columns and one sort, so the head and the menu cannot differ. */
export interface Sorting {
  /** The columns that can be sorted, in the order of the head. */
  columns: readonly SortColumn[];
  /** How the list is sorted now. */
  sort: ListSort;
  /** Tells the list about another sort. */
  choose: (sort: ListSort) => void;
}

/** Null outside a ListSorting. */
export const SortingContext = createContext<Sorting | null>(null);

/** The columns and the sort of the ListSorting around. */
export function useSorting(): Sorting {
  const sorting = useContext(SortingContext);
  if (sorting === null)
    throw new Error("SortableHead and SortMenu need a ListSorting around them.");
  return sorting;
}
