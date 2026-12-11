/**
 * The progress bar (design/system progress-bar.md; task-new-basics design D8,
 * ui-design §共用層異動): a named progressbar whose value is read out.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Progress } from "./progress";

describe("Progress", () => {
  it("is a progressbar named by the caller, reporting its value out of 100", () => {
    render(<Progress value={40} aria-label="reviews.json" />);

    const bar = screen.getByRole("progressbar", { name: "reviews.json" });
    expect(bar).toHaveAttribute("aria-valuenow", "40");
    expect(bar).toHaveAttribute("aria-valuemin", "0");
    expect(bar).toHaveAttribute("aria-valuemax", "100");
  });

  it("fills the track to the value", () => {
    render(<Progress value={65} aria-label="任務完成度" />);

    const fill = screen
      .getByRole("progressbar", { name: "任務完成度" })
      .querySelector<HTMLElement>('[data-slot="progress-fill"]');
    expect(fill?.style.width).toBe("65%");
  });
});
