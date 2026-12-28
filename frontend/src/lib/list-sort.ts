/**
 * How a list is sorted, and the one way it is written in the address
 * (list-controls design D5): `<column>.asc` or `<column>.desc`, parted at the
 * last dot. The list names the parameter and writes it, in the same update as
 * the page (use-page-params.ts); nothing here knows React or the address.
 */

/** From the lowest value to the highest, or back. */
export type SortDirection = "asc" | "desc";

/** What a column's values are, which decides the words of its two directions. */
export type SortKind =
  "date" | "name" | "text" | "number" | "rate" | "duration" | "id" | "severity";

/** The one column a list is sorted by, and which way. */
export interface ListSort {
  /** The column's key. */
  column: string;
  /** Which way. */
  direction: SortDirection;
}

/** Whether two sorts are the same. */
export function isSameSort(a: ListSort, b: ListSort): boolean {
  return a.column === b.column && a.direction === b.direction;
}

/** `sort` as one text, as the address has it. */
export function sortValue(sort: ListSort): string {
  return `${sort.column}.${sort.direction}`;
}

/** What the address should hold for `sort`: null, so no parameter, when it is `fallback`. */
export function writeSort(sort: ListSort, fallback: ListSort): string | null {
  return isSameSort(sort, fallback) ? null : sortValue(sort);
}

/**
 * Reads the address's value.
 *
 * @param raw The parameter's value, null when the address has none.
 * @param columns The keys of the columns that can be sorted.
 * @param fallback The list's own sort, for a value that names none of them.
 */
export function readSort(
  raw: string | null,
  columns: readonly string[],
  fallback: ListSort,
): ListSort {
  if (raw === null) return fallback;
  const dot = raw.lastIndexOf(".");
  const column = raw.slice(0, Math.max(dot, 0));
  const direction = raw.slice(dot + 1);
  if (!columns.includes(column) || (direction !== "asc" && direction !== "desc")) return fallback;
  return { column, direction };
}
