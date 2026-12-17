/**
 * MSW fixtures for the task-role summary (task-members-settings api-contract
 * §getTaskRoleSummary, design D11). The body is built with the generated
 * types, so a renamed field fails type checking. It carries role names only:
 * no task, dataset or answer (Hard Rule 6).
 *
 * The handler built here is also one of the server's initial handlers
 * (msw-server.ts), placed before Orval's generated mock: that one answers with
 * random roles, so a test that does not script this read would draw a random
 * sidebar and dashboard.
 */
import { http, HttpResponse, type HttpHandler } from "msw";

import type {
  TaskRoleSummaryDataHeldRolesItem,
  TaskRoleSummaryDataResponse,
} from "@/api/generated/label-suite.schemas";

import { TEST_API_BASE_URL } from "./envelope-fixtures";

/** GET of the signed-in person's task roles (getTaskRoleSummary). */
export const TASK_ROLE_SUMMARY_URL = `${TEST_API_BASE_URL}/api/v1/task-role-summary`;

/** A success envelope carrying `heldRoles`. */
export function taskRoleSummaryBody(
  heldRoles: TaskRoleSummaryDataHeldRolesItem[] = [],
): TaskRoleSummaryDataResponse {
  return {
    success: true,
    code: "OK",
    message: "Success",
    data: { heldRoles },
    timestamp: "2026-12-17T08:00:00.000Z",
    traceId: "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d",
  };
}

/** Answers GET of the task-role summary with `heldRoles`; none by default. */
export function taskRoleSummaryHandler(
  heldRoles: TaskRoleSummaryDataHeldRolesItem[] = [],
): HttpHandler {
  return http.get(TASK_ROLE_SUMMARY_URL, () => HttpResponse.json(taskRoleSummaryBody(heldRoles)));
}
