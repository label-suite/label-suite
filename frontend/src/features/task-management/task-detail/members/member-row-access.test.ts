/**
 * The row actions (spec task-members 「成員管理分頁由上而下是加入成員、目前成員
 * 清單與審核指派」「最後一位啟用中的專案負責人不能停用或移除」): active, disabled
 * and invited × last active leader × `canManageMembers`.
 */
import { describe, expect, it } from "vitest";

import type { TaskMemberDataStatus } from "@/api/generated/label-suite.schemas";

import { memberRowAccess } from "./member-row-access";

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
