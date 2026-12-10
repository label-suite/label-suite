/**
 * MSW fixtures for the task list's four endpoints (task-list api-contract.md).
 * Bodies are built with the generated types, so a renamed field fails type
 * checking. They only drive the screen states; who may see what is verified
 * by the backend integration tests (testing-agent-rules T1). The tasks are
 * made-up samples with no annotation, dataset or answer data (Hard Rule 6).
 * The output type names live here, in test code, because the app itself only
 * takes them from the backend's catalog (Hard Rule 5).
 */
import { http, HttpResponse, type HttpHandler } from "msw";

import type {
  ErrorResponse,
  OutputTypeOption,
  TaskListAccessDataResponse,
  TaskListItem,
  TaskListItemPageResponse,
  TaskOutputTypeCatalogDataResponse,
} from "@/api/generated/label-suite.schemas";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";

/** GET of the list. */
export const TASKS_URL = `${TEST_API_BASE_URL}/api/v1/tasks`;

/** DELETE of one task. */
export const TASK_URL = `${TEST_API_BASE_URL}/api/v1/tasks/:taskId`;

/** GET of the output type catalog. */
export const CATALOG_URL = `${TEST_API_BASE_URL}/api/v1/task-output-type-catalog`;

/** GET of whether New Task shows. */
export const ACCESS_URL = `${TEST_API_BASE_URL}/api/v1/task-list-access`;

/** The catalog in Traditional Chinese, the backend's order (spec 03-01 Q31). */
export const CATALOG_ZH: OutputTypeOption[] = [
  { key: "single_label", name: "單一標籤", group: "single" },
  { key: "multi_label", name: "多標籤", group: "single" },
  { key: "single_dimension", name: "單維度", group: "scoring" },
  { key: "multi_dimension", name: "多維度", group: "scoring" },
  { key: "sequence_tagging", name: "序列標註", group: "sequence" },
  { key: "entity_recognition", name: "實體辨識", group: "sequence" },
  { key: "relation_identification", name: "關係識別", group: "relation" },
  { key: "free_text", name: "自由文字", group: "pairs" },
];

/** The catalog in English. */
export const CATALOG_EN: OutputTypeOption[] = [
  { key: "single_label", name: "Single Label", group: "single" },
  { key: "multi_label", name: "Multi-Label", group: "single" },
  { key: "single_dimension", name: "Single Dimension", group: "scoring" },
  { key: "multi_dimension", name: "Multi-Dimension", group: "scoring" },
  { key: "sequence_tagging", name: "Sequence Tagging", group: "sequence" },
  { key: "entity_recognition", name: "Entity Recognition", group: "sequence" },
  { key: "relation_identification", name: "Relation Identification", group: "relation" },
  { key: "free_text", name: "Free Text", group: "pairs" },
];

const ENVELOPE = {
  success: true,
  code: "OK",
  message: "Success",
  timestamp: "2026-12-10T08:00:00.000Z",
  traceId: "6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d",
} as const;

let sequence = 0;

/** A draft task row; every field can be overridden. */
export function taskItem(overrides: Partial<TaskListItem> = {}): TaskListItem {
  sequence += 1;
  return {
    id: `00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`,
    name: `示範任務 ${String(sequence)}`,
    outputTypes: ["single_label"],
    annotationStage: null,
    status: "draft",
    updatedAt: "2026-12-08T09:00:00.000Z",
    canDelete: true,
    canViewDetail: true,
    ...overrides,
  };
}

/** What a page of the list holds. */
export interface PageShape {
  /** The rows of this page. */
  items: TaskListItem[];
  /** Every match; the rows' count when left out. */
  total?: number;
  /** The page size. */
  limit?: number;
  /** Matches skipped. */
  offset?: number;
}

/** A success envelope for one page of the list. */
export function pageBody({
  items,
  total = items.length,
  limit = 20,
  offset = 0,
}: PageShape): TaskListItemPageResponse {
  const hasMore = offset + limit < total;
  return {
    ...ENVELOPE,
    data: {
      items,
      total,
      limit,
      offset,
      hasMore,
      nextOffset: hasMore ? offset + limit : null,
      totalPages: Math.ceil(total / limit),
    },
  };
}

