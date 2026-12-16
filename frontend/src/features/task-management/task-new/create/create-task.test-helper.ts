/**
 * MSW answers for `createTask` in the screen tests (api-contract §createTask):
 * every request's headers and form are recorded; the answer is chosen per
 * test. Only synthetic values; MSW drives the screen states and nothing else.
 */
import { http, HttpResponse } from "msw";

import type { ErrorDetail, ErrorResponse } from "@/api/generated/label-suite.schemas";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";

/** POST of a new task. */
export const CREATE_TASK_URL = `${TEST_API_BASE_URL}/api/v1/tasks`;

/** One request the handler saw. */
export interface SeenCreate {
  /** Its `Idempotency-Key`. */
  key: string | null;
  /** Its `X-Expected-Account-Id`. */
  expected: string | null;
  /** The `payload` part as text. */
  payload: string;
  /** The `payload` part's content type; empty for a plain text field. */
  payloadType: string;
  /** Every part's name and, for a file, its file name, in order. */
  parts: string[];
}

/** A created task's 201 answer. */
export function createdResponse(taskId: string): Response {
  return HttpResponse.json(
    {
      success: true,
      code: "OK",
      message: "Success",
      timestamp: "2026-12-16T08:00:00.000Z",
      traceId: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
      data: { taskId },
    },
    { status: 201, headers: { Location: `/api/v1/tasks/${taskId}` } },
  );
}

/** An error envelope; its message is a marker the screen must never show. */
export function createErrorResponse(
  code: string,
  status: number,
  errors: ErrorDetail[] | null = null,
): Response {
  const body: ErrorResponse = {
    success: false,
    code,
    message: `backend message of ${code}`,
    data: null,
    timestamp: "2026-12-16T08:00:01.000Z",
    traceId: "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e",
    errors,
  };
  return HttpResponse.json(body, { status });
}

/** Answers POST of a task with `answer(n)` for the n-th request, recording each. */
export function createTaskHandler(answer: (n: number) => Response | Promise<Response>) {
  const seen: SeenCreate[] = [];
  const handler = http.post(CREATE_TASK_URL, async ({ request }) => {
    const form = await request.formData();
    const parts: string[] = [];
    let payload = "";
    let payloadType = "";
    for (const [name, value] of form.entries()) {
      if (typeof value === "string") parts.push(name);
      else parts.push(`${name}:${value.name}`);
      if (name === "payload") {
        payload = typeof value === "string" ? value : await value.text();
        payloadType = typeof value === "string" ? "" : value.type;
      }
    }
    seen.push({
      key: request.headers.get("Idempotency-Key"),
      expected: request.headers.get("X-Expected-Account-Id"),
      payload,
      payloadType,
      parts,
    });
    return answer(seen.length);
  });
  return { handler, seen };
}
