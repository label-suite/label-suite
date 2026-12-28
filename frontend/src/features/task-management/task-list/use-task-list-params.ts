/**
 * The task list's conditions and its order live in the URL (task-list design decision 8;
 * ui-design §網址上的查詢條件, §網址與 API 參數的換算): `keyword`,
 * `output_type`, `run_stage`, `status`, `sort`, `limit` and `page`. The last two, the
 * tidying of the URL and every write go through `@/lib/use-page-params`; this
 * hook reads the other five and gives the shared hook the rules for them:
 *
 * - Invalid values are dropped and the URL is tidied by replacing the history
 *   entry; parameters it does not know stay as they are (S07, S18–S20).
 * - `output_type` is judged only once the catalog is known; until then it
 *   stays in the URL as it is and nothing is sent (D21).
 * - Every write replaces the history entry (S73); a new keyword, filter or
 *   page size goes back to the first page.
 * - The search box is `@/lib/use-keyword-box`: its text is written after a
 *   300 ms pause, and every other change of a condition takes it along.
 * - The order is no condition: clearing keeps it, and it alone does not make the
 *   list a filtered one (S91, S92; task-list-controls design D5).
 * - A page past the last one is moved to the last page only right after a
 *   language switch (Q25, S66); otherwise the first page is loaded (S20, P1).
 */
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";

import {
  ListTasksAnnotationStage,
  ListTasksSort,
  ListTasksStatus,
  type ListTasksParams,
} from "@/api/generated/label-suite.schemas";
import { readSort, writeSort, type ListSort } from "@/lib/list-sort";
import { SEARCH_DELAY_MS, useKeywordBox, type KeywordComposition } from "@/lib/use-keyword-box";
import {
  readPageParams,
  tidyPageSearch,
  toApiRange,
  usePageParams,
  type PageParams,
  type PageSize,
  type RewriteOwnParams,
} from "@/lib/use-page-params";

export { SEARCH_DELAY_MS };

/** The longest keyword the list accepts (api-contract §listTasks). */
export const KEYWORD_MAX_LENGTH = 200;

/** The two annotation stages a filter can name ("No List Yet" is not one, S46). */
export const RUN_STAGES = Object.values(ListTasksAnnotationStage);

/** An annotation stage the filter can name. */
export type RunStage = (typeof RUN_STAGES)[number];

/** The five task statuses, in the order the filter lists them. */
export const TASK_STATUSES = Object.values(ListTasksStatus);

/** A task status the filter can name. */
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** The columns the list can be sorted by, as the URL and the API name them. */
export const SORT_COLUMNS = ["task_name", "updated_at"] as const;

/** The list's own order: the newest update first. */
export const DEFAULT_SORT: ListSort = { column: "updated_at", direction: "desc" };

/** The URL's names of the conditions and the order. */
const KEYS = {
  keyword: "keyword",
  outputType: "output_type",
  runStage: "run_stage",
  status: "status",
  sort: "sort",
} as const;

/** The parsed conditions. */
export interface TaskListParams {
  /** The keyword, trimmed; empty for none. */
  keyword: string;
  /** The output type key, or null for every type. Unchecked until the catalog is known. */
  outputType: string | null;
  /** The annotation stage, or null for every stage. */
  runStage: RunStage | null;
  /** The status, or null for every status. */
  status: TaskStatus | null;
  /** How the list is sorted. */
  sort: ListSort;
  /** Rows per page. */
  limit: PageSize;
  /** The page, 1-based. */
  page: number;
}

/** The list's own parameters: the keyword, the three filters and the order, without the page. */
type TaskListFilters = Omit<TaskListParams, keyof PageParams>;

function readStage(value: string | null): RunStage | null {
  return RUN_STAGES.find((stage) => stage === value) ?? null;
}

function readStatus(value: string | null): TaskStatus | null {
  return TASK_STATUSES.find((status) => status === value) ?? null;
}

function readKeyword(value: string | null): string {
  return (value ?? "").trim().slice(0, KEYWORD_MAX_LENGTH).trim();
}

/**
 * Reads the conditions from a query string, falling back to the defaults.
 *
 * @param search The URL's query.
 * @param outputTypeKeys The catalog's keys, or null while it is not known; an
 *   output type outside a known catalog counts as not set.
 */