/** The language a request was sent in. */
export function requestLanguage(request: Request): "zh-TW" | "en" {
  return request.headers.get("Accept-Language") === "en" ? "en" : "zh-TW";
}

/** Answers GET of the list with `answer(request, n)` for the n-th request (1-based). */
export function listHandler(
  answer: (request: Request, n: number) => Response | Promise<Response>,
): HttpHandler & { count: () => number; urls: () => URL[] } {
  let n = 0;
  const urls: URL[] = [];
  const handler = http.get(TASKS_URL, ({ request }) => {
    n += 1;
    urls.push(new URL(request.url));
    return answer(request, n);
  });
  return Object.assign(handler, { count: () => n, urls: () => urls });
}

/** Answers GET of the list with one fixed page. */
export function pageHandler(shape: PageShape): HttpHandler {
  return http.get(TASKS_URL, () => HttpResponse.json(pageBody(shape)));
}

/** A success envelope for the catalog. */
export function catalogBody(outputTypes: OutputTypeOption[]): TaskOutputTypeCatalogDataResponse {
  return { ...ENVELOPE, data: { outputTypes } };
}

/** Answers GET of the catalog in the request's language. */
export function catalogHandler(
  zh: OutputTypeOption[] = CATALOG_ZH,
  en: OutputTypeOption[] = CATALOG_EN,
): HttpHandler {
  return http.get(CATALOG_URL, ({ request }) =>
    HttpResponse.json(catalogBody(requestLanguage(request) === "en" ? en : zh)),
  );
}

/** A success envelope for whether New Task shows. */
export function accessBody(canCreateTask: boolean): TaskListAccessDataResponse {
  return { ...ENVELOPE, data: { canCreateTask } };
}

/** Answers GET of whether New Task shows. */
export function accessHandler(canCreateTask = true): HttpHandler {
  return http.get(ACCESS_URL, () => HttpResponse.json(accessBody(canCreateTask)));
}

/** The error codes the task list endpoints answer with (api-contract.md). */
export type TaskErrorCode =
  | "AUTH_REQUIRED"
  | "PERMISSION_DENIED"
  | "NOT_FOUND"
  | "TASK_DELETE_FORBIDDEN"
  | "TASK_NOT_DRAFT"
  | "INTERNAL_ERROR"
  | "DATABASE_UNAVAILABLE";

/** An error envelope with `code`. The message is a marker the screen must never show. */
export function taskErrorBody(code: TaskErrorCode): ErrorResponse {
  return {
    success: false,
    code,
    message: `backend message of ${code}`,
    data: null,
    timestamp: "2026-12-10T08:00:01.000Z",
    traceId: "7b8c9d0e-1f2a-4b3c-9d4e-5f6a7b8c9d0e",
    errors: null,
  };
}

/** An error response with `code` and `status`. */
export function taskErrorResponse(code: TaskErrorCode, status: number): Response {
  return HttpResponse.json(taskErrorBody(code), { status });
}

/** A 403 PERMISSION_DENIED: the task list viewing cell is closed. */
export function viewDenied(): Response {
  return taskErrorResponse("PERMISSION_DENIED", 403);
}

/** Answers DELETE of a task with `answer(taskId, n)` for the n-th request. */
export function deleteHandler(
  answer: (taskId: string, n: number) => Response | Promise<Response>,
): HttpHandler & { count: () => number } {
  let n = 0;
  const handler = http.delete(TASK_URL, ({ params }) => {
    n += 1;
    const { taskId } = params;
    return answer(typeof taskId === "string" ? taskId : "", n);
  });
  return Object.assign(handler, { count: () => n });
}

/** A 204 with no body: the task was moved to the archive. */
export function deleted(): Response {
  return new HttpResponse(null, { status: 204 });
}

/** The default answers: an empty catalog-backed list and New Task shown. */
export function defaultTaskListHandlers(items: TaskListItem[] = []): HttpHandler[] {
  return [catalogHandler(), accessHandler(true), pageHandler({ items })];
}
