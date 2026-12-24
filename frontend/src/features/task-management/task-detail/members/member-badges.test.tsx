/**
 * The member list's status badge (ui-design §控制項變體與底色, W9; spec 03-03
 * §成員管理 第 14 條): every status has its word. The role badge moved to
 * `components/task-role-badge.test.tsx`.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MemberStatusBadge } from "./member-status-badge";

describe("MemberStatusBadge", () => {
  it.each([
    ["active", "啟用", "role"],
    ["disabled", "停用", "neutral"],
    ["invited", "邀請中", "neutral"],
    ["invitation_expired", "邀請已過期", "neutral"],
  ] as const)("draws %s as %s in %s", (status, text, variant) => {
    render(<MemberStatusBadge status={status} />);
    expect(screen.getByText(text)).toHaveAttribute("data-variant", variant);
  });
});
