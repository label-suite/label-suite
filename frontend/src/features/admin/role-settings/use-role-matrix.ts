/**
 * The saved matrix as one value (role-settings ui-design §資料來源, §畫面狀態;
 * design D11, D16). Four states besides ready, told apart by the error's
 * `code` only, never its words:
 * - loading: the first read, or access was lost and the session is rechecked;
 * - denied: refused for lack of access while still a system administrator;
 * - loadError: any other failure (network, 5xx), with the failed read's trace
 *   id; a retry keeps the banner, marks 重試 busy and sends no notice (Q15);
 * - storedInvalid: `409 ADMIN_ROLE_MATRIX_STORED_INVALID`, whose `message` is
 *   both the banner title and a notice, sent again on every refused read.
 * The read is not repeated on window focus or reconnect: only 重試, 重新載入
 * and a save that changed something read it again.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import { classifyRejection, isApiError, isAuthError, traceIdOf } from "@/api/api-error";
import { useGetRoleMatrix } from "@/api/generated/label-suite";
import type { RoleMatrixData } from "@/api/generated/label-suite.schemas";

import type { Notify } from "../notice";
import { useAccessLoss } from "../use-access-loss";
import { isRoleSettingsRead } from "./role-matrix-reads";

/** The code of a saved matrix the backend refuses to show. */
export const STORED_INVALID = "ADMIN_ROLE_MATRIX_STORED_INVALID";

/** A banner's way to read the matrix again. */
export interface MatrixRetry {
  /** Reads the matrix again. */
  retry: () => void;
  /** A read started by `retry` is on the way. */
  retrying: boolean;
}

/** The matrix's state. */
export type RoleMatrixState =
  | { status: "loading" }
  | { status: "denied" }
  | ({ status: "loadError"; traceId: string | null } & MatrixRetry)
  | ({ status: "storedInvalid"; message: string } & MatrixRetry)
  | { status: "ready"; matrix: RoleMatrixData };

/** Options of {@link useRoleMatrix}. */
export interface RoleMatrixOptions {
  /** Shows a toast in the shell. */
  notify: Notify;
  /** Asks the session again; resolves true when the person is still a system administrator. */
  recheck: () => Promise<boolean>;
}

/** What {@link useRoleMatrix} gives back. */
export interface RoleMatrix {
  /** The matrix's state. */
  state: RoleMatrixState;
  /** Reports a refusal for lack of access from any of the page's requests. */
  reportAccessLost: () => void;
  /**
   * Shows the stored-invalid state with `message` until the next read answers
   * (a save that met a saved matrix gone bad, Q21); the caller sends the notice.
   */
  markStoredInvalid: (message: string) => void;
  /** Reads the matrix again for 重新載入; resolves with the fresh matrix, or null when the read failed (the cached one is never returned). */
  reload: () => Promise<RoleMatrixData | null>;
  /** A read is on the way. */
  reading: boolean;
}

/** Whether `error` is a refusal for lack of access (`403 PERMISSION_DENIED`, or a `401` left over). */
export function isAccessLoss(error: unknown): boolean {
  return classifyRejection(error) === "denied" || isAuthError(error);
}

/** Reads the saved matrix and follows a lost access. */
export function useRoleMatrix({ notify, recheck }: RoleMatrixOptions): RoleMatrix {
  const access = useAccessLoss({ clears: isRoleSettingsRead, recheck });
  const query = useGetRoleMatrix({
    query: { enabled: !access.lost, refetchOnWindowFocus: false, refetchOnReconnect: false },
  });
  const { errorUpdateCount, refetch, isFetching, isSuccess } = query;
  // A read started from an error that never had data resets the query to
  // pending; the last error stays on screen until that read answers (Q15).
  const [lastError, setLastError] = useState<unknown>(null);
  useEffect(() => {
    if (query.error !== null) setLastError(query.error);
    else if (isSuccess) setLastError(null);
  }, [query.error, isSuccess]);
  const error = query.error ?? (isFetching ? lastError : null);
  const denied = query.error !== null && isAccessLoss(query.error);
  const refused = isApiError(error) && error.code === STORED_INVALID ? error.message : null;
  // The refusal outlives a failed re-read (a 5xx keeps the old data and swaps
  // the error): it ends only when a read succeeds, so the cached matrix never
  // comes back to be edited (06-02 §讀回的矩陣不合法時).
  const [kept, setKept] = useState<string | null>(null);
  useEffect(() => {
    if (refused !== null) setKept(refused);
    else if (isSuccess) setKept(null);
  }, [refused, isSuccess]);

  const { report } = access;
  useEffect(() => {
    if (denied) report();
  }, [denied, report]);

  // One notice per refused read: errorUpdateCount grows with each one.
  const notified = useRef(0);
  useEffect(() => {
    if (refused !== null && errorUpdateCount !== notified.current) {
      notified.current = errorUpdateCount;
      notify({ variant: "error", message: refused });
    }
  }, [refused, errorUpdateCount, notify]);

  const [override, setOverride] = useState<string | null>(null);
  const retry = () => {
    void refetch().then((result) => {
      if (result.isSuccess) setOverride(null);
    });
  };
  const state = matrixState({
    lost: access.lost || denied,
    stillAllowed: access.stillAllowed,
    error,
    storedInvalid: refused ?? kept ?? override,
    retry: { retry, retrying: isFetching },
    data: query.data?.data,
  });
  const reload = useCallback(async () => {
    const result = await refetch();
    return result.isSuccess ? result.data.data : null;
  }, [refetch]);
  return {
    state,
    reportAccessLost: report,
    markStoredInvalid: setOverride,
    reload,
    reading: isFetching,
  };
}

/** The inputs of {@link matrixState}. */
interface MatrixStateInput {
  lost: boolean;
  stillAllowed: boolean;
  error: unknown;
  storedInvalid: string | null;
  retry: MatrixRetry;
  data: RoleMatrixData | undefined;
}

/** Folds the query into one of the five states. */
function matrixState(input: MatrixStateInput): RoleMatrixState {
  if (input.lost) return input.stillAllowed ? { status: "denied" } : { status: "loading" };
  if (input.storedInvalid !== null) {
    return { status: "storedInvalid", message: input.storedInvalid, ...input.retry };
  }
  // After a conflict a failed re-read keeps the last matrix on screen (the
  // draft and the conflict banner stay, Q15); only a read that never had data
  // is a load error. The stored-invalid state above wins over both.
  if (input.error !== null && input.data === undefined) {
    return { status: "loadError", traceId: traceIdOf(input.error), ...input.retry };
  }
  if (input.data === undefined) return { status: "loading" };
  return { status: "ready", matrix: input.data };
}
