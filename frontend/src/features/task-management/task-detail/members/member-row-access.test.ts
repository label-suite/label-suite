/**
 * The row actions (spec task-members 「成員管理分頁由上而下是加入成員、目前成員
 * 清單與審核指派」「最後一位啟用中的專案負責人不能停用或移除」): active, disabled
 * and invited × last active leader × `canManageMembers`.
 */
import { describe, expect, it } from "vitest";

import type { TaskMemberDataStatus } from "@/api/generated/label-suite.schemas";

import { memberDisplayName, memberRowAccess, memberRowIds } from "./member-row-access";

describe("memberRowAccess", () => {
  it.each([
    [
      "active",
      false,
      true,
      { remove: "available", toggle: "disable", toggleState: "available", reason: null },
    ],
    [
      "active",
      true,
      true,
      { remove: "blocked", toggle: "disable", toggleState: "blocked", reason: "lastLeader" },
    ],
    [
      "disabled",
      false,
      true,
      { remove: "available", toggle: "enable", toggleState: "available", reason: null },
    ],
    [
      "disabled",
      true,
      true,
      { remove: "available", toggle: "enable", toggleState: "available", reason: null },
    ],
    [
      "invited",
      false,
      true,
      { remove: "available", toggle: "none", toggleState: "hidden", reason: null },
    ],
    [
      "invited",
      true,
      true,
      { remove: "available", toggle: "none", toggleState: "hidden", reason: null },
    ],
    [
      "active",
      false,
      false,
      { remove: "hidden", toggle: "none", toggleState: "hidden", reason: null },
    ],
    [
      "active",
      true,
      false,
      { remove: "hidden", toggle: "none", toggleState: "hidden", reason: null },
    ],
    [
      "disabled",
      false,
      false,
      { remove: "hidden", toggle: "none", toggleState: "hidden", reason: null },
    ],
    [
      "invited",
      false,
      false,
      { remove: "hidden", toggle: "none", toggleState: "hidden", reason: null },
    ],
  ] as const)(
    "a %s row, last active leader %s, canManageMembers %s",
    (status: TaskMemberDataStatus, lastActiveLeader, canManage, expected) => {
      expect(memberRowAccess({ status, lastActiveLeader }, canManage)).toEqual(expected);
    },
  );
});

describe("memberDisplayName", () => {
  const deleted = (code: string) => `#${code}`;

  it("shows an invitation's Email, a name, or a deleted account's code", () => {
    expect(
      memberDisplayName(
        { kind: "invitation", name: null, email: "a@example.com", deletedCode: null },
        deleted,
      ),
    ).toBe("a@example.com");
    expect(
      memberDisplayName({ kind: "membership", name: "A", email: null, deletedCode: null }, deleted),
    ).toBe("A");
    expect(
      memberDisplayName(
        { kind: "membership", name: null, email: null, deletedCode: "U1" },
        deleted,
      ),
    ).toBe("#U1");
  });
});

describe("memberRowIds", () => {
  it("derives each row's button and reason ids", () => {
    expect(memberRowIds("r1")).toEqual({
      remove: "member-r1-remove",
      toggle: "member-r1-toggle",
      reason: "member-r1-reason",
    });
  });
});
