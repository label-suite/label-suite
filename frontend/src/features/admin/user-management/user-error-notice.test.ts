/**
 * How a refused write becomes a toast (user-management design D8; ui-design
 * §提示文字; api-agent-rules A8). The backend's `message` is shown as it came,
 * never re-translated from its code; the code only picks the page's own
 * sentence, whether the list is read again and whether the form stays open.
 * Every message below is a test-only string, so a sentence that came from the
 * locale file instead would not match.
 */
import { describe, expect, it } from "vitest";

import { ApiError } from "@/api/api-error";
import { i18n } from "@/lib/i18n";

import { reactToError, type Translate, type UserOperation } from "./user-error-notice";

const fixed = i18n.getFixedT("zh-TW", "admin");
const t: Translate = (key, values) => fixed(key, { ...values });

const TRACE_ID = "9c1d7e2a";

/** An http error envelope; every one carries a valid trace id, so only the branches that keep it show it. */
function httpError(status: number, code: string, message = `test message for ${code}`): ApiError {
  return new ApiError({ kind: "http", status, code, message, traceId: TRACE_ID });
}

describe("reactToError: the backend message is the title", () => {
  it("shows Email already exists as the backend said it, with the Email typed in", () => {
    const reaction = reactToError(
      httpError(409, "ACCOUNT_USER_EMAIL_EXISTS", "伺服器說：重複"),
      "create",
      t,
      "ann@example.com",
    );

    expect(reaction.notice).toEqual({
      variant: "error",
      message: "伺服器說：重複",
      description: "ann@example.com",
    });
    expect(reaction.keepForm).toBe(true);
  });

  it.each([
    ["create", "帳號未建立，請稍後再試"],
    ["resend", "原連結仍然有效，請稍後再試"],
  ] as const)(
    "adds the %s line under a mail failure, and does not read the list again",
    (operation, line) => {
      const reaction = reactToError(
        httpError(503, "ACCOUNT_SETUP_MAIL_FAILED", "寄不出去 X"),
        operation,
        t,
      );

      expect(reaction.notice).toEqual({
        variant: "error",
        message: "寄不出去 X",
        description: line,
        traceId: TRACE_ID,
      });
      expect(reaction.refreshList).toBe(false);
    },
  );

  it("explains a refused resend with ER-06 and reads the list again", () => {
    const reaction = reactToError(
      httpError(409, "ACCOUNT_SETUP_NOT_PENDING", "不能重發 X"),
      "resend",
      t,
    );

    expect(reaction.notice).toEqual({
      variant: "error",
      message: "不能重發 X",
      description:
        "這個帳號已經可以登入，或目前是停用狀態；停用中的帳號要先啟用才能重發。列表已重新整理。",
    });
    expect(reaction.refreshList).toBe(true);
  });
});

describe("reactToError: the page's sentence is the title, the backend message the line", () => {
  it.each([
    ["disable", "ACCOUNT_SEEDER_PROTECTED", "Seeder 管理員不可停用"],
    ["edit", "ACCOUNT_SEEDER_PROTECTED", "Seeder 管理員不可降為平台成員"],
    ["disable", "ACCOUNT_LAST_ADMIN", "無法停用這個帳號"],
    ["edit", "ACCOUNT_LAST_ADMIN", "無法改為平台成員"],
  ] as const)("on %s, %s reads %s over the backend message", (operation, code, title) => {
    const reaction = reactToError(httpError(409, code, "後端說明 Y"), operation, t);

    expect(reaction.notice).toEqual({
      variant: "error",
      message: title,
      description: "後端說明 Y",
    });
    expect(reaction.keepForm).toBe(true);
  });
});

