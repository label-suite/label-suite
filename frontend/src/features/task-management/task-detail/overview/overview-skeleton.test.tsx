/** The two skeleton cards of the loading content (ui-design §元件樹 OverviewSkeleton). */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { OverviewSkeleton } from "./overview-skeleton";

describe("OverviewSkeleton", () => {
  it("is two cards of skeleton bars, hidden from assistive technology, with no text", () => {
    const { container } = render(<OverviewSkeleton />);

    expect(container.querySelectorAll("[data-slot='card']")).toHaveLength(2);
    expect(container.querySelectorAll("[data-slot='skeleton']")).toHaveLength(7);
    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
    expect(container.textContent).toBe("");
  });
});
