/**
 * What the list area (table and pagination) shows, folded from the catalog
 * read, the list read and the access recheck (task-list ui-design §畫面狀態
 * 列表區; D21, P1). The hook also carries out the page corrections a read
 * answers with: a page past the last one, and the end of the one-time
 * language mark. Only rows of earlier conditions may stay while new ones are
 * read; "nothing here" and "could not be read" are said by their own answer
 * alone (list-page-stays-mounted specs/task-list).
 */
import { useEffect, useEffectEvent, useState } from "react";

import { classifyRejection } from "@/api/api-error";
import type {
  TaskListItem,
  TaskListItemPage,
  TaskOutputTypeCatalogData,
} from "@/api/generated/label-suite.schemas";
import type { AccessOutcome } from "@/lib/use-access-loss";
import { useKeepsOldRows } from "@/lib/use-keeps-old-rows";

import type { TaskListParamsControl } from "./use-task-list-params";

/** What the list area shows. */
export type ListArea =
  | {
      /** The first read, a read after no rows, or a recheck on a tab that has drawn nothing. */
      kind: "skeleton";
    }
  | {
      /** The list or the catalog could not be read. */
      kind: "error";
      /** Reads again whatever failed. */
      retry: () => void;
      /** A retry is under way. */
      retrying: boolean;
    }
  | {
      /** Nothing matches. */
      kind: "empty";
      /** Conditions are applied, so this is "no match", not "no tasks yet". */
      filtered: boolean;
    }
  | {
      /** Rows to show. */
      kind: "rows";
      /** This page's rows, most recently updated first. */
      items: TaskListItem[];
      /** Every match across all pages. */
      total: number;
      /** How many pages the matches fill; at least 1. */
      totalPages: number;
      /** The page these rows belong to, 1-based. */
      page: number;
      /** A newer read is on the way; the rows are the previous answer. */
      busy: boolean;
    };

/** The part of a query this module reads. */
export interface AreaRead<Data> {
  /** The last answer, or the previous key's answer while this one is read. */
  data: Data | undefined;
  /** The last failure, if any. */
  error: unknown;
  /** The last read failed. */
  isError: boolean;
  /** A request is under way. */
  isFetching: boolean;
  /** `data` belongs to the previous key. */
  isPlaceholderData: boolean;
  /** When the last answer arrived; 0 before any. */
  dataUpdatedAt: number;
  /** When the last failure arrived; 0 before any. */
  errorUpdatedAt: number;
  /** Asks again; resolves with whether that read failed. */
  refetch: () => Promise<{ isError: boolean }>;
}

/** What {@link useListArea} decides from. */
export interface ListAreaInputs {
  /** The access recheck's outcome. */
  outcome: AccessOutcome;
  /** Starts the recheck again: the retry of a failed recheck. */
  report: () => void;
  /** A read was refused and the recheck has not answered yet. */
  refused: boolean;
  /** The tab was opened by this arrival. */
  fresh: boolean;
  /** The URL's conditions. */
  params: TaskListParamsControl;
  /** The catalog read. */
  catalog: AreaRead<{ data: TaskOutputTypeCatalogData }>;
  /** The list read. */
  list: AreaRead<{ data: TaskListItemPage }>;
  /** Reads New Task's permission again with the list's Retry. */
  refetchAccess: () => Promise<unknown>;
}

/** A read that failed for a reason other than access. */
function failed(read: AreaRead<unknown>): boolean {
  return read.isError && classifyRejection(read.error) !== "denied";
}

/** The answer is past the last page, or empty on a later page. */
function overflows(page: TaskListItemPage, current: number): boolean {
  return page.items.length === 0 && (page.total > 0 || current > 1);
}

/** The rows of `page`. */
function rowsOf(page: TaskListItemPage, current: number, busy: boolean): ListArea {
  return {
    kind: "rows",
    items: page.items,
    total: page.total,
    totalPages: Math.max(1, page.totalPages),
    page: current,
    busy,
  };
}

/** When each read last answered or failed, so a retry can tell a new answer from an old one. */
interface Stamps {
  /** The catalog's last failure. */
  catalogError: number;
  /** The list's last answer. */
  listData: number;
  /** The list's last failure. */
  listError: number;
}

function stampsOf({ catalog, list }: ListAreaInputs): Stamps {
  return {
    catalogError: catalog.errorUpdatedAt,
    listData: list.dataUpdatedAt,
    listError: list.errorUpdatedAt,
  };
}

/**
 * A retry is over once it has an outcome: the catalog failed again, or the
 * list (read after the catalog, D21) answered or failed. The catalog answering
 * alone is not the end: the list still has to come back (ui-design §畫面狀態
 * loading（重試）).
 */
