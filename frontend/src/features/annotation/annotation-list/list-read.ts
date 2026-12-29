/**
 * What the two list reads have in common: the annotator's items and the
 * reviewer's units are read, kept and folded into the card's area alike
 * (reviewer-list-rows design D9).
 */
import type { AnnotationTaskData } from "@/api/generated/label-suite.schemas";
import type { TaskAddress } from "@/lib/annotation-address";

import { failureOf } from "../read-failure";
import type { ListArea, ListRows } from "./annotation-list-area";

/** The reads stay cached until the tab closes, and every mount reads them again (ui-design §資料來源). */
export const KEEP_UNTIL_TAB_CLOSES = {
  staleTime: 0,
  refetchOnMount: "always",
  gcTime: Number.POSITIVE_INFINITY,
} as const;

/** The part of a query this feature reads. */
export interface Read<Data> {
  /** The answer, which may be the one of earlier conditions. */
  data: Data | undefined;
  /** Why the read failed. */
  error: unknown;
  /** The read failed. */
  isError: boolean;
  /** A request is out. */
  isFetching: boolean;
  /** The answer belongs to earlier conditions. */
  isPlaceholderData: boolean;
  /** Reads again. */
  refetch: () => Promise<unknown>;
}

/** The page fields both answers have. */
interface PageFields {
  total: number;
  totalPages: number;
}

/** One role's list, as the page folds it. */
export interface ListRead extends Pick<Read<unknown>, "error" | "isError" | "isFetching"> {
  /** Reads the list again. */
  refetch: () => void;
  /** The address names a page past the last one. */
  isPastEnd: boolean;
  /** The run the rows are of, for a reviewer; undefined while it is not known. */
  runId?: string | null;
  /** What the card shows, once the task is known. */
  area: (task: AnnotationTaskData) => ListArea;
}

/** What {@link areaOf} folds. */
export interface AreaParts<Page extends PageFields> {
  /** The list's read. */
  read: Read<unknown>;
  /** The page of rows; undefined without an answer. */
  page: Page | undefined;
  /** The rows of the page, for its role. */
  rows: (page: Page) => ListRows;
  /** How many rows the page holds. */
  rowCount: number;
  /** An empty list is empty because of the conditions. */
  isFiltered: (page: Page) => boolean;
  /** The rows of earlier conditions may stay. */
  keepsOldRows: boolean;
  /** What the address says. */
  address: TaskAddress;
}

/** The list's area: the rows, or why there are none. */
export function areaOf<Page extends PageFields>(parts: AreaParts<Page>): ListArea {
  const { read, page, address } = parts;
  if (read.isError) {
    if (failureOf(read.error) === "pending") return { kind: "skeleton" };
    return { kind: "error", retry: () => void read.refetch(), retrying: read.isFetching };
  }
  // An empty answer of earlier conditions says nothing about these ones.
  if (page === undefined || !parts.keepsOldRows) return { kind: "skeleton" };
  // A page past the last one is being corrected.
  if (parts.rowCount === 0 && page.total > 0) return { kind: "skeleton" };
  if (page.total === 0) return { kind: "empty", filtered: parts.isFiltered(page) };
  return {
    kind: "rows",
    ...parts.rows(page),
    total: page.total,
    totalPages: Math.max(1, page.totalPages),
    page: address.view.page,
    busy: read.isPlaceholderData || read.isFetching,
  };
}

/** True when the answer of these very conditions says that there are rows, but none on this page. */
export function isPastEnd(read: Read<unknown>, rowCount: number, total: number): boolean {
  return (
    read.data !== undefined &&
    !read.isPlaceholderData &&
    !read.isFetching &&
    rowCount === 0 &&
    total > 0
  );
}

/** The stage a list read was asked for; it is in the parameters, not in the url part of the key. */
export function runTypeOf(key: readonly unknown[]): unknown {
  const params = key[1];
  return typeof params === "object" && params !== null && "runType" in params
    ? params.runType
    : undefined;
}
