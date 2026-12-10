/**
 * The task list's six conditions live in the URL (task-list design decision 8;
 * ui-design §網址上的查詢條件, §網址與 API 參數的換算): `keyword`,
 * `output_type`, `run_stage`, `status`, `limit` and `page`. This hook is the
 * one place that reads and writes them:
 *
 * - Invalid values are dropped and the URL is tidied by replacing the history
 *   entry; parameters it does not know stay as they are (S07, S18–S20).
 * - `output_type` is judged only once the catalog is known; until then it
 *   stays in the URL as it is and nothing is sent (D21).
 * - Every write replaces the history entry (S73); a new keyword, filter or
 *   page size goes back to the first page.
 * - The search box's text is held here and written after a 300 ms pause.
 * - A page past the last one is moved to the last page only right after a
 *   language switch (Q25, S66); otherwise the first page is loaded (S20, P1).
 */
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";

import {
  ListTasksAnnotationStage,
  ListTasksStatus,
  type ListTasksParams,
} from "@/api/generated/label-suite.schemas";

/** How long typed text waits after the last keystroke before it is written. */
export const SEARCH_DELAY_MS = 300;

/** The longest keyword the list accepts (api-contract §listTasks). */
export const KEYWORD_MAX_LENGTH = 200;

/** The page sizes the select offers; the first is the default. */
export const PAGE_SIZES = [20, 50, 100] as const;

/** One of {@link PAGE_SIZES}. */
export type PageSize = (typeof PAGE_SIZES)[number];

/** The two annotation stages a filter can name ("No List Yet" is not one, S46). */
export const RUN_STAGES = Object.values(ListTasksAnnotationStage);

/** An annotation stage the filter can name. */
export type RunStage = (typeof RUN_STAGES)[number];

/** The five task statuses, in the order the filter lists them. */
export const TASK_STATUSES = Object.values(ListTasksStatus);

/** A task status the filter can name. */
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** The URL's names of the six conditions. */
const KEYS = {
  keyword: "keyword",
  outputType: "output_type",
  runStage: "run_stage",
  status: "status",
  limit: "limit",
  page: "page",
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
  /** Rows per page. */
  limit: PageSize;
  /** The page, 1-based. */
  page: number;
}

function readStage(value: string | null): RunStage | null {
  return RUN_STAGES.find((stage) => stage === value) ?? null;
}

function readStatus(value: string | null): TaskStatus | null {
  return TASK_STATUSES.find((status) => status === value) ?? null;
}

function readLimit(value: string | null): PageSize {
  return PAGE_SIZES.find((size) => String(size) === value) ?? PAGE_SIZES[0];
}

function readPage(value: string | null): number {
  if (value === null || !/^\d+$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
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
    limit: readLimit(search.get(KEYS.limit)),
    page: readPage(search.get(KEYS.page)),
  };
}

/**
 * Writes `params` over `base`: every condition at its default is left out,
 * and parameters the list does not know keep their place.
 */
function writeTaskListParams(base: URLSearchParams, params: TaskListParams): URLSearchParams {
  const search = new URLSearchParams(base);
  const entries: [string, string | null][] = [
    [KEYS.keyword, params.keyword === "" ? null : params.keyword],
    [KEYS.outputType, params.outputType],
    [KEYS.runStage, params.runStage],
    [KEYS.status, params.status],
    [KEYS.limit, params.limit === PAGE_SIZES[0] ? null : String(params.limit)],
    [KEYS.page, params.page === 1 ? null : String(params.page)],
  ];
  for (const [key, value] of entries) {
    if (value === null) search.delete(key);
    else if (search.get(key) !== value || search.getAll(key).length > 1) search.set(key, value);
  }
  return search;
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
  return writeTaskListParams(search, readTaskListParams(search, outputTypeKeys));
}

/**
 * The API's parameters for the conditions (ui-design §網址與 API 參數的換算):
 * an empty keyword is not sent, and the page becomes an offset.
 */
