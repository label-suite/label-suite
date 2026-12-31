/**
 * The one place that reads, tidies, writes and converts a paged list's `page`
 * and `limit` URL parameters (frontend-agent-rules F4, api-agent-rules A3):
 *
 * - The URL holds `page` (1-based) and `limit`; it never holds `offset`.
 * - The defaults (first page, 20 rows) are left out of the URL.
 * - Writing keeps parameters it does not know, in their place, and collapses a
 *   repeated `page` or `limit` into one.
 * - `offset = (page - 1) * limit` is computed only in {@link toApiRange}.
 * - {@link usePageParams} replaces the URL with its tidy form on entry and
 *   whenever it is not tidy.
 *
 * A list's own parameters (filters, a keyword, a retired parameter) change in
 * the same write as the page. This module does not know them: the list passes
 * functions that rewrite them ({@link RewriteOwnParams}).
 *
 * A list that shares its URL with another paged list, or sits on a page with
 * its own tabs, names its parameters with a prefix (`mm_` → `mm_page`,
 * `mm_limit`); the rules are the same.
 *
 * What to do with a page past the last one is each page's own decision.
 */
import { useCallback, useEffect, useMemo } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";

/** The page sizes a list offers; the first is the default. */
export const PAGE_SIZES = [20, 50, 100] as const;

/** One of {@link PAGE_SIZES}. */
export type PageSize = (typeof PAGE_SIZES)[number];

/** The page size used when the URL names none or an invalid one. */
export const DEFAULT_PAGE_SIZE: PageSize = PAGE_SIZES[0];

/** The page and page size held in the URL. */
export interface PageParams {
  /** The page, 1-based. */
  page: number;
  /** Rows per page. */
  limit: PageSize;
}

/** The range a list API takes. */
export interface ApiRange {
  /** Rows per page. */
  limit: number;
  /** Rows to skip. */
  offset: number;
}

const PAGE_KEY = "page";
const LIMIT_KEY = "limit";

/**
 * Rewrites a list's own URL parameters: takes the URL's query and returns the
 * query to write, without changing its input. It leaves the page and page-size
 * parameters alone; the shared hook writes those.
 */
export type RewriteOwnParams = (search: URLSearchParams) => URLSearchParams;

/** Options of {@link usePageParams}. */
export interface PageParamsOptions {
  /** Put before `page` and `limit` in the URL (`mm_` → `mm_page`, `mm_limit`); none by default. */
  prefix?: string;
  /**
   * Tidies the list's own parameters, in the same write that tidies the page.
   * Tidying twice must give the same query as tidying once. Default: unchanged.
   */
  tidyOwn?: RewriteOwnParams;
  /** Rewrites the list's own parameters whenever `setPage` or `setLimit` writes. Default: `tidyOwn`. */
  writeOwn?: RewriteOwnParams;
}

/** The own-parameter rule of a list that has none. */
const keepOwn: RewriteOwnParams = (search) => search;

function readLimit(value: string | null): PageSize {
  return PAGE_SIZES.find((size) => String(size) === value) ?? DEFAULT_PAGE_SIZE;
}

