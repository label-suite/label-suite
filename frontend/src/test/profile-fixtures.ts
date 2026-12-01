/**
 * MSW fixtures for the profile settings endpoints (profile-settings
 * api-contract.md). Bodies are built with the generated types, so a renamed
 * field fails type checking. The accounts are made-up samples; nothing here is
 * a task, a dataset or a ground-truth answer (Hard Rule 6).
 */
import { http, HttpResponse, type HttpHandler } from "msw";

import {
  NotificationEventKey,
  type ErrorResponse,
  type NotificationPreferenceItem,
  type NotificationPreferencesDataResponse,
  type ProfileData,
  type ProfileDataResponse,
} from "@/api/generated/label-suite.schemas";

import { TEST_API_BASE_URL } from "./envelope-fixtures";

/** GET and PATCH of the caller's profile. */
export const CURRENT_PROFILE_URL = `${TEST_API_BASE_URL}/api/v1/current-profile`;

/** PUT of the caller's password. */
export const CURRENT_PASSWORD_URL = `${TEST_API_BASE_URL}/api/v1/current-password`;

/** GET and PUT of the caller's notification preferences. */
export const NOTIFICATION_PREFERENCES_URL = `${TEST_API_BASE_URL}/api/v1/notification-preferences`;

/** POST that starts linking Google. */
export const GOOGLE_LINK_AUTHORIZATIONS_URL = `${TEST_API_BASE_URL}/api/v1/google-link-authorizations`;

/** POST that finishes linking Google. */
export const GOOGLE_LINKS_URL = `${TEST_API_BASE_URL}/api/v1/google-links`;

/**
 * The profile of the spec scenarios: 王小明 with a local password, Google not linked,
 * no pending Email change, on a deployment that can change the Email.
 */
export const SPEC_PROFILE: ProfileData = {
  name: "王小明",
  contactInfo: "",
  maskedEmail: "ms.***@gmail.com",
  hasPassword: true,
  googleLinked: false,
  googleEmail: null,
  pendingEmailChange: null,
  emailChangeAvailable: true,
};

/** A success envelope carrying `profile`. */
export function profileBody(profile: ProfileData = SPEC_PROFILE): ProfileDataResponse {
  return {
    success: true,
    code: "OK",
    message: "成功",
    data: profile,
    timestamp: "2026-12-01T08:00:00.000Z",
    traceId: "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e",
  };
}

/** Answers GET of the profile with `profile`. */
export function profileHandler(profile: ProfileData = SPEC_PROFILE): HttpHandler {
  return http.get(CURRENT_PROFILE_URL, () => HttpResponse.json(profileBody(profile)));
}

/** The six configurable events, in registry order (api-contract §通知事件鍵). */
export const EVENT_KEYS: readonly NotificationEventKey[] = Object.values(NotificationEventKey);

/** Every event on for both channels: what an account that never saved reads (S49). */
export function allOn(
  keys: readonly NotificationEventKey[] = EVENT_KEYS,
): NotificationPreferenceItem[] {
  return keys.map((eventKey) => ({ eventKey, inAppEnabled: true, emailEnabled: true }));
}

/** A success envelope carrying `events`. */
export function preferencesBody(
  events: NotificationPreferenceItem[] = allOn(),
): NotificationPreferencesDataResponse {
  return {
    success: true,
    code: "OK",
    message: "成功",
    data: { events },
    timestamp: "2026-12-01T08:00:00.000Z",
    traceId: "3c4d5e6f-7a8b-4c9d-0e1f-2a3b4c5d6e7f",
  };
}

/** Answers GET of the notification preferences with `events`. */
export function preferencesHandler(events: NotificationPreferenceItem[] = allOn()): HttpHandler {
  return http.get(NOTIFICATION_PREFERENCES_URL, () => HttpResponse.json(preferencesBody(events)));
}

/** The error codes the profile endpoints answer with (api-contract.md). */
export type ProfileErrorCode =
  | "AUTH_REQUIRED"
  | "PERMISSION_DENIED"
  | "VALIDATION_FAILED"
  | "ACCOUNT_CURRENT_PASSWORD_INVALID"
  | "ACCOUNT_REAUTH_LIMITED"
  | "ACCOUNT_UPDATE_CONFLICT"
  | "ACCOUNT_GOOGLE_LINK_FAILED"
  | "ACCOUNT_GOOGLE_UNAVAILABLE"
  | "INTERNAL_ERROR"
  | "DATABASE_UNAVAILABLE";

/** An error envelope with `code`. The message is a fixed placeholder: the UI never shows it. */
export function profileErrorBody(code: ProfileErrorCode): ErrorResponse {
  return {
    success: false,
    code,
    message: `message of ${code}`,
    data: null,
    timestamp: "2026-12-01T08:00:01.000Z",
    traceId: "4d5e6f7a-8b9c-4d0e-1f2a-3b4c5d6e7f80",
    errors: null,
  };
}

/** An error response with `code` and `status`. */
export function profileErrorResponse(code: ProfileErrorCode, status: number): Response {
  return HttpResponse.json(profileErrorBody(code), { status });
}
