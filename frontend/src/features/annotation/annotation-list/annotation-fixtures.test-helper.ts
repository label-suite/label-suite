/**
 * MSW fixtures for the annotation list's three reads (annotation-list-shell
 * api-contract.md). Bodies are built with the generated types, so a renamed
 * field fails type checking. They only drive the screen states; who may see
 * what is the backend's job (testing-agent-rules T1). Every name is marked
 * `CANARY-`, and nothing here is an answer, a split or test set data (Hard
 * Rule 6). The output type names live here, in test code, because the app
 * takes them only from the backend (Hard Rule 5).
 */
import { http, HttpResponse, type HttpHandler } from "msw";

import type {
  AnnotationItemData,
  AnnotationItemDataPageResponse,
  AnnotationTaskData,
  AnnotationTaskDataResponse,
  AnnotationTaskOptionData,
  AnnotationTaskOptionDataPageResponse,
  AnnotationWorkStatsData,
  ErrorResponse,
  OutputTypeOption,
} from "@/api/generated/label-suite.schemas";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";

/** GET of the tasks a person can pick. */
export const TASKS_URL = `${TEST_API_BASE_URL}/api/v1/annotation-tasks`;

/** GET of one task's information card. */
export const TASK_URL = `${TEST_API_BASE_URL}/api/v1/tasks/:taskId/acting-roles/:actingRole/annotation-task`;

/** GET of one page of the list. */
export const ITEMS_URL = `${TEST_API_BASE_URL}/api/v1/tasks/:taskId/acting-roles/:actingRole/annotation-items`;

/** A fixed task id. */
export const TASK_ID = "5c1a9c34-2f7d-4e0b-8a6d-1b3f5d7e9a01";

/** Another task id. */
export const OTHER_TASK_ID = "9e8d7c6b-5a49-4382-9170-6f5e4d3c2b1a";

/** Output types in the language of the tests. */
export const SINGLE_LABEL: OutputTypeOption = {
  key: "single_label",
  name: "單一標籤",
  group: "single",
};

/** A second output type. */
export const FREE_TEXT: OutputTypeOption = { key: "free_text", name: "自由文字", group: "pairs" };

/** What every success envelope holds beside its data. */
export const ENVELOPE = {
  success: true,
  code: "OK",
  message: "Success",
  timestamp: "2026-12-23T08:00:00.000Z",
  traceId: "6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d",
} as const;

/** The annotator's own progress. */
export function workStats(
  overrides: Partial<AnnotationWorkStatsData> = {},
): AnnotationWorkStatsData {
  return {
    allSubmitted: false,
    averageMinutesPerItem: 2.46,
    completionRate: 40,
    submittedToday: 3,
    ...overrides,
  };
}

/** A task a person can pick, in one role. */
export function taskOption(
  overrides: Partial<AnnotationTaskOptionData> = {},
): AnnotationTaskOptionData {
  return {
    actingRole: "annotator",
    outputTypes: [SINGLE_LABEL],
    runType: "dry_run",
    taskId: TASK_ID,
    taskName: "CANARY-任務甲",
    workStats: workStats(),
    ...overrides,
  };
}

/** The information card of a task. */
export function taskData(overrides: Partial<AnnotationTaskData> = {}): AnnotationTaskData {
  return {
    actingRole: "annotator",
    cycleNo: 1,
    itemCount: 10,
    outputTypes: [SINGLE_LABEL],
    resumeDatasetItemId: "b1f6a3c2-0d4e-4f58-9a7b-2c3d4e5f6071",
    roundNo: 2,
    runType: "dry_run",
    taskId: TASK_ID,
    taskName: "CANARY-任務甲",
    workStats: workStats(),
    ...overrides,
  };
}

/** One row of the list. */
export function itemData(overrides: Partial<AnnotationItemData> = {}): AnnotationItemData {
  return {
    datasetItemId: "d0000000-0000-4000-8000-000000000001",
    sampleId: "S-0001",
    status: "pending",
    submittedAt: null,
    summary: "CANARY-摘要一",
    lastAction: null,
    lastActivityAt: null,
    ...overrides,
  };
}

/** What a page of a paged answer holds. */
export interface PageShape<Item> {
  /** The rows of this page. */
  items: Item[];
  /** Every match; the rows' count when left out. */
  total?: number;
  /** The page size. */
  limit?: number;
  /** Matches skipped. */
  offset?: number;
}

