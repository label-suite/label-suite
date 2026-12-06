/**
 * What the page does when a write is refused (user-management design D8;
 * ui-design §提示文字, §資料來源; api-agent-rules A8). The backend's `message`
 * is shown exactly as it came: never re-translated from the code, never
 * compared as text, never copied into a locale file. The `code` only decides
 * which of the page's own sentences goes with it, whether the list is read
 * again, whether the form stays open, and whether the guard takes over.
 *
 * Three kinds of toast:
 * - the backend message is the title: Email exists, mail failed, resend
 *   refused; the line under it is the page's (the typed Email, ER-03/ER-04,
 *   ER-06);
 * - the page's sentence is the title, picked by the operation, and the
 *   backend message is the line: Seeder protected, last admin;
 * - page-state sentences only: write conflict (ER-13, ER-14), any other or
 *   network failure (ER-13, ER-15), account gone (ER-16, ER-17).
 *
 * Deleting (account-deletion ui-design §資料來源, §提示文字; design D10): an
 * account no longer deactivated shows the backend message alone (DL-08) and
 * closes the dialog; the Seeder and last-admin codes cannot be reached from
 * the page and read as any other failure. A write to an account deleted
 * meanwhile (ACCOUNT_USER_DELETED, technical decision T3) shows ER-13 and
 * ER-14 and closes.
 *
 * Only two notices carry the failed request's trace id (error-trace-id design
 * D7): any other failure, which is the generic one, and the mail failure,
 * which the approved scope names. The key is left out everywhere else and
 * whenever there is no trace id.
 */
import { isApiError, traceIdOf, type ApiError } from "@/api/api-error";

import type { AdminNotice } from "../notice";

/** Translates an `admin` key with optional interpolation values. */
export type Translate = (key: string, values?: Readonly<Record<string, string>>) => string;

/** Which write was refused. */
export type UserOperation = "create" | "edit" | "disable" | "enable" | "resend" | "delete";

/** What to do about a refused write. */
export interface ErrorReaction {
  /** The toast to show, or null for none. */
  notice: AdminNotice | null;
  /** Read the account list again (it no longer matches what was on screen). */
  refreshList: boolean;
  /** Keep the dialog open with what was typed; otherwise close it. */
  keepForm: boolean;
  /** The session can no longer do this: hand over to the guard, show nothing. */
  accessLost: boolean;
}

function error(message: string, description?: string): AdminNotice {
  return description === undefined
    ? { variant: "error", message }
    : { variant: "error", message, description };
}

/** Adds `traceId` to `notice` only when there is one. */
function withTrace(notice: AdminNotice, traceId: string | null): AdminNotice {
  return traceId === null ? notice : { ...notice, traceId };
}

function keep(notice: AdminNotice, refreshList = false): ErrorReaction {
  return { notice, refreshList, keepForm: true, accessLost: false };
}

/** Closes the dialog and reads the list again, which no longer matches the screen. */
function closeAndRefresh(notice: AdminNotice): ErrorReaction {
  return { notice, refreshList: true, keepForm: false, accessLost: false };
}

/** The page-state toast for any failure the page cannot describe more closely, with its trace id. */
function unexpected(t: Translate, value: unknown): ErrorReaction {
  return keep(
    withTrace(error(t("errors.notSaved"), t("errors.unexpectedDetail")), traceIdOf(value)),
  );
}

/** The two codes whose title depends on whether a disable or an edit was refused. */
function protectionTitle(code: string, operation: UserOperation, t: Translate): string {
  const disabling = operation === "disable";
  if (code === "ACCOUNT_SEEDER_PROTECTED") {
    return t(disabling ? "errors.seederDisable" : "errors.seederDemote");
  }
  return t(disabling ? "errors.lastAdminDisable" : "errors.lastAdminDemote");
}

/**
 * A Seeder or last-admin refusal: the page's title over the backend message,
 * the list read again after a last-admin one. Deleting cannot meet either
 * from the page, so there they read as any other failure.
 */
function protectionReaction(
  value: ApiError,
  code: string,
  operation: UserOperation,
  t: Translate,
): ErrorReaction {
  if (operation === "delete") return unexpected(t, value);
  return keep(
    error(protectionTitle(code, operation, t), value.message),
    code === "ACCOUNT_LAST_ADMIN",
  );
}

/** The reactions keyed by the error envelope's code. */
function reactToCode(
  value: ApiError,
  code: string,
  operation: UserOperation,
  t: Translate,
  email: string,
): ErrorReaction | null {
  const { message } = value;
  switch (code) {
    case "ACCOUNT_USER_EMAIL_EXISTS":
      return keep(error(message, email));
    case "ACCOUNT_SETUP_MAIL_FAILED":
      return keep(
        withTrace(
          error(
            message,
            t(
              operation === "create"
                ? "errors.createMailFailedDetail"
                : "errors.resendMailFailedDetail",
            ),
          ),
          traceIdOf(value),
        ),
      );
    case "ACCOUNT_SETUP_NOT_PENDING":
      return keep(error(message, t("errors.setupNotPendingDetail")), true);
    case "ACCOUNT_SEEDER_PROTECTED":
    case "ACCOUNT_LAST_ADMIN":
      return protectionReaction(value, code, operation, t);
    case "ACCOUNT_UPDATE_CONFLICT":
      return keep(error(t("errors.notSaved"), t("errors.conflictDetail")), true);
    case "ACCOUNT_USER_NOT_DEACTIVATED":
      return closeAndRefresh(error(message));
    case "ACCOUNT_USER_DELETED":
      return closeAndRefresh(error(t("errors.notSaved"), t("errors.conflictDetail")));
    case "NOT_FOUND":
      return closeAndRefresh(error(t("errors.notFound"), t("errors.notFoundDetail")));
    case "VALIDATION_FAILED":
      return operation === "create" || operation === "edit"
        ? keep(error(t("form.invalid")))
        : unexpected(t, value);
    default:
      return null;
  }
}

/**
 * Decides the toast and the follow-up for a refused write.
 *
 * @param value Whatever the mutation threw.
 * @param operation The write that was refused.
 * @param t Translates `admin` keys.
 * @param email The Email typed into the form, the line under 「Email 已存在」.
 */
export function reactToError(
  value: unknown,
  operation: UserOperation,
  t: Translate,
  email = "",
): ErrorReaction {
  if (!isApiError(value)) {
    return unexpected(t, value);
  }
  if (value.kind === "aborted") {
    return { notice: null, refreshList: false, keepForm: true, accessLost: false };
  }
  const permissionDenied = value.status === 403 && value.code === "PERMISSION_DENIED";
  if (value.kind === "http" && (value.status === 401 || permissionDenied)) {
    return { notice: null, refreshList: false, keepForm: false, accessLost: true };
  }
  if (value.kind !== "http" || value.code === null) {
    return unexpected(t, value);
  }
  return reactToCode(value, value.code, operation, t, email) ?? unexpected(t, value);
}
