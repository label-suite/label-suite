/**
 * The account list's parameters live in the URL (user-management ui-design
 * §URL 狀態; UXC-11): the keyword `q`, `role`, `status` (the API's own values,
 * clarification UI-12), and the page size `limit` and the page `page`, which
 * `@/lib/use-page-params` reads, writes and converts. Values outside the
 * allowed set count as not set; defaults are left out of the URL; every
 * change replaces the history entry, as the prototype's `syncUrlToListState`
 * does. Parameters this hook does not know stay as they are, and the retired
 * `offset` is dropped. This parameter set is the workspace tab's view state
 * (07-02).
 *
 * The search box's text is the current keyword (#952): it is held here, so
 * every other change (role, status, page size, page, clearing the filters)
 * writes the text the box shows, even while that text still waits for its
 * pause; the URL's `q` is the result of applying it, never its source.
 */
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";
import { useSearchParams } from "react-router";

import { ManagedUserDataRole, ManagedUserDataStatus } from "@/api/generated/label-suite.schemas";
import {
  readPageParams,
  writePageParams,
  type PageParams,
  type PageSize,
} from "@/lib/use-page-params";

/** How long typed text waits after the last keystroke before it is applied. */
export const SEARCH_DELAY_MS = 300;

/** The parsed list parameters. */
export interface UserListParams extends PageParams {
  /** The keyword, trimmed; empty for none. */
  q: string;
  /** The system role filter, or null for every role. */
  role: ManagedUserDataRole | null;
  /** The status filter, or null for every status. */
  status: ManagedUserDataStatus | null;
}

const ROLES: readonly string[] = Object.values(ManagedUserDataRole);
const STATUSES: readonly string[] = Object.values(ManagedUserDataStatus);

function isRole(value: string | null): value is ManagedUserDataRole {
  return value !== null && ROLES.includes(value);
}

function isStatus(value: string | null): value is ManagedUserDataStatus {
  return value !== null && STATUSES.includes(value);
}

/** Reads the parameters from a query string, falling back to the defaults. */
export function readUserListParams(search: URLSearchParams): UserListParams {
  const role = search.get("role");
  const status = search.get("status");
  return {
    q: (search.get("q") ?? "").trim(),
    role: isRole(role) ? role : null,
    status: isStatus(status) ? status : null,
    ...readPageParams(search),
  };
}

/**
 * Writes the parameters over `base`, leaving every default out. Parameters
 * the list does not know keep their place; the retired `offset` is removed.
 */
export function writeUserListParams(
  base: URLSearchParams,
  params: UserListParams,
): URLSearchParams {
  const search = new URLSearchParams(base);
  const entries: [string, string | null][] = [
    ["q", params.q === "" ? null : params.q],
    ["role", params.role],
    ["status", params.status],
  ];
  for (const [key, value] of entries) {
    if (value === null) search.delete(key);
    else if (search.get(key) !== value || search.getAll(key).length > 1) search.set(key, value);
  }
  search.delete("offset");
  return writePageParams(search, params);
}

/** The parameters, the current page and the ways to change them. */
export interface UserListParamsControl {
  /** The parsed parameters. */
  params: UserListParams;
  /** The current page, 1-based. */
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

/** The setters of {@link useUserListParams}: each writes one change through `update`. */
type ParamSetters = Pick<
  UserListParamsControl,
  "setRole" | "setStatus" | "setLimit" | "setPage" | "clearFilters"
>;

function useParamSetters(
  update: (change: Partial<UserListParams>) => void,
  setText: (text: string) => void,
): ParamSetters {
  return {
    setRole: useCallback(
      (role) => {
        update({ role, page: 1 });
      },
      [update],
    ),
    setStatus: useCallback(
      (status) => {
        update({ status, page: 1 });
      },
      [update],
    ),
    setLimit: useCallback(
      (limit) => {
        update({ limit, page: 1 });
      },
      [update],
    ),
    setPage: useCallback(
      (page) => {
        update({ page: Math.max(1, page) });
      },
      [update],
    ),
    clearFilters: useCallback(() => {
      setText("");
      update({ q: "", role: null, status: null, page: 1 });
    }, [update, setText]),
  };
}

/** Replaces the URL with its tidy form once, on entry and whenever it is not tidy. */
function useTidyUrl(search: URLSearchParams, setSearch: ReturnType<typeof useSearchParams>[1]) {
  const tidy = useMemo(() => writeUserListParams(search, readUserListParams(search)), [search]);
  const isTidy = tidy.toString() === search.toString();
  useEffect(() => {
    if (!isTidy) setSearch(tidy, { replace: true });
  }, [isTidy, tidy, setSearch]);
}

/** Holds the search box's text; trimmed, it is the current keyword. */
function useKeywordText(q: string) {
  const [text, setText] = useState(q);
  const [seenQuery, setSeenQuery] = useState(q);
  const keyword = text.trim();

  // A keyword changed from outside (going back) replaces the box's text. Only
  // a real change of the URL's `q` since the last render counts, so the
  // hook's own writes, which carry the box's text, never send it back
  // (React's "adjust state on a prop change" pattern, without an effect).
  if (q !== seenQuery) {
    setSeenQuery(q);
    if (q !== keyword) setText(q);
  }
  return { text, setText, keyword };
}

/** Applies the typed `keyword` through `apply` once it has paused for {@link SEARCH_DELAY_MS}. */
function useApplyKeywordAfterPause(
  keyword: string,
  q: string,
  apply: (keyword: string) => void,
): void {
  // Not a dependency of the pause below: a new `apply` after any write must
  // not restart a pause that is already running.
  const applyKeyword = useEffectEvent(apply);

  useEffect(() => {
    if (keyword === q) return;
    const timer = window.setTimeout(() => {
      applyKeyword(keyword);
    }, SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [keyword, q]);
}

/**
 * Reads and writes the account list's parameters in the URL, and holds the
 * search box's text that the keyword is applied from.
 */
export function useUserListParams(): UserListParamsControl {
  const [search, setSearch] = useSearchParams();
  const params = useMemo(() => readUserListParams(search), [search]);
  const box = useKeywordText(params.q);
  useTidyUrl(search, setSearch);

  /** Writes one change, with the box's text as the keyword unless the change sets one. */
  const update = useCallback(
    (change: Partial<UserListParams>) => {
      setSearch(
        (previous) =>
          writeUserListParams(previous, {
            ...readUserListParams(previous),
            q: box.keyword,
            ...change,
          }),
        { replace: true },
      );
    },
    [setSearch, box.keyword],
  );
  useApplyKeywordAfterPause(box.keyword, params.q, (applied) => {
    update({ q: applied, page: 1 });
  });
  const setters = useParamSetters(update, box.setText);

  return {
    params,
    page: params.page,
    hasFilters: params.q !== "" || params.role !== null || params.status !== null,
    text: box.text,
    setText: box.setText,
    ...setters,
  };
}