describe("reactToError: page-state sentences for the site-wide codes", () => {
  it("shows ER-13 and ER-14 for a write conflict, whatever the backend said, and reads the list again", () => {
    const reaction = reactToError(
      httpError(409, "ACCOUNT_UPDATE_CONFLICT", "全站衝突句 Z"),
      "disable",
      t,
    );

    expect(reaction.notice).toEqual({
      variant: "error",
      message: "這次的變更沒有儲存",
      description: "同一時間有其他變更正在進行。列表已重新整理，請確認後再試一次。",
    });
    expect(reaction.refreshList).toBe(true);
  });

  it.each<[string, unknown, Record<string, string>]>([
    ["a 500", httpError(500, "INTERNAL_ERROR", "全站錯誤句 Z"), { traceId: TRACE_ID }],
    ["a network failure", new ApiError({ kind: "network", message: "Network request failed" }), {}],
    ["a CSRF refusal", httpError(403, "CSRF_FAILED"), { traceId: TRACE_ID }],
  ])("shows ER-13 and ER-15 for %s", (_label, error, trace) => {
    const reaction = reactToError(error, "edit", t);

    expect(reaction.notice).toEqual({
      variant: "error",
      message: "這次的變更沒有儲存",
      description: "平台暫時沒有回應，帳號維持原狀。請稍後再試。",
      ...trace,
    });
    expect(reaction.keepForm).toBe(true);
  });

  it("shows ER-16 and ER-17 for a missing account, reads the list again and closes the form", () => {
    const reaction = reactToError(httpError(404, "NOT_FOUND", "全站找不到句 Z"), "edit", t);

    expect(reaction.notice).toEqual({
      variant: "error",
      message: "找不到這個帳號",
      description: "列表已重新整理。",
    });
    expect(reaction.refreshList).toBe(true);
    expect(reaction.keepForm).toBe(false);
  });

  it("shows the form sentence for a 422 the form should have stopped", () => {
    const reaction = reactToError(httpError(422, "VALIDATION_FAILED"), "create", t);

    expect(reaction.notice).toEqual({ variant: "error", message: "請填寫姓名與有效 Email" });
  });
});

describe("reactToError: no toast", () => {
  it.each<[string, ApiError, UserOperation]>([
    ["a 403 PERMISSION_DENIED", httpError(403, "PERMISSION_DENIED"), "disable"],
    ["a 401 the boundary could not recover", httpError(401, "AUTH_REQUIRED"), "edit"],
  ])("hands %s to the guard instead of showing anything", (_label, error, operation) => {
    const reaction = reactToError(error, operation, t);

    expect(reaction.notice).toBeNull();
    expect(reaction.accessLost).toBe(true);
    expect(reaction.keepForm).toBe(false);
  });

  it("shows nothing for a cancelled request", () => {
    const reaction = reactToError(new ApiError({ kind: "aborted", message: "aborted" }), "edit", t);

    expect(reaction.notice).toBeNull();
    expect(reaction.accessLost).toBe(false);
  });
});

