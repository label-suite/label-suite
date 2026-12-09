/**
 * MSW fixtures for the dashboard's entry-access read (profile-permission-narrowing
 * api-contract §getDashboardEntryAccess, design D19). The body is built with the
 * generated types, so a renamed field fails type checking. It carries only the
 * caller's own two permissions as booleans: no task, role, dataset or answer
 * (Hard Rule 6).
 *
 * The handler built here is also the server's initial handler (msw-server.ts),
 * placed before Orval's generated mock: that one answers with random faker data,
 * and the envelope check requires `success === true`, so a test that does not
 * script this read would fail at random.
 */
import { http, HttpResponse, type HttpHandler } from "msw";

import type {
  DashboardEntryAccessData,
  DashboardEntryAccessDataResponse,
} from "@/api/generated/label-suite.schemas";

import { TEST_API_BASE_URL } from "./envelope-fixtures";

/** GET of the caller's two entry-access flags (getDashboardEntryAccess). */
export const DASHBOARD_ENTRY_ACCESS_URL = `${TEST_API_BASE_URL}/api/v1/dashboard-entry-access`;

/** Both cells open: what an untouched matrix answers, so the page draws three cards. */
export const ENTRY_ACCESS_BOTH_OPEN: DashboardEntryAccessData = {
  canCreateTask: true,
  canViewTaskList: true,
};

/** A success envelope carrying `access`. */
export function dashboardEntryAccessBody(
  access: DashboardEntryAccessData = ENTRY_ACCESS_BOTH_OPEN,
): DashboardEntryAccessDataResponse {
  return {
    success: true,
    code: "OK",
    message: "Success",
    data: access,
    timestamp: "2026-12-09T08:00:00.000Z",
    traceId: "7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d",
  };
}

/** Answers GET of the entry access with `access`. */
export function dashboardEntryAccessHandler(
  access: DashboardEntryAccessData = ENTRY_ACCESS_BOTH_OPEN,
): HttpHandler {
  return http.get(DASHBOARD_ENTRY_ACCESS_URL, () =>
    HttpResponse.json(dashboardEntryAccessBody(access)),
  );
}