export function readTaskListParams(
  search: URLSearchParams,
  outputTypeKeys: readonly string[] | null,
): TaskListParams {
  const outputType = search.get(KEYS.outputType);
  const knownType =
    outputType !== null &&
    outputType !== "" &&
    (outputTypeKeys === null || outputTypeKeys.includes(outputType));
  return {
    keyword: readKeyword(search.get(KEYS.keyword)),
    outputType: knownType ? outputType : null,
    runStage: readStage(search.get(KEYS.runStage)),
    status: readStatus(search.get(KEYS.status)),
    sort: readSort(search.get(KEYS.sort), SORT_COLUMNS, DEFAULT_SORT),
    ...readPageParams(search),
  };
}

/**
 * Writes the filters and the order over `base`: every one at its default is left out,
 * and parameters the list does not know keep their place.
 */
function writeTaskListFilters(base: URLSearchParams, filters: TaskListFilters): URLSearchParams {
  const search = new URLSearchParams(base);
  const entries: [string, string | null][] = [
    [KEYS.keyword, filters.keyword === "" ? null : filters.keyword],
    [KEYS.outputType, filters.outputType],
    [KEYS.runStage, filters.runStage],
    [KEYS.status, filters.status],
    [KEYS.sort, writeSort(filters.sort, DEFAULT_SORT)],
  ];
  for (const [key, value] of entries) {
    if (value === null) search.delete(key);
    else if (search.get(key) !== value || search.getAll(key).length > 1) search.set(key, value);
  }
  return search;
}

/**
 * The rule that writes `change` over the filters the URL holds, tidying them;
 * with an empty `change` it only tidies.
 *
 * @param outputTypeKeys The catalog's keys, or null while it is not known.
 * @param change The filters to set.
 */
function changeFilters(
  outputTypeKeys: readonly string[] | null,
  change: Partial<TaskListFilters>,
): RewriteOwnParams {
  return (search) =>
    writeTaskListFilters(search, { ...readTaskListParams(search, outputTypeKeys), ...change });
}

/**
 * The query string with every invalid condition dropped (S18–S20). An output
 * type is kept as it is while the catalog is not known.
 *
 * @param search The URL's query.
 * @param outputTypeKeys The catalog's keys, or null while it is not known.
 */
export function tidyTaskListSearch(
  search: URLSearchParams,
  outputTypeKeys: readonly string[] | null,
): URLSearchParams {
  return tidyPageSearch(search, { tidyOwn: changeFilters(outputTypeKeys, {}) });
}

/**
 * The API's parameters for the conditions (ui-design §網址與 API 參數的換算):
 * an empty keyword and the default order are not sent, and the page becomes an
 * offset.
 */
export function toListTasksParams(params: TaskListParams): ListTasksParams {
  const order = writeSort(params.sort, DEFAULT_SORT);
  const sort = Object.values(ListTasksSort).find((each) => each === order);
  return {
    ...(params.keyword === "" ? {} : { keyword: params.keyword }),
    ...(params.outputType === null ? {} : { outputType: params.outputType }),
    ...(params.runStage === null ? {} : { annotationStage: params.runStage }),
    ...(params.status === null ? {} : { status: params.status }),
    ...(sort === undefined ? {} : { sort }),
    ...toApiRange(params),
  };
}

/** Whether any condition that narrows the list is set (the page size is not one). */
export function hasConditions(params: TaskListParams): boolean {
  return (
    params.keyword !== "" ||
    params.outputType !== null ||
    params.runStage !== null ||
    params.status !== null
  );
}

/** Options of {@link useTaskListParams}. */
export interface TaskListParamsOptions {
  /** The output type catalog's keys, or null while the catalog is not known. */
  outputTypeKeys: readonly string[] | null;
}

