/**
 * Test helper for member management (task-members-settings tasks 5.5–5.7):
 * bodies of the member endpoints built with the generated types and the
 * api-contract examples, and the endpoints' URLs. MSW drives the screen
 * states only; whether an action is allowed is the backend integration
 * tests' business (testing-agent-rules T1). No answers, dataset content or
 * test-set data (Hard Rule 6). Only tests import it.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { createElement, type ReactNode } from "react";
import { MemoryRouter } from "react-router";

import type {
  ErrorResponse,
  TaskMemberData,
  TaskMemberOverviewData,
  TaskMemberSearchItemData,
  TaskMembershipImpactData,
  TaskReviewerAssignmentData,
} from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";

import { TASK_ID } from "../task-detail-fixtures.test-helper";

/** The member management address of the task. */
export const MEMBERS_URL = `/task-management/task-detail?task_id=${TASK_ID}&tab=member-management`;

/** Renders `ui` in a fresh query cache and a memory router at `url`. */
export function renderMembers(ui: ReactNode, url: string = MEMBERS_URL) {
  const client: QueryClient = createQueryClient();
  const view = render(
    createElement(
      QueryClientProvider,
      { client },
      createElement(MemoryRouter, { initialEntries: [url] }, ui),
    ),
  );
  return { ...view, client, user: userEvent.setup() };
}

/** The absolute URL of one member endpoint of the task. */
export function memberUrl(path: string): string {
  return `${TEST_API_BASE_URL}/api/v1/tasks/${TASK_ID}/${path}`;
}

/** The `200` envelope around `data`. */
export function envelope<T>(data: T) {
  return {
    success: true,
    code: "OK",
    message: "Success",
    data,
    timestamp: "2026-12-17T03:16:00.000Z",
    traceId: "6b2a1c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  };
}

/** An error envelope with `status` and `code`; the message is a canary the screen must never show. */
export function memberError(status: number, code: string): Response {
  const body: ErrorResponse = {
    success: false,
    code,
    message: `CANARY-${code}`,
    data: null,
    timestamp: "2026-12-17T03:21:10.880Z",
    traceId: "9e6b1d24-0c3a-4f57-b8e2-7a51c0d4f968",
    errors: null,
  };
  return HttpResponse.json(body, { status });
}

let nextId = 0;

/** One row of the member list; an active annotator by default. */
export function memberRow(overrides: Partial<TaskMemberData> = {}): TaskMemberData {
  nextId += 1;
  return {
    kind: "membership",
    id: `0f6c2d1a-0000-4000-8000-${String(nextId).padStart(12, "0")}`,
    name: "林小華",
    deletedCode: null,
    email: "hua@example.com",
    taskRole: "annotator",
    status: "active",
    reviewLoad: null,
    joinedAt: "2026-12-10T02:00:00Z",
    lastActivityAt: null,
    lastActiveLeader: false,
    ...overrides,
  };
}

/** The creating project leader's row, the last active one. */
export function leaderRow(overrides: Partial<TaskMemberData> = {}): TaskMemberData {
  return memberRow({
    name: "王小明",
    email: "ming@example.com",
    taskRole: "project_leader",
    lastActiveLeader: true,
    ...overrides,
  });
}

/** An active reviewer's row with no load. */
export function reviewerRow(overrides: Partial<TaskMemberData> = {}): TaskMemberData {
  return memberRow({
    name: "林美華",
    email: "mei@example.com",
    taskRole: "reviewer",
    reviewLoad: { assigned: 0, pending: 0, completed: 0 },
    ...overrides,
  });
}

/** One reviewer of review assignment. */
export function assignment(
  overrides: Partial<TaskReviewerAssignmentData> = {},
): TaskReviewerAssignmentData {
  return {
    membershipId: "0f6c2d1a-0000-4000-8000-0000000000aa",
    name: "林美華",
    deletedCode: null,
    assigned: 0,
    pending: 0,
    completed: 0,
    arbiter: false,
    ...overrides,
  };
}

/** The overview of `items` (one page), with `total` defaulting to their count. */
export function overviewData(
  items: TaskMemberData[] = [leaderRow()],
  overrides: Partial<TaskMemberOverviewData> = {},
  total = items.length,
): TaskMemberOverviewData {
  return {
    members: { items, total, limit: 20, offset: 0, hasMore: total > items.length },
    reviewAssignments: {
      unassignedReviews: 0,
      reviewers: [],
      disputesPending: 0,
      exceptionsPending: 0,
    },
    invitationAvailable: true,
    searchMinLength: 2,
    searchLimit: 20,
    ...overrides,
  };
}

/** One account a search found. */
export function searchItem(
  overrides: Partial<TaskMemberSearchItemData> = {},
): TaskMemberSearchItemData {
  return {
    userId: "3c1d0b9e-0000-4000-8000-000000000001",
    name: "陳小明",
    email: "chen@example.com",
    activeTaskCount: 2,
    ...overrides,
  };
}

/** An impact check with nothing affected. */
export function impactData(
  overrides: Partial<TaskMembershipImpactData> = {},
): TaskMembershipImpactData {
  return {
    openAnnotations: 0,
    pendingReviews: 0,
    annotatorShortfall: false,
    reviewerShortfall: false,
    ...overrides,
  };
}