function readPage(value: string | null): number {
  if (value === null || !/^\d+$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

/**
 * Reads `page` and `limit` from a query string; anything invalid becomes the
 * default. A leading zero does not make a page invalid (`007` is page 7).
 *
 * @param search The URL's query.
 * @param prefix Put before both parameter names; none by default.
 */
export function readPageParams(search: URLSearchParams, prefix = ""): PageParams {
  return {
    page: readPage(search.get(prefix + PAGE_KEY)),
    limit: readLimit(search.get(prefix + LIMIT_KEY)),
  };
}

/**
 * Writes `params` over `base` without changing `base`: a default is left out,
 * and every other parameter keeps its place.
 *
 * @param base The URL's query.
 * @param params The page and page size to write.
 * @param prefix Put before both parameter names; none by default.
 */
export function writePageParams(
  base: URLSearchParams,
  params: PageParams,
  prefix = "",
): URLSearchParams {
  const search = new URLSearchParams(base);
  const entries: [string, string | null][] = [
    [prefix + LIMIT_KEY, params.limit === DEFAULT_PAGE_SIZE ? null : String(params.limit)],
    [prefix + PAGE_KEY, params.page === 1 ? null : String(params.page)],
  ];
  for (const [key, value] of entries) {
    if (value === null) search.delete(key);
    else if (search.get(key) !== value || search.getAll(key).length > 1) search.set(key, value);
  }
  return search;
}

/**
 * The API range of a page: `offset = (page - 1) * limit`.
 *
 * @param params The page and page size.
 */
export function toApiRange(params: PageParams): ApiRange {
  return { limit: params.limit, offset: (params.page - 1) * params.limit };
}

/**
 * The tidy form of a query: the list's own parameters and the page together.
 *
 * @param search The URL's query; not changed.
 * @param options The parameters' prefix and the list's own tidying rule.
 */
export function tidyPageSearch(
  search: URLSearchParams,
  { prefix, tidyOwn = keepOwn }: Pick<PageParamsOptions, "prefix" | "tidyOwn"> = {},
): URLSearchParams {
  return writePageParams(tidyOwn(search), readPageParams(search, prefix), prefix);
}

/** The page parameters and the ways to change them. */
export interface PageParamsControl {
  /** The page and page size read from the URL. */
  params: PageParams;
  /** The API range of {@link params}. */
  range: ApiRange;
  /** The URL is in its tidy form; false in the render before the tidying write lands. */
  isTidy: boolean;
  /** Goes to `page` (1-based, never below 1), keeping the page size. */
  setPage: (page: number) => void;
  /** Sets the page size and goes back to the first page. */
  setLimit: (limit: PageSize) => void;
  /** Writes the list's own parameters and the given page changes in one replacing write. */
  update: (rewriteOwn: RewriteOwnParams, pages: Partial<PageParams>) => void;
}

/**
 * Reads and writes `page` and `limit` in the URL, and tidies the URL; every
 * write replaces the history entry. A write starts from the URL of the latest
 * render, so two writes made in the same round do not add up: change
 * everything one action changes in a single {@link PageParamsControl.update}.
 *
 * @param options The parameters' prefix and the rules for the list's own
 *   parameters; keep the rules stable between renders (module level or memoized).
 */
export function usePageParams({
  prefix = "",
  tidyOwn = keepOwn,
  writeOwn = tidyOwn,
}: PageParamsOptions = {}): PageParamsControl {
  const [search, setSearch] = useSearchParams();
  const params = useMemo(() => readPageParams(search, prefix), [search, prefix]);
  const range = useMemo(() => toApiRange(params), [params]);
  const tidy = useMemo(
    () => tidyPageSearch(search, { prefix, tidyOwn }),
    [search, prefix, tidyOwn],
  );
  // Computed while rendering, not held in state: a list that reads only from a
  // tidy URL must not see one render of the untidied conditions.
  const isTidy = tidy.toString() === search.toString();

  // Tidying is no move: the place on the page the address names stays.
  const navigate = useNavigate();
  const { hash } = useLocation();
  useEffect(() => {
    if (!isTidy) void navigate({ search: tidy.toString(), hash }, { replace: true });
  }, [isTidy, tidy, hash, navigate]);

  const update = useCallback(
    (rewriteOwn: RewriteOwnParams, pages: Partial<PageParams>) => {
      setSearch(
        (previous) =>
          writePageParams(
            rewriteOwn(previous),
            { ...readPageParams(previous, prefix), ...pages },
            prefix,
          ),
        { replace: true },
      );
    },
    [setSearch, prefix],
  );
  const setPage = useCallback(
    (page: number) => {
      update(writeOwn, { page: Math.max(1, page) });
    },
    [update, writeOwn],
  );
  const setLimit = useCallback(
    (limit: PageSize) => {
      update(writeOwn, { limit, page: 1 });
    },
    [update, writeOwn],
  );
  return { params, range, isTidy, setPage, setLimit, update };
}
