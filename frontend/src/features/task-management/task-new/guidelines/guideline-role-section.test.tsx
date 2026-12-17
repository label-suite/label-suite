/**
 * GuidelineRoleSection without the props the task detail adds
 * (task-members-settings design D14): task creation's group stays exactly
 * as it was — no stored rows, no notes, the 「再建立任務」 sentence.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { GuidelineRoleSection } from "./guideline-role-section";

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
