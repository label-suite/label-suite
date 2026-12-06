/**
 * MSW fixtures for the user management endpoints (user-management
 * api-contract.md). Bodies are built with the generated types, so a renamed
 * field fails type checking. Handlers match the absolute URLs apiFetch builds
 * under the test environment's VITE_API_BASE_URL; add them with `server.use()`.
 * The people are made-up sample accounts; no set-password link, token or any
 * test-set data appears here (Hard Rule 6).
 */
import { http, HttpResponse, type HttpHandler } from "msw";

import type {
  AccountChangeData,
  AccountChangeDataPageResponse,
  CreatedUserDataResponse,
  CreatedUserDataSetupMail,
  ErrorResponse,
  ManagedUserData,
  ManagedUserDataPageResponse,
  PasswordSetupMailDataResponse,
  UpdatedUserDataResponse,
} from "@/api/generated/label-suite.schemas";

import { TEST_API_BASE_URL } from "./envelope-fixtures";
import { SAMPLE_ADMIN } from "./session-fixtures";

/** GET (listUsers) and POST (createUser). */
export const USERS_URL = `${TEST_API_BASE_URL}/api/v1/users`;

/** PUT of one account (updateUser). */
export const USER_URL = `${USERS_URL}/:userId`;

/** PUT of one account's status (updateAccountStatus). */
export const USER_STATUS_URL = `${USERS_URL}/:userId/account-status`;

/** POST of a resent set-password mail (createPasswordSetupMail). */
export const SETUP_MAILS_URL = `${USERS_URL}/:userId/password-setup-mails`;

/** GET of one account's change history (listAccountChanges). */
export const ACCOUNT_CHANGES_URL = `${USERS_URL}/:userId/account-changes`;

const ENVELOPE = {
  success: true,
  code: "OK",
  message: "Success",
  timestamp: "2026-12-04T08:00:00.000Z",
  traceId: "4c1a2b3d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
} as const;

/** One managed account, with every field set to an active, ready-to-sign-in member. */
export function managedUser(overrides: Partial<ManagedUserData> = {}): ManagedUserData {
  return {
    id: "1f0e2d3c-4b5a-4968-8776-655443322110",
    name: "Alex Wang",
    email: "alex.wang@example.com",
    role: "user",
    status: "active",
    createdAt: "2026-01-18T02:23:00Z",
    isSeeder: false,
    passwordSetupPending: false,
    setupMailUnsent: false,
    deletedCode: null,
    ...overrides,
  };
}

/** The signed-in administrator as a list row (same id as SAMPLE_ADMIN). */
export const ADMIN_ROW = managedUser({
  id: SAMPLE_ADMIN.id,
  name: SAMPLE_ADMIN.name,
  email: SAMPLE_ADMIN.email,
  role: "super_admin",
  createdAt: "2026-01-10T01:00:00Z",
});

/** The Seeder admin. */
export const SEEDER_ROW = managedUser({
  id: "2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d",
  name: "Iris Tsai",
  email: "iris@example.com",
  role: "super_admin",
  isSeeder: true,
  createdAt: "2026-01-05T01:00:00Z",
});

/** A member who has set a password. */
export const MEMBER_ROW = managedUser();

/** A disabled member. */
export const DISABLED_ROW = managedUser({
  id: "3b4c5d6e-7f8a-4b9c-8d0e-2f3a4b5c6d7e",
  name: "Jason Huang",
  email: "jason.h@example.com",
  status: "inactive",
  createdAt: "2026-02-20T06:00:00Z",
});

/** An invitee still waiting for a set-password link, on a deployment with mail. */
export const INVITEE_ROW = managedUser({
  id: "4c5d6e7f-8a9b-4c0d-9e1f-3a4b5c6d7e8f",
  name: "Rachel Su",
  email: "rachel.su@example.com",
  passwordSetupPending: true,
  createdAt: "2026-03-01T03:20:00Z",
});

/**
 * A deleted account (account-deletion api-contract §共用的回應形狀): no name, no
 * Email, only its short code; the flags are all false.
 */
export const DELETED_ROW = managedUser({
  id: "5d6e7f8a-9b0c-4d1e-8f2a-4b5c6d7e8f90",
  name: null,
  email: null,
  status: "deleted",
  deletedCode: "7KQ2MX",
  createdAt: "2026-02-02T04:00:00Z",
});

/** The rows of a typical first page, newest first. */
export const SAMPLE_ROWS: readonly ManagedUserData[] = [
  INVITEE_ROW,
  DISABLED_ROW,
  MEMBER_ROW,
  ADMIN_ROW,
  SEEDER_ROW,
];

/** A list page of `items`; `total` defaults to their count. */
export function userPageBody(
  items: readonly ManagedUserData[],
  {
    total = items.length,
    limit = 20,
    offset = 0,
  }: { total?: number; limit?: number; offset?: number } = {},
): ManagedUserDataPageResponse {
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
  const hasMore = offset + limit < total;
  return {
    ...ENVELOPE,
    data: {
      items: [...items],
      total,
      limit,
      offset,
      totalPages,
      hasMore,
      nextOffset: hasMore ? offset + limit : null,
    },
  };
}

/** Answers every listUsers request with `items`. */
export function usersHandler(items: readonly ManagedUserData[] = SAMPLE_ROWS): HttpHandler {
  return http.get(USERS_URL, () => HttpResponse.json(userPageBody(items)));
}

/** An error envelope with `code` and a message only this test uses. */
export function userErrorBody(code: string, message: string): ErrorResponse {
  return {
    success: false,
    code,
    message,
    data: null,
    timestamp: "2026-12-04T08:00:01.000Z",
    traceId: "5d2b3c4e-6f7a-4b8c-9d0e-1f2a3b4c5d6e",
    errors: null,
  };
}

/** An error response with `code`, `status` and a test-only message. */
export function userErrorResponse(
  code: string,
  status: number,
  message = `message of ${code}`,
): Response {
  return HttpResponse.json(userErrorBody(code, message), { status });
}

/** The 201 body of a created account. */
export function createdUserBody(
  user: ManagedUserData,
  setupMail: CreatedUserDataSetupMail = "sent",
): CreatedUserDataResponse {
  return { ...ENVELOPE, code: "CREATED", data: { user, setupMail } };
}

/** The 200 body of an edited or (de)activated account. */
export function updatedUserBody(
  user: ManagedUserData,
  thisDeviceSignedOut = false,
): UpdatedUserDataResponse {
  return { ...ENVELOPE, data: { user, thisDeviceSignedOut } };
}

/** The 201 body of a resent set-password mail. */
export function setupMailBody(
  setupMail: CreatedUserDataSetupMail = "sent",
): PasswordSetupMailDataResponse {
  return { ...ENVELOPE, code: "CREATED", data: { setupMail } };
}

/** One page of account changes. */
export function accountChangesBody(
  items: readonly AccountChangeData[],
): AccountChangeDataPageResponse {
  return {
    ...ENVELOPE,
    data: {
      items: [...items],
      total: items.length,
      limit: 100,
      offset: 0,
      totalPages: items.length === 0 ? 0 : 1,
      hasMore: false,
      nextOffset: null,
    },
  };
}
