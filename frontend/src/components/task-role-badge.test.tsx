/**
 * A task role as a read-only label (annotation-list-shell ui-design §移到共用處的部分;
 * spec task-members 「既有成員的角色改不了」): the page passes the role and its words.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TaskRoleBadge } from "./task-role-badge";

describe("TaskRoleBadge", () => {
  it.each([
    ["project_leader", "neutral"],
    ["reviewer", "role"],
    ["annotator", "success"],
  ] as const)("draws %s in the %s variant with the words it is given", (role, variant) => {
    render(<TaskRoleBadge role={role} label="給定的字" />);

    expect(screen.getByText("給定的字")).toHaveAttribute("data-variant", variant);
  });
});
