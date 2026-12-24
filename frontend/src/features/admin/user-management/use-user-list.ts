/**
 * The account list as one value (user-management ui-design §畫面狀態): the
 * skeleton on the first read, and whenever there are no rows to keep; a
 * change of page or filter keeps the old rows and marks the table busy. Only
 * the answer for the current parameters may say that nothing matches or that
 * the page is past the last one. A refusal for lack of access
 * (`403 PERMISSION_DENIED`) is reported to the caller and shows nothing; any
 * other failure is the error state with Retry. A page past the last page is moved back to the
 * first page (ui-design §URL 狀態), also after the last row of the last page
 * is deleted; the old rows or the skeleton stay until then.
 */
import { keepPreviousData } from "@tanstack/react-query";
import { useEffect } from "react";

import { classifyRejection, traceIdOf } from "@/api/api-error";
import { useListUsers } from "@/api/generated/label-suite";
import {
  ListUsersSort,
  type ListUsersParams,
  type ManagedUserData,
} from "@/api/generated/label-suite.schemas";
import { writeSort } from "@/lib/list-sort";
import { useKeepsOldRows } from "@/lib/use-keeps-old-rows";
import { toApiRange } from "@/lib/use-page-params";

import { DEFAULT_SORT, type UserListParams } from "./use-user-list-params";

/** The list's state. */
export type UserListState =
  | {
      /** The first read has not answered, or access was lost and nothing is shown. */
      status: "loading";
    }
  | {
      /** The read failed for a reason other than access. */
      status: "error";
      /** Reads the list again. */
      retry: () => void;
      /** The failed read's trace id, or null when there is none to show. */
      traceId: string | null;
    }
  | {
      /** Rows to show (possibly none). */
      status: "ready";
      /** This page's rows, in the order asked for. */
      users: ManagedUserData[];
      /** Every match across all pages. */
      total: number;
      /** How many pages the matches fill; at least 1. */
      pageCount: number;
      /** A newer read is on the way; the rows are the previous answer. */
      busy: boolean;
    };

/** Options of {@link useUserList}. */
export interface UserListOptions {
  /** The parameters from the URL. */
  params: UserListParams;
  /** False once access is lost: nothing more is read. */
  enabled: boolean;
  /** Called when the read is refused for lack of access. */
  onAccessLost: () => void;
  /** Moves to another page (used to leave a page past the last page). */
  onPageChange: (page: number) => void;
}

/** The API's parameters; defaults, the order among them, are not sent. */
function apiParams({ q, role, status, sort, ...pageParams }: UserListParams): ListUsersParams {
  const order = writeSort(sort, DEFAULT_SORT);
  const sent = Object.values(ListUsersSort).find((each) => each === order);
  return {
    ...(q === "" ? {} : { q }),
    ...(role === null ? {} : { role }),
    ...(status === null ? {} : { status }),
    ...(sent === undefined ? {} : { sort: sent }),
    ...toApiRange(pageParams),
  };
}

/** Reads one page of the account list for the URL's parameters. */
export function useUserList({
  params,
  enabled,
  onAccessLost,
  onPageChange,
}: UserListOptions): UserListState {
  const query = useListUsers(apiParams(params), {
    query: { enabled, placeholderData: keepPreviousData },
  });
  const { error, data, refetch } = query;
  const denied = classifyRejection(error) === "denied";
  const page = data?.data;
  const rowCount = page?.items.length ?? 0;
  const { isPlaceholderData, isError } = query;
  const pastLastPage = page !== undefined && !isPlaceholderData && rowCount === 0 && page.total > 0;
  const keepsOldRows = useKeepsOldRows({ isPlaceholderData, isError, rowCount });

  useEffect(() => {
    if (denied) onAccessLost();
  }, [denied, onAccessLost]);

  useEffect(() => {
    if (pastLastPage) onPageChange(1);
  }, [pastLastPage, page, onPageChange]);

  if (!enabled || denied) {
    return { status: "loading" };
  }
  if (error !== null && !query.isFetching) {
    return {
      status: "error",
      retry: () => {
        void refetch();
      },
      traceId: traceIdOf(error),
    };
  }
  if (page === undefined || pastLastPage || !keepsOldRows) {
    return { status: "loading" };
  }
  return {
    status: "ready",
    users: page.items,
    total: page.total,
    pageCount: Math.max(1, page.totalPages),
    busy: isPlaceholderData || query.isFetching,
  };
}