export function toListTasksParams(params: TaskListParams): ListTasksParams {
  return {
    ...(params.keyword === "" ? {} : { keyword: params.keyword }),
    ...(params.outputType === null ? {} : { outputType: params.outputType }),
    ...(params.runStage === null ? {} : { annotationStage: params.runStage }),
    ...(params.status === null ? {} : { status: params.status }),
    limit: params.limit,
    offset: (params.page - 1) * params.limit,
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
  /** Sets the output type filter and goes back to the first page. */
  setOutputType: (outputType: string | null) => void;
  /** Sets the annotation stage filter and goes back to the first page. */
  setRunStage: (runStage: RunStage | null) => void;
  /** Sets the status filter and goes back to the first page. */
  setStatus: (status: TaskStatus | null) => void;
  /** Sets the page size and goes back to the first page. */
  setLimit: (limit: PageSize) => void;
  /** Goes to `page`, 1-based. */
  setPage: (page: number) => void;
  /** Clears the keyword and the three filters and goes back to the first page; keeps the page size. */
  clearFilters: () => void;
  /**
   * Fixes a page past the last one: the last page right after a language
   * switch, the first page otherwise (and always when nothing matches).
   */
  correctOverflow: (totalPages: number) => void;
  /** Ends the one-time "the language was just switched" mark; called once an answer is used. */
  settleLanguage: () => void;
}

/** The setters that only write one change. */
type ParamSetters = Pick<
  TaskListParamsControl,
  | "setText"
  | "setOutputType"
  | "setRunStage"
  | "setStatus"
  | "setLimit"
  | "setPage"
  | "clearFilters"
>;

/** The setters of {@link useTaskListParams}: each writes one change through `update`. */
function useParamSetters(
  update: (change: Partial<TaskListParams>) => void,
  setText: (text: string) => void,
): ParamSetters {
  return {
    setText: useCallback(
      (next: string) => {
        setText(next.slice(0, KEYWORD_MAX_LENGTH));
      },
      [setText],
    ),
    setOutputType: useCallback(
      (outputType) => {
        update({ outputType, page: 1 });
      },
      [update],
    ),
    setRunStage: useCallback(
      (runStage) => {
        update({ runStage, page: 1 });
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
      update({ keyword: "", outputType: null, runStage: null, status: null, page: 1 });
    }, [update, setText]),
  };
}

/** Reads and writes the task list's conditions in the URL. */
export function useTaskListParams({
  outputTypeKeys,
}: TaskListParamsOptions): TaskListParamsControl {
  const [search, setSearch] = useSearchParams();
  const { i18n } = useTranslation("taskList");
  const params = useMemo(
    () => readTaskListParams(search, outputTypeKeys),
    [search, outputTypeKeys],
  );
  const tidy = useMemo(() => tidyTaskListSearch(search, outputTypeKeys), [search, outputTypeKeys]);
  const isTidy = tidy.toString() === search.toString();
  const [text, setText] = useState(params.keyword);
  const [seenKeyword, setSeenKeyword] = useState(params.keyword);
  const [seenLanguage, setSeenLanguage] = useState(i18n.language);
  const [languageSwitched, setLanguageSwitched] = useState(false);
  const typed = text.trim().slice(0, KEYWORD_MAX_LENGTH).trim();

  // A keyword changed from outside (going back, clearing) replaces the box's text.
  if (params.keyword !== seenKeyword) {
    setSeenKeyword(params.keyword);
    if (params.keyword !== typed) setText(params.keyword);
  }
  // The one-time mark of Q25: only the next answer after a switch may stop on the last page.
  if (i18n.language !== seenLanguage) {
    setSeenLanguage(i18n.language);
    setLanguageSwitched(true);
  }

  useEffect(() => {
    if (!isTidy) setSearch(tidy, { replace: true });
  }, [isTidy, tidy, setSearch]);

  /** Writes one change over what the URL holds, the box's text as the keyword. */
  const update = useCallback(
    (change: Partial<TaskListParams>) => {
      setSearch(
        (previous) =>
          writeTaskListParams(previous, {
            ...readTaskListParams(previous, outputTypeKeys),
            keyword: typed,
            ...change,
          }),
        { replace: true },
      );
    },
    [setSearch, outputTypeKeys, typed],
  );

  const applyKeyword = useEffectEvent((keyword: string) => {
    update({ keyword, page: 1 });
  });

  useEffect(() => {
    if (typed === params.keyword) return;
    const timer = window.setTimeout(() => {
      applyKeyword(typed);
    }, SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [typed, params.keyword]);

  const filtered = hasConditions(params);
  const setters = useParamSetters(update, setText);

  return {
    params,
    ready: isTidy && outputTypeKeys !== null,
    filtered,
    showClear: filtered || typed !== "",
    text,
    ...setters,
    correctOverflow: useCallback(
      (totalPages: number) => {
        const page = languageSwitched && totalPages > 0 ? totalPages : 1;
        setLanguageSwitched(false);
        update({ keyword: params.keyword, page });
      },
      [languageSwitched, update, params.keyword],
    ),
    settleLanguage: useCallback(() => {
      setLanguageSwitched(false);
    }, []),
  };
}