function retryOver(started: Stamps, now: Stamps): boolean {
  return (
    now.catalogError > started.catalogError ||
    now.listData > started.listData ||
    now.listError > started.listError
  );
}

/** The list area, before rows: the recheck, the catalog and a failed list read. */
function decidedEarly(
  input: ListAreaInputs,
  retry: () => void,
  retrying: boolean,
): ListArea | null {
  const { outcome, catalog, list, params } = input;
  if (outcome === "failed") {
    return { kind: "error", retry: input.report, retrying: false };
  }
  const lost = outcome === "checking" || (outcome === "idle" && input.refused);
  if (lost && (list.data === undefined || input.fresh)) return { kind: "skeleton" };
  // A retry keeps the error row, with Retry loading, until an answer arrives (S35).
  if (retrying) return { kind: "error", retry, retrying: true };
  if (failed(catalog) && !catalog.isFetching) return { kind: "error", retry, retrying: false };
  if (catalog.data === undefined) return { kind: "skeleton" };
  if (failed(list) && !list.isPlaceholderData) return { kind: "error", retry, retrying: false };
  if (!params.ready || list.data === undefined) return { kind: "skeleton" };
  return null;
}

/** The rows an overflowing answer leaves on screen, and the corrections an answer calls for. */
function usePageCorrections(
  params: TaskListParamsControl,
  page: TaskListItemPage | undefined,
  answered: boolean,
) {
  const current = params.params.page;
  const overflow = answered && page !== undefined && overflows(page, current);
  const [shown, setShown] = useState<TaskListItemPage | null>(null);

  // The rows on screen before an overflowing answer stay until the corrected page arrives.
  if (page !== undefined && !overflow && page !== shown && page.items.length > 0) {
    setShown(page);
  }

  const { correctOverflow, settleLanguage } = params;
  const totalPages = page?.totalPages ?? 0;
  useEffect(() => {
    if (overflow) correctOverflow(totalPages);
  }, [overflow, totalPages, correctOverflow]);
  useEffect(() => {
    if (answered && !overflow) settleLanguage();
  }, [answered, overflow, settleLanguage]);

  return { overflow, shown };
}

/**
 * Retry, and whether a retry is waiting for its answer (S35). New conditions
 * end it, and read a catalog that had failed again, for the list waits for it.
 */
function useRetry(input: ListAreaInputs) {
  const [started, setStarted] = useState<Stamps | null>(null);
  const conditions = JSON.stringify(input.params.params);
  const [seen, setSeen] = useState(conditions);
  if (seen !== conditions) {
    setSeen(conditions);
    setStarted(null);
  }
  const readCatalogAgain = useEffectEvent(() => {
    if (failed(input.catalog)) void input.catalog.refetch();
  });
  useEffect(() => {
    readCatalogAgain();
  }, [conditions]);
  const now = stampsOf(input);
  const { catalog, list, refetchAccess } = input;
  const over = started !== null && retryOver(started, now);
  if (over) setStarted(null);
  // One Retry rereads the catalog, then the list once the catalog has answered (the list
  // waits for it, D21), and New Task's permission with them. After a failed catalog the
  // list was never read and starts by itself; after a failed list it is read again here.
  const retry = () => {
    setStarted(now);
    const listFailed = failed(list);
    void refetchAccess();
    void catalog.refetch().then((result) => {
      if (listFailed && !result.isError) void list.refetch();
    });
  };
  return { retry, retrying: started !== null && !over };
}

/** Decides the list area and makes the corrections an answer calls for. */
export function useListArea(input: ListAreaInputs): ListArea {
  const { params, list } = input;
  const page = list.data?.data;
  const current = params.params.page;
  const answered = page !== undefined && !list.isPlaceholderData && !list.isFetching;
  const { overflow, shown } = usePageCorrections(params, page, answered);
  const { retry, retrying } = useRetry(input);
  const keepsOldRows = useKeepsOldRows({
    isPlaceholderData: list.isPlaceholderData,
    isError: list.isError,
    rowCount: page?.items.length ?? 0,
  });

  const early = decidedEarly(input, retry, retrying);
  if (early !== null) return early;
  if (page === undefined || !keepsOldRows) return { kind: "skeleton" };
  if (overflow) {
    return shown === null ? { kind: "skeleton" } : rowsOf(shown, current, true);
  }
  if (page.total === 0) return { kind: "empty", filtered: params.filtered };
  return rowsOf(page, current, list.isPlaceholderData || list.isFetching);
}
