/**
 * The account list as one value (user-management ui-design §畫面狀態): the
 * skeleton on the first read only; after that a change of page or filter
 * keeps the old rows and marks the table busy. A refusal for lack of access
 * (`403 PERMISSION_DENIED`) is reported to the caller and shows nothing; any
 * other failure is the error state with Retry. A page past the last page is moved back to the
 * first page (ui-design §URL 狀態), also after the last row of the last page
 * is deleted; the old rows or the skeleton stay until then.
 */
import { keepPreviousData } from "@tanstack/react-query";
import { useEffect } from "react";

import { classifyRejection, traceIdOf } from "@/api/api-error";
import { useListUsers } from "@/api/generated/label-suite";
import type { ListUsersParams, ManagedUserData } from "@/api/generated/label-suite.schemas";
import { toApiRange } from "@/lib/use-page-params";

import type { UserListParams } from "./use-user-list-params";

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
      /** This page's rows, newest first. */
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

function apiParams({ q, role, status, ...pageParams }: UserListParams): ListUsersParams {
  return {
    ...(q === "" ? {} : { q }),
    ...(role === null ? {} : { role }),
    ...(status === null ? {} : { status }),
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
  const pastLastPage = page !== undefined && page.items.length === 0 && page.total > 0;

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
  if (page === undefined || pastLastPage) {
    return { status: "loading" };
  }
  return {
    status: "ready",
    users: page.items,
    total: page.total,
    pageCount: Math.max(1, page.totalPages),
    busy: query.isPlaceholderData || query.isFetching,
  };
}