/** The page fields around `items`. */
export function pageOf<Item>({
  items,
  total = items.length,
  limit = 20,
  offset = 0,
}: PageShape<Item>) {
  const hasMore = offset + limit < total;
  return {
    items,
    total,
    limit,
    offset,
    hasMore,
    nextOffset: hasMore ? offset + limit : null,
    totalPages: Math.ceil(total / limit),
  };
}

/** A success envelope for one page of pickable tasks. */
export function optionsBody(
  shape: PageShape<AnnotationTaskOptionData>,
): AnnotationTaskOptionDataPageResponse {
  return { ...ENVELOPE, data: pageOf(shape) };
}

/** A success envelope for the information card. */
export function taskBody(data: AnnotationTaskData): AnnotationTaskDataResponse {
  return { ...ENVELOPE, data };
}

/** A success envelope for one page of the list. */
export function itemsBody(shape: PageShape<AnnotationItemData>): AnnotationItemDataPageResponse {
  return { ...ENVELOPE, data: pageOf(shape) };
}

/** The error codes the three reads answer with (api-contract.md). */
export type AnnotationErrorCode =
  "AUTH_REQUIRED" | "PERMISSION_DENIED" | "NOT_FOUND" | "INTERNAL_ERROR" | "DATABASE_UNAVAILABLE";

/** An error envelope with `code`. The message is a marker the screen must never show. */
export function errorBody(code: AnnotationErrorCode): ErrorResponse {
  return {
    success: false,
    code,
    message: `backend message of ${code}`,
    data: null,
    timestamp: "2026-12-23T08:00:01.000Z",
    traceId: "7b8c9d0e-1f2a-4b3c-9d4e-5f6a7b8c9d0e",
    errors: null,
  };
}

/** An error response with `code` and `status`. */
export function errorResponse(code: AnnotationErrorCode, status: number): Response {
  return HttpResponse.json(errorBody(code), { status });
}

/** A 404, as every task that cannot be seen answers. */
export function notFound(): Response {
  return errorResponse("NOT_FOUND", 404);
}

/** A 403 PERMISSION_DENIED: the role's cell is closed. */
export function denied(): Response {
  return errorResponse("PERMISSION_DENIED", 403);
}

/** A handler with the URLs it was asked and how many requests it answered. */
export type Counting = HttpHandler & { count: () => number; urls: () => URL[] };

/** Answers GET of `url` and counts what it was asked. */
export function counting(
  url: string,
  answer: (
    request: Request,
    n: number,
    params: Record<string, string>,
  ) => Response | Promise<Response>,
): Counting {
  let n = 0;
  const urls: URL[] = [];
  const handler = http.get(url, ({ request, params }) => {
    n += 1;
    urls.push(new URL(request.url));
    const flat: Record<string, string> = {};
    for (const [key, value] of Object.entries(params)) {
      flat[key] = Array.isArray(value) ? value.join("/") : String(value);
    }
    return answer(request, n, flat);
  });
  return Object.assign(handler, { count: () => n, urls: () => urls });
}

/** Answers GET of the pickable tasks with `answer(request, n)`. */
export function tasksHandler(
  answer: (request: Request, n: number) => Response | Promise<Response>,
): Counting {
  return counting(TASKS_URL, answer);
}

/** Answers GET of the pickable tasks with one fixed page. */
export function tasksPageHandler(shape: PageShape<AnnotationTaskOptionData>): Counting {
  return tasksHandler(() => HttpResponse.json(optionsBody(shape)));
}

/** Answers GET of an information card with `answer(request, n, params)`. */
export function taskHandler(
  answer: (
    request: Request,
    n: number,
    params: Record<string, string>,
  ) => Response | Promise<Response>,
): Counting {
  return counting(TASK_URL, answer);
}

/** Answers GET of an information card with one fixed task. */
export function taskDataHandler(data: AnnotationTaskData): Counting {
  return taskHandler(() => HttpResponse.json(taskBody(data)));
}

/** Answers GET of the list with `answer(request, n, params)`. */
export function itemsHandler(
  answer: (
    request: Request,
    n: number,
    params: Record<string, string>,
  ) => Response | Promise<Response>,
): Counting {
  return counting(ITEMS_URL, answer);
}

/** Answers GET of the list with one fixed page. */
export function itemsPageHandler(shape: PageShape<AnnotationItemData>): Counting {
  return itemsHandler(() => HttpResponse.json(itemsBody(shape)));
}