describe("reactToError: which notices carry the trace id (error-trace-id design D7)", () => {
  it.each<[string, ApiError, UserOperation]>([
    ["ACCOUNT_USER_EMAIL_EXISTS", httpError(409, "ACCOUNT_USER_EMAIL_EXISTS"), "create"],
    ["ACCOUNT_SEEDER_PROTECTED", httpError(409, "ACCOUNT_SEEDER_PROTECTED"), "disable"],
    ["ACCOUNT_LAST_ADMIN", httpError(409, "ACCOUNT_LAST_ADMIN"), "edit"],
    ["ACCOUNT_UPDATE_CONFLICT", httpError(409, "ACCOUNT_UPDATE_CONFLICT"), "disable"],
    ["NOT_FOUND", httpError(404, "NOT_FOUND"), "edit"],
    ["ACCOUNT_SETUP_NOT_PENDING", httpError(409, "ACCOUNT_SETUP_NOT_PENDING"), "resend"],
    ["VALIDATION_FAILED on create", httpError(422, "VALIDATION_FAILED"), "create"],
    ["VALIDATION_FAILED on edit", httpError(422, "VALIDATION_FAILED"), "edit"],
  ])("leaves the trace id out for %s", (_label, error, operation) => {
    const reaction = reactToError(error, operation, t);

    expect(reaction.notice).not.toBeNull();
    expect(reaction.notice).not.toHaveProperty("traceId");
  });

  it.each<[string, ApiError, UserOperation]>([
    ["VALIDATION_FAILED on disable", httpError(422, "VALIDATION_FAILED"), "disable"],
    ["VALIDATION_FAILED on enable", httpError(422, "VALIDATION_FAILED"), "enable"],
    ["VALIDATION_FAILED on resend", httpError(422, "VALIDATION_FAILED"), "resend"],
    ["an unknown code", httpError(409, "SOMETHING_NEW"), "edit"],
    ["a 500", httpError(500, "INTERNAL_ERROR"), "disable"],
    ["ACCOUNT_SETUP_MAIL_FAILED on create", httpError(503, "ACCOUNT_SETUP_MAIL_FAILED"), "create"],
    ["ACCOUNT_SETUP_MAIL_FAILED on resend", httpError(503, "ACCOUNT_SETUP_MAIL_FAILED"), "resend"],
  ])("carries the trace id for %s", (_label, error, operation) => {
    expect(reactToError(error, operation, t).notice).toMatchObject({ traceId: TRACE_ID });
  });

  it.each<[string, unknown]>([
    ["a value that is not an ApiError", new Error("boom")],
    ["a network failure", new ApiError({ kind: "network", message: "Network request failed" })],
    ["a timeout", new ApiError({ kind: "timeout", message: "Request timed out" })],
  ])("has no trace id for %s", (_label, error) => {
    const reaction = reactToError(error, "disable", t);

    expect(reaction.notice).not.toBeNull();
    expect(reaction.notice).not.toHaveProperty("traceId");
  });
});

describe("reactToError: deleting an account (account-deletion ui-design §資料來源, §提示文字)", () => {
  it("[06-01-S68] shows the backend's not-deactivated message alone, closes and reads the list again", () => {
    const reaction = reactToError(
      httpError(409, "ACCOUNT_USER_NOT_DEACTIVATED", "後端說：未停用 W"),
      "delete",
      t,
    );

    expect(reaction).toEqual({
      notice: { variant: "error", message: "後端說：未停用 W" },
      refreshList: true,
      keepForm: false,
      accessLost: false,
    });
  });

  it.each<UserOperation>(["edit", "enable", "disable", "resend"])(
    "on %s of an account deleted meanwhile, shows ER-13 and ER-14, not the backend's sentence, closes and reads the list again",
    (operation) => {
      const reaction = reactToError(
        httpError(409, "ACCOUNT_USER_DELETED", "後端說：已刪除 W"),
        operation,
        t,
      );

      expect(reaction).toEqual({
        notice: {
          variant: "error",
          message: "這次的變更沒有儲存",
          description: "同一時間有其他變更正在進行。列表已重新整理，請確認後再試一次。",
        },
        refreshList: true,
        keepForm: false,
        accessLost: false,
      });
    },
  );

  it.each(["ACCOUNT_SEEDER_PROTECTED", "ACCOUNT_LAST_ADMIN"])(
    "treats %s on delete as any other failure: ER-13 and ER-15 with the trace id, dialog kept",
    (code) => {
      const reaction = reactToError(httpError(409, code, "後端說明 Y"), "delete", t);

      expect(reaction.notice).toEqual({
        variant: "error",
        message: "這次的變更沒有儲存",
        description: "平台暫時沒有回應，帳號維持原狀。請稍後再試。",
        traceId: TRACE_ID,
      });
      expect(reaction.keepForm).toBe(true);
    },
  );

  it("keeps the dialog for a write conflict on delete, with ER-13 and ER-14, and reads the list again", () => {
    const reaction = reactToError(httpError(409, "ACCOUNT_UPDATE_CONFLICT"), "delete", t);

    expect(reaction.notice).toMatchObject({
      description: expect.stringContaining("同一時間") as string,
    });
    expect(reaction.keepForm).toBe(true);
    expect(reaction.refreshList).toBe(true);
  });
});
