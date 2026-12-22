/**
 * GuidelineRoleSection without the props the task detail adds
 * (task-members-settings design D14): task creation's group stays exactly
 * as it was — no stored rows, no notes, the 「再建立任務」 sentence.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { plainClasses } from "@/test/plain-classes";

import { GuidelineRoleSection } from "./guideline-role-section";
import type { GuidelineFile } from "./task-new-guidelines-store";

describe("GuidelineRoleSection without the optional props", () => {
  it("draws only the added files and task creation's over-limit sentence", () => {
    render(
      <GuidelineRoleSection
        group="annotator"
        value={{ text: "x".repeat(11), files: [] }}
        maxLength={10}
        locked={false}
        onTextChange={vi.fn()}
        onFiles={vi.fn()}
        onRemove={vi.fn()}
      />,
    );

    expect(
      screen.getByText("說明最多 10 字，目前 11 字，請刪減後再建立任務。"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });
});

const FILE: GuidelineFile = {
  id: "guideline-1",
  file: new File(["%PDF"], "guide.pdf", { type: "application/pdf" }),
  kind: "pdf",
};

describe("GuidelineRoleSection's file rows", () => {
  it("draws the remove button red under the pointer, with no colour of the row's own (#1177)", () => {
    render(
      <GuidelineRoleSection
        group="annotator"
        value={{ text: "", files: [FILE] }}
        maxLength={10}
        locked={false}
        onTextChange={vi.fn()}
        onFiles={vi.fn()}
        onRemove={vi.fn()}
      />,
    );

    const remove = screen.getByRole("button", { name: /guide\.pdf/ });
    expect(remove).toHaveAttribute("data-variant", "ghost-error");
    expect(remove).toHaveAttribute("data-size", "sm");
    expect(plainClasses(remove, /^text-(?!\()/)).toEqual(["text-muted-foreground"]);
  });
});