/** The conditions and the ways to change them. */
export interface TaskListParamsControl {
  /** The parsed conditions. */
  params: TaskListParams;
  /** The URL is tidy and the catalog is known, so the list may be read. */
  ready: boolean;
  /** A keyword, an output type, a stage or a status is applied. */
  filtered: boolean;
  /** 「清除篩選」 shows: a condition is applied, or the box holds more than spaces (S22, S23). */
  showClear: boolean;
  /** The search box's text as typed. */
  text: string;
  /** Takes what the box shows; written, trimmed and from the first page, after {@link SEARCH_DELAY_MS}. */
  setText: (text: string) => void;
  /** The input method's events for the box; a word still being chosen is not written. */
  composition: KeywordComposition;
  /** Sets the output type filter and goes back to the first page. */
  setOutputType: (outputType: string | null) => void;
  /** Sets the annotation stage filter and goes back to the first page. */
  setRunStage: (runStage: RunStage | null) => void;
  /** Sets the status filter and goes back to the first page. */
  setStatus: (status: TaskStatus | null) => void;
  /** Sets the order and goes back to the first page. */
  setSort: (sort: ListSort) => void;
  /** Sets the page size and goes back to the first page. */
  setLimit: (limit: PageSize) => void;
  /** Goes to `page`, 1-based. */
  setPage: (page: number) => void;
  /** Clears the keyword and the three filters and goes back to the first page; keeps the order and the page size. */
  clearFilters: () => void;
  /**
   * Fixes a page past the last one: the last page right after a language
   * switch, the first page otherwise (and always when nothing matches).
   */
  correctOverflow: (totalPages: number) => void;
  /** Ends the one-time "the language was just switched" mark; called once an answer is used. */
  settleLanguage: () => void;
}

/** The setters that change the list's own parameters. */
type FilterSetters = Pick<
  TaskListParamsControl,
  "setOutputType" | "setRunStage" | "setStatus" | "setSort" | "clearFilters"
>;

/**
 * The filter setters of {@link useTaskListParams}.
 *
 * @param change Writes one change of the filters, from the first page.
 * @param setText Sets the box's text.
 */
function useFilterSetters(
  change: (filters: Partial<TaskListFilters>) => void,
  setText: (text: string) => void,
): FilterSetters {
  return {
    setOutputType: useCallback(
      (outputType) => {
        change({ outputType });
      },
      [change],
    ),
    setRunStage: useCallback(
      (runStage) => {
        change({ runStage });
      },
      [change],
    ),
    setStatus: useCallback(
      (status) => {
        change({ status });
      },
      [change],
    ),
    setSort: useCallback(
      (sort) => {
        change({ sort });
      },
      [change],
    ),
    clearFilters: useCallback(() => {
      setText("");
      change({ keyword: "", outputType: null, runStage: null, status: null });
    }, [change, setText]),
  };
}

/** Reads and writes the task list's conditions in the URL. */
export function useTaskListParams({
  outputTypeKeys,
}: TaskListParamsOptions): TaskListParamsControl {
  // Read only: the shared hook makes every write.
  const [search] = useSearchParams();
  const { i18n } = useTranslation("taskList");
  const params = useMemo(
    () => readTaskListParams(search, outputTypeKeys),
    [search, outputTypeKeys],
  );
  const [seenLanguage, setSeenLanguage] = useState(i18n.language);
  const [languageSwitched, setLanguageSwitched] = useState(false);

  // The one-time mark of Q25: only the next answer after a switch may stop on the last page.
  if (i18n.language !== seenLanguage) {
    setSeenLanguage(i18n.language);
    setLanguageSwitched(true);
  }

  const tidyOwn = useMemo(() => changeFilters(outputTypeKeys, {}), [outputTypeKeys]);
  const { isTidy, update } = usePageParams({ tidyOwn });
  const box = useKeywordBox({
    applied: params.keyword,
    apply: (keyword) => {
      update(changeFilters(outputTypeKeys, { keyword }), { page: 1 });
    },
    maxLength: KEYWORD_MAX_LENGTH,
  });
  const { keyword, noteWrite } = box;

  /** Writes one change, the box's text as the keyword unless it sets one. */
  const write = useCallback(
    (filters: Partial<TaskListFilters>, pages: Partial<PageParams>) => {
      noteWrite(filters.keyword);
      update(changeFilters(outputTypeKeys, { keyword, ...filters }), pages);
    },
    [update, outputTypeKeys, keyword, noteWrite],
  );
  const change = useCallback(
    (filters: Partial<TaskListFilters>) => {
      write(filters, { page: 1 });
    },
    [write],
  );

  const filtered = hasConditions(params);
  const setters = useFilterSetters(change, box.setText);

  return {
    params,
    ready: isTidy && outputTypeKeys !== null,
    filtered,
    showClear: filtered || keyword !== "",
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
    correctOverflow: useCallback(
      (totalPages: number) => {
        const page = languageSwitched && totalPages > 0 ? totalPages : 1;
        setLanguageSwitched(false);
        // The keyword already applied in the URL, not the box's waiting text.
        update(tidyOwn, { page });
      },
      [languageSwitched, update, tidyOwn],
    ),
    settleLanguage: useCallback(() => {
      setLanguageSwitched(false);
    }, []),
  };
}
