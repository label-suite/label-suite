/**
 * The member list's badges (ui-design §控制項變體與底色, W9; spec 03-03 §成員管理
 * 第 14 條): every role and status has its word, and reviewers and annotators
 * differ in colour.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MemberRoleBadge } from "./member-role-badge";
import { MemberStatusBadge } from "./member-status-badge";

describe("MemberRoleBadge", () => {
  it.each([
    ["project_leader", "專案負責人", "neutral"],
    ["reviewer", "審核員", "role"],
    ["annotator", "標記員", "success"],
  ] as const)("draws %s as %s in %s", (role, text, variant) => {
    render(<MemberRoleBadge role={role} />);
    expect(screen.getByText(text)).toHaveAttribute("data-variant", variant);
  });
});

describe("MemberStatusBadge", () => {
  it.each([
    ["active", "啟用", "role"],
    ["disabled", "停用", "neutral"],
    ["invited", "邀請中", "neutral"],
  ] as const)("draws %s as %s in %s", (status, text, variant) => {
    render(<MemberStatusBadge status={status} />);
    expect(screen.getByText(text)).toHaveAttribute("data-variant", variant);
  });
});
