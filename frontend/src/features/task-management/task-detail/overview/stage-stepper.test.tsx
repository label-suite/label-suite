/** The four-step indicator (spec task-overview 「四節點依任務狀態停在對應的節點」). */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StageStepper } from "./stage-stepper";

function states(container: HTMLElement): (string | null)[] {
  return [...container.querySelectorAll("li")].map((li) => li.getAttribute("data-state"));
}

describe("StageStepper", () => {
  it("等待 IAA 確認落在試標階段: the second node is current and hidden from assistive technology", () => {
    const { container } = render(<StageStepper step="trial" />);

    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
    expect(states(container)).toEqual(["done", "current", "ahead", "ahead"]);
    expect(container.textContent).toBe("草稿試標階段正式標記中已完成");
  });

  it("已完成停在最後一個節點: the first three are done", () => {
    const { container } = render(<StageStepper step="completed" />);

    expect(states(container)).toEqual(["done", "done", "done", "current"]);
  });

  it("stops a draft on its first node", () => {
    const { container } = render(<StageStepper step="draft" />);

    expect(states(container)).toEqual(["current", "ahead", "ahead", "ahead"]);
  });
});
