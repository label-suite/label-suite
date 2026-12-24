/**
 * The refused member actions' words (spec frontend-i18n 「成員管理與三個設定
 * 區塊的文字在任務詳情語言檔並依錯誤代碼選字」; ui-design §成員操作的狀態, W6):
 * each code maps to a language-file key and place; the backend's message never
 * reaches the result.
 */
import { describe, expect, it } from "vitest";

import { ApiError } from "@/api/api-error";

import { memberErrorOutcome, type MemberAction } from "./member-errors";

function refused(status: number, code: string): ApiError {
  return new ApiError({ kind: "http", status, code, message: `CANARY-${code}` });
}

describe("memberErrorOutcome", () => {
  it.each([
    ["add", 409, "TASK_MEMBER_DUPLICATE", "toast", "members.notices.duplicate", "warning", true],
    [
      "add",
      409,
      "TASK_MEMBER_ACCOUNT_UNAVAILABLE",
      "toast",
      "members.notices.addFailed",
      "error",
      true,
    ],
    ["add", 500, "INTERNAL_ERROR", "toast", "members.notices.addFailed", "error", false],
    ["invite", 400, "TASK_MEMBER_INVALID", "field", "members.invite.invalid", "error", false],
    ["invite", 409, "TASK_MEMBER_DUPLICATE", "field", "members.invite.duplicate", "error", false],
    [
      "invite",
      503,
      "TASK_MEMBER_INVITATION_NOT_SENT",
      "field",
      "members.invite.notSent",
      "error",
      false,
    ],
    [
      "invite",
      409,
      "TASK_MEMBER_INVITATION_UNAVAILABLE",
      "field",
      "members.invite.unavailable",
      "error",
      false,
    ],
    ["invite", 500, "INTERNAL_ERROR", "toast", "members.notices.failed", "error", false],
    ["status", 409, "TASK_LAST_LEADER", "toast", "members.list.lastLeader", "error", true],
    ["status", 404, "NOT_FOUND", "toast", "members.notices.changed", "warning", true],
    ["remove", 409, "TASK_LAST_LEADER", "toast", "members.list.lastLeader", "error", true],
    ["remove", 404, "NOT_FOUND", "toast", "members.notices.changed", "warning", true],
    ["remove", 403, "CSRF_FAILED", "toast", "members.notices.failed", "error", false],
    [
      "resend",
      503,
      "TASK_MEMBER_INVITATION_NOT_SENT",
      "toast",
      "members.invite.notSent",
      "error",
      false,
    ],
    ["resend", 404, "NOT_FOUND", "toast", "members.notices.changed", "warning", true],
    [
      "resend",
      409,
      "TASK_MEMBER_INVITATION_UNAVAILABLE",
      "toast",
      "members.list.resendUnavailable",
      "error",
      true,
    ],
    ["resend", 500, "INTERNAL_ERROR", "toast", "members.notices.failed", "error", true],
    ["impact", 500, "INTERNAL_ERROR", "toast", "members.notices.impactFailed", "error", false],
    ["impact", 404, "NOT_FOUND", "toast", "members.notices.changed", "warning", true],
  ] as const)("%s refused with %d %s", (action, status, code, place, key, variant, refresh) => {
    const outcome = memberErrorOutcome(action, refused(status, code));
    expect(outcome).toEqual({ place, key, variant, refresh });
    expect(JSON.stringify(outcome)).not.toMatch(/CANARY-/);
  });

  it.each(["add", "invite", "resend", "status", "remove", "impact"] as const)(
    "hands a lost permission on %s to the page",
    (action: MemberAction) => {
      expect(memberErrorOutcome(action, refused(403, "PERMISSION_DENIED")).place).toBe("page");
    },
  );

  it.each(["add", "invite"] as const)(
    "hands a task-level 404 on %s to the page",
    (action: MemberAction) => {
      expect(memberErrorOutcome(action, refused(404, "NOT_FOUND")).place).toBe("page");
    },
  );

  it("words a network failure with the general sentence", () => {
    expect(memberErrorOutcome("status", new Error("offline")).key).toBe("members.notices.failed");
  });

  it.each(["timeout", "network"] as const)(
    "reads the list again after a %s of 重寄邀請: the mail may have gone out",
    (kind) => {
      const outcome = memberErrorOutcome("resend", new ApiError({ kind, message: "CANARY-x" }));
      expect(outcome).toEqual({
        place: "toast",
        key: "members.notices.failed",
        variant: "error",
        refresh: true,
      });
    },
  );
});
