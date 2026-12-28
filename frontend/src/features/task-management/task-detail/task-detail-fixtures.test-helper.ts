/**
 * Test helper for the task detail: `getTask` bodies built with the generated
 * types and only the fields openapi.json declares, and MSW handlers that
 * answer them and count the requests. Values follow the api-contract
 * examples; no answers or test-set data (Hard Rule 6). Only tests import it.
 */
import { http, HttpResponse, type HttpHandler } from "msw";

import type {
  ErrorResponse,
  TaskDetailData,
  TaskDetailDataResponse,
  TaskDetailDataStatus,
  TaskViewerDataRolesItem,
} from "@/api/generated/label-suite.schemas";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";

/** A task id as the backend gives it. */
export const TASK_ID = "7f3c2a9e-5b1d-4c8e-9a62-0d4e1b7f3a55";

/** Another task, whose reads must not be touched. */
export const OTHER_TASK_ID = "0d4e1b7f-3a55-4c8e-9a62-7f3c2a9e5b1d";

/** The task's name in the api-contract example. */
export const TASK_NAME = "客服對話意圖標記";

/** The absolute `getTask` URL apiFetch sends in tests. */
export function taskUrl(taskId: string = TASK_ID): string {
  return `${TEST_API_BASE_URL}/api/v1/tasks/${taskId}`;
}

const STAGES: Record<TaskDetailDataStatus, TaskDetailData["annotationStage"]> = {
  draft: null,
  dry_run_in_progress: "dry_run",
  waiting_iaa_confirmation: "dry_run",
  official_run_in_progress: "official_run",
  completed: "official_run",
};

/** Overrides of {@link taskData}. */
export interface TaskDataOptions {
  /** The task id. */
  id?: string;
  /** The task name. */
  name?: string;
  /** The status; the annotation stage follows from it. */
  status?: TaskDetailDataStatus;
  /** The caller's roles. */
  roles?: TaskViewerDataRolesItem[];
  /** The current cycle's latest round. */
  currentRoundNo?: number | null;
  /** The records of the task's dataset. */
  totalItemCount?: number | null;
}

/** One task's `data`, a project leader's draft by default. */
export function taskData({
  id = TASK_ID,
  name = TASK_NAME,
  status = "draft",
  roles = ["project_leader"],
  currentRoundNo = null,
  totalItemCount = null,
}: TaskDataOptions = {}): TaskDetailData {
  const leader = roles.includes("project_leader");
  return {
    id,
    name,
    status,
    annotationStage: STAGES[status],
    currentRoundNo,
    totalItemCount,
    viewer: {
      roles,
      canEditSettings: leader,
      canManageMembers: leader,
      canManageLifecycle: leader,
      canViewDataset: leader,
      canReplaceDataset: leader,
    },
  };
}

/** The `200` envelope around `data`. */
export function taskBody(data: TaskDetailData = taskData()): TaskDetailDataResponse {
  return {
    success: true,
    code: "OK",
    message: "Success",
    data,
    timestamp: "2026-12-16T08:15:30.123Z",
    traceId: "0b1c4f64-7a3e-4a61-9a58-3d3b52f0c8a1",
  };
}

const ERRORS = {
  NOT_FOUND: [404, "The requested resource was not found."],
  PERMISSION_DENIED: [403, "You do not have permission to perform this action."],
  INTERNAL_ERROR: [500, "Something went wrong. Please try again later."],
} as const;

/** An error code `getTask` answers with. */
export type TaskErrorCode = keyof typeof ERRORS;

/** The error envelope and status of `code`. */
export function taskError(code: TaskErrorCode): HttpResponse<ErrorResponse> {
  const [status, message] = ERRORS[code];
  const body: ErrorResponse = {
    success: false,
    code,
    message,
    data: null,
    timestamp: "2026-12-16T08:15:35.456Z",
    traceId: "5a1e2b3c-4d5e-4f60-8a71-9b8c7d6e5f40",
    errors: null,
  };
  return HttpResponse.json(body, { status });
}

/** One answer of a {@link getTaskHandler}: data, or an error code. */
export type TaskAnswer = TaskDetailData | TaskErrorCode;

/** A `getTask` handler that answers in turn (the last answer repeats) and counts its requests. */
export function getTaskHandler(
  answers: TaskAnswer | readonly TaskAnswer[],
  taskId: string = TASK_ID,
): { handler: HttpHandler; requests: () => number } {
  const list: readonly TaskAnswer[] = Array.isArray(answers) ? answers : [answers];
  let count = 0;
  const handler = http.get(taskUrl(taskId), () => {
    const answer = list[Math.min(count, list.length - 1)];
    count += 1;
    if (answer === undefined || typeof answer === "string") {
      return taskError(answer ?? "INTERNAL_ERROR");
    }
    return HttpResponse.json(taskBody(answer));
  });
  return { handler, requests: () => count };
}
