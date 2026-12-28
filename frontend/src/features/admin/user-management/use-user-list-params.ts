/**
 * The account list's parameters live in the URL (user-management ui-design
 * §URL 狀態; UXC-11): the keyword `q`, `role`, `status` (the API's own values,
 * clarification UI-12), the order `sort` (`<column>.<direction>`; no condition,
 * so clearing the filters keeps it), and the page size `limit` and the page `page`, which
 * `@/lib/use-page-params` reads, writes and converts. That shared hook also
 * tidies the URL and makes every write, replacing the history entry as the
 * prototype's `syncUrlToListState` does; this hook only gives it the rules for
 * the keyword, the two filters and the order. Values outside the allowed set count as not
 * set; defaults are left out of the URL. Parameters this hook does not know
 * stay as they are, and the retired `offset` is dropped. This parameter set is
 * the workspace tab's view state (07-02).
 *
 * The search box's text is the current keyword (#952): it is held here, so
 * every other change (role, status, page size, page, clearing the filters)
 * writes the text the box shows, even while that text still waits for its
 * pause; the URL's `q` is the result of applying it, never its source. The
 * box itself is `@/lib/use-keyword-box`, shared with the task list.
 */
import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";

import { ManagedUserDataRole, ManagedUserDataStatus } from "@/api/generated/label-suite.schemas";
import { readSort, writeSort, type ListSort } from "@/lib/list-sort";
import { SEARCH_DELAY_MS, useKeywordBox, type KeywordComposition } from "@/lib/use-keyword-box";
import {
  readPageParams,
  usePageParams,
  type PageParams,
  type PageSize,
  type RewriteOwnParams,
} from "@/lib/use-page-params";

export { SEARCH_DELAY_MS };

/** The columns the list can be sorted by, as the URL and the API name them. */
const SORT_COLUMNS = ["name", "email", "created_at"] as const;

/** The list's own order: the newest account first. */
export const DEFAULT_SORT: ListSort = { column: "created_at", direction: "desc" };

/** The parsed list parameters. */
export interface UserListParams extends PageParams {
  /** The keyword, trimmed; empty for none. */
  q: string;
  /** The system role filter, or null for every role. */
  role: ManagedUserDataRole | null;
  /** The status filter, or null for the active and the disabled accounts. */
  status: ManagedUserDataStatus | null;
  /** How the list is sorted. */
  sort: ListSort;
}

/** The list's own parameters: the keyword, the two filters and the order, without the page. */
type UserListFilters = Omit<UserListParams, keyof PageParams>;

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
    sort: readSort(search.get("sort"), SORT_COLUMNS, DEFAULT_SORT),
    ...readPageParams(search),
  };
}

/**
 * Writes the keyword, the filters and the order over `base`, leaving every default out.
 * Parameters the list does not know keep their place; the retired `offset` is
 * removed.
 */
function writeUserListFilters(base: URLSearchParams, filters: UserListFilters): URLSearchParams {
  const search = new URLSearchParams(base);
  const entries: [string, string | null][] = [
    ["q", filters.q === "" ? null : filters.q],
    ["role", filters.role],
    ["status", filters.status],
    ["sort", writeSort(filters.sort, DEFAULT_SORT)],
  ];
  for (const [key, value] of entries) {
    if (value === null) search.delete(key);
    else if (search.get(key) !== value || search.getAll(key).length > 1) search.set(key, value);
  }
  search.delete("offset");
  return search;
}

/** The rule that writes `change` over the filters the URL holds, tidying them. */
function changeFilters(change: Partial<UserListFilters>): RewriteOwnParams {
  return (search) => writeUserListFilters(search, { ...readUserListParams(search), ...change });
}

/** The rule that only tidies: the keyword and the filters as the URL holds them. */
const tidyFilters = changeFilters({});

/** The parameters, the current page and the ways to change them. */
export interface UserListParamsControl {
  /** The parsed parameters. */
  params: UserListParams;
  /** The current page, 1-based. */
  page: number;
  /** The box shows a keyword, applied or not yet, or a role or a status filter is set. */
  hasFilters: boolean;
  /** The search box's text as typed; trimmed, it is the current keyword. */
  text: string;
  /** Takes what the box shows; applied, trimmed and from the first page, after {@link SEARCH_DELAY_MS}. */
  setText: (text: string) => void;
  /** The input method's events for the box; a word still being chosen is not written. */
  composition: KeywordComposition;
  /** Sets the role filter, with the box's text as the keyword, and goes back to the first page. */
  setRole: (role: ManagedUserDataRole | null) => void;
  /** Sets the status filter, with the box's text as the keyword, and goes back to the first page. */
  setStatus: (status: ManagedUserDataStatus | null) => void;
  /** Sets the order, with the box's text as the keyword, and goes back to the first page. */
  setSort: (sort: ListSort) => void;
  /** Sets the page size, with the box's text as the keyword, and goes back to the first page. */
  setLimit: (limit: PageSize) => void;
  /** Goes to `page`, 1-based, with the box's text as the keyword. */
  setPage: (page: number) => void;
  /** Clears the keyword and both filters and goes back to the first page; keeps the order and the page size. */
  clearFilters: () => void;
}

/** The setters that change the list's own parameters. */
type FilterSetters = Pick<
  UserListParamsControl,
  "setRole" | "setStatus" | "setSort" | "clearFilters"
>;

/** The filter setters: each goes through `write`, from the first page. */
function useFilterSetters(
  write: (change: Partial<UserListFilters>, pages: Partial<PageParams>) => void,
  setText: (text: string) => void,
): FilterSetters {
  return {
    setRole: useCallback(
      (role) => {
        write({ role }, { page: 1 });
      },
      [write],
    ),
    setStatus: useCallback(
      (status) => {
        write({ status }, { page: 1 });
      },
      [write],
    ),
    setSort: useCallback(
      (sort) => {
        write({ sort }, { page: 1 });
      },
      [write],
    ),
    clearFilters: useCallback(() => {
      setText("");
      write({ q: "", role: null, status: null }, { page: 1 });
    }, [write, setText]),
  };
}

/**
 * Reads and writes the account list's parameters in the URL, and holds the
 * search box's text that the keyword is applied from.
 */
export function useUserListParams(): UserListParamsControl {
  // Read only: the shared hook makes every write.
  const [search] = useSearchParams();
  const params = useMemo(() => readUserListParams(search), [search]);
  const { update } = usePageParams({ tidyOwn: tidyFilters });
  const box = useKeywordBox({
    applied: params.q,
    apply: (q) => {
      update(changeFilters({ q }), { page: 1 });
    },
  });
  const { keyword, noteWrite } = box;

  /** Writes one change, the box's text as the keyword unless it sets one. */
  const write = useCallback(
    (change: Partial<UserListFilters>, pages: Partial<PageParams>) => {
      noteWrite(change.q);
      update(changeFilters({ q: keyword, ...change }), pages);
    },
    [update, keyword, noteWrite],
  );
  const setters = useFilterSetters(write, box.setText);

  return {
    params,
    page: params.page,
    hasFilters: keyword !== "" || params.role !== null || params.status !== null,
    text: box.text,
    setText: box.setText,
    composition: box.composition,
    setPage: useCallback(
      (page: number) => {
        write({}, { page: Math.max(1, page) });
      },
      [write],
    ),
    setLimit: useCallback(
      (limit: PageSize) => {
        write({}, { limit, page: 1 });
      },
      [write],
    ),
    ...setters,
  };
}
