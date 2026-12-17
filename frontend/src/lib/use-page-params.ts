/**
 * The one place that reads, tidies, writes and converts a paged list's `page`
 * and `limit` URL parameters (frontend-agent-rules F4, api-agent-rules A3):
 *
 * - The URL holds `page` (1-based) and `limit`; it never holds `offset`.
 * - The defaults (first page, 20 rows) are left out of the URL.
 * - Writing keeps parameters it does not know, in their place, and collapses a
 *   repeated `page` or `limit` into one.
 * - `offset = (page - 1) * limit` is computed only in {@link toApiRange}.
 *
 * A list that shares its URL with another paged list, or sits on a page with
 * its own tabs, names its parameters with a prefix (`mm_` → `mm_page`,
 * `mm_limit`); the rules are the same.
 *
 * What to do with a page past the last one is each page's own decision.
 */
import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";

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

/** Options of {@link usePageParams}. */
export interface PageParamsOptions {
  /** Put before `page` and `limit` in the URL (`mm_` → `mm_page`, `mm_limit`); none by default. */
  prefix?: string;
}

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

/** The page parameters and the ways to change them. */
export interface PageParamsControl {
  /** The page and page size read from the URL. */
  params: PageParams;
  /** The API range of {@link params}. */
  range: ApiRange;
  /** Goes to `page` (1-based, never below 1), keeping the page size. */
  setPage: (page: number) => void;
  /** Sets the page size and goes back to the first page. */
  setLimit: (limit: PageSize) => void;
}

/**
 * Reads and writes `page` and `limit` in the URL; every write replaces the history entry.
 *
 * @param options `prefix` names the parameters `<prefix>page` and `<prefix>limit`.
 */
export function usePageParams(options: PageParamsOptions = {}): PageParamsControl {
  const prefix = options.prefix ?? "";
  const [search, setSearch] = useSearchParams();
  const params = useMemo(() => readPageParams(search, prefix), [search, prefix]);
  const range = useMemo(() => toApiRange(params), [params]);
  const write = useCallback(
    (change: Partial<PageParams>) => {
      setSearch(
        (previous) =>
          writePageParams(previous, { ...readPageParams(previous, prefix), ...change }, prefix),
        {
          replace: true,
        },
      );
    },
    [setSearch, prefix],
  );
  const setPage = useCallback(
    (page: number) => {
      write({ page: Math.max(1, page) });
    },
    [write],
  );
  const setLimit = useCallback(
    (limit: PageSize) => {
      write({ limit, page: 1 });
    },
    [write],
  );
  return { params, range, setPage, setLimit };
}
