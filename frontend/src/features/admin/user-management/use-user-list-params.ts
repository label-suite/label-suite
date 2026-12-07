/**
 * The account list's parameters live in the URL (user-management ui-design
 * §URL 狀態; UXC-11): the keyword `q`, `role`, `status` (the API's own values,
 * clarification UI-12), the page size `limit` and the start `offset`. Values
 * outside the allowed set count as not set; defaults are left out of the
 * URL; every change replaces the history entry, as the prototype's
 * `syncUrlToListState` does. This parameter set is the workspace tab's view
 * state (07-02).
 *
 * The search box's text is the current keyword (#952): it is held here, so
 * every other change (role, status, page size, page, clearing the filters)
 * writes the text the box shows, even while that text still waits for its
 * pause; the URL's `q` is the result of applying it, never its source.
 */
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { ManagedUserDataRole, ManagedUserDataStatus } from "@/api/generated/label-suite.schemas";

/** How long typed text waits after the last keystroke before it is applied. */
export const SEARCH_DELAY_MS = 300;

/** The page sizes the select offers; the first is the default. */
export const PAGE_SIZES = [20, 50, 100] as const;

export type PageSize = (typeof PAGE_SIZES)[number];

/** The parsed list parameters. */
export interface UserListParams {
  /** The keyword, trimmed; empty for none. */
  q: string;
  /** The system role filter, or null for every role. */
  role: ManagedUserDataRole | null;
  /** The status filter, or null for every status. */
  status: ManagedUserDataStatus | null;
  /** Rows per page. */
  limit: PageSize;
  /** Rows skipped before the first one shown. */
  offset: number;
}

const ROLES: readonly string[] = Object.values(ManagedUserDataRole);
const STATUSES: readonly string[] = Object.values(ManagedUserDataStatus);

function isRole(value: string | null): value is ManagedUserDataRole {
  return value !== null && ROLES.includes(value);
}

function isStatus(value: string | null): value is ManagedUserDataStatus {
  return value !== null && STATUSES.includes(value);
}

function readLimit(value: string | null): PageSize {
  return PAGE_SIZES.find((size) => String(size) === value) ?? PAGE_SIZES[0];
}

function readOffset(value: string | null): number {
  const offset = Number(value ?? "0");
  return Number.isInteger(offset) && offset > 0 ? offset : 0;
}

/** Reads the parameters from a query string, falling back to the defaults. */
export function readUserListParams(search: URLSearchParams): UserListParams {
  const role = search.get("role");
  const status = search.get("status");
  return {
    q: (search.get("q") ?? "").trim(),
    role: isRole(role) ? role : null,
    status: isStatus(status) ? status : null,
    limit: readLimit(search.get("limit")),
    offset: readOffset(search.get("offset")),
  };
}

/** Writes the parameters as a query string, leaving every default out. */
function writeUserListParams(params: UserListParams): URLSearchParams {
  const search = new URLSearchParams();
  if (params.q !== "") search.set("q", params.q);
  if (params.role !== null) search.set("role", params.role);
  if (params.status !== null) search.set("status", params.status);
  if (params.limit !== PAGE_SIZES[0]) search.set("limit", String(params.limit));
  if (params.offset > 0) search.set("offset", String(params.offset));
  return search;
}

/** The parameters, the current page and the ways to change them. */
export interface UserListParamsControl {
  /** The parsed parameters. */
  params: UserListParams;
  /** The current page, 1-based, from the offset and the page size. */
  page: number;
  /** A keyword, a role or a status filter is set. */
  hasFilters: boolean;
  /** The search box's text as typed; trimmed, it is the current keyword. */
  text: string;
  /** Takes what the box shows; applied, trimmed and from the first page, after {@link SEARCH_DELAY_MS}. */
  setText: (text: string) => void;
  /** Sets the role filter, with the box's text as the keyword, and goes back to the first page. */
  setRole: (role: ManagedUserDataRole | null) => void;
  /** Sets the status filter, with the box's text as the keyword, and goes back to the first page. */
  setStatus: (status: ManagedUserDataStatus | null) => void;
  /** Sets the page size, with the box's text as the keyword, and goes back to the first page. */
  setLimit: (limit: PageSize) => void;
  /** Goes to `page`, 1-based, with the box's text as the keyword. */
  setPage: (page: number) => void;
  /** Clears the keyword and both filters and goes back to the first page; keeps the page size. */
  clearFilters: () => void;
}

/**
 * Reads and writes the account list's parameters in the URL, and holds the
 * search box's text that the keyword is applied from.
 */
export function useUserListParams(): UserListParamsControl {
  const [search, setSearch] = useSearchParams();
  const params = useMemo(() => readUserListParams(search), [search]);
  const [text, setText] = useState(params.q);
  const [seenQuery, setSeenQuery] = useState(params.q);
  const keyword = text.trim();

  // A keyword changed from outside (going back) replaces the box's text. Only
  // a real change of the URL's `q` since the last render counts, so the
  // hook's own writes, which carry the box's text, never send it back
  // (React's "adjust state on a prop change" pattern, without an effect).
  if (params.q !== seenQuery) {
    setSeenQuery(params.q);
    if (params.q !== keyword) setText(params.q);
  }

  /** Writes one change, with the box's text as the keyword unless the change sets one. */
  const update = useCallback(
    (change: Partial<UserListParams>) => {
      setSearch(
        (previous) =>
          writeUserListParams({ ...readUserListParams(previous), q: keyword, ...change }),
        { replace: true },
      );
    },
    [setSearch, keyword],
  );

  // Not a dependency of the pause below: a new `update` after any write must
  // not restart a pause that is already running.
  const applyKeyword = useEffectEvent((applied: string) => {
    update({ q: applied, offset: 0 });
  });

  useEffect(() => {
    if (keyword === params.q) return;
    const timer = window.setTimeout(() => {
      applyKeyword(keyword);
    }, SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [keyword, params.q]);

  return {
    params,
    page: Math.floor(params.offset / params.limit) + 1,
    hasFilters: params.q !== "" || params.role !== null || params.status !== null,
    text,
    setText,
    setRole: useCallback(
      (role) => {
        update({ role, offset: 0 });
      },
      [update],
    ),
    setStatus: useCallback(
      (status) => {
        update({ status, offset: 0 });
      },
      [update],
    ),
    setLimit: useCallback(
      (limit) => {
        update({ limit, offset: 0 });
      },
      [update],
    ),
    setPage: useCallback(
      (page) => {
        update({ offset: (Math.max(1, page) - 1) * params.limit });
      },
      [update, params.limit],
    ),
    clearFilters: useCallback(() => {
      setText("");
      update({ q: "", role: null, status: null, offset: 0 });
    }, [update]),
  };
}
