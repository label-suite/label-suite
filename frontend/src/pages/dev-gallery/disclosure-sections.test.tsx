/**
 * The gallery's Tooltip section (sidebar-task-role-disable task 2.1): beside
 * the "?" help sample, a nav-hint sample shows an ordinary element wrapped in
 * `TooltipAnchor`, whose bubble is hidden from assistive technology while the
 * element describes itself once.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { renderGallery } from "./render-gallery.test-helper";

describe("gallery Tooltip section", () => {
  it("shows the help sample and the nav-hint sample", () => {
    renderGallery();
    const section = screen.getByRole("region", { name: "Tooltip" });

    expect(section.querySelector('[data-gallery-item="tooltip:sample:help"]')).not.toBeNull();
    expect(section.querySelector('[data-gallery-item="tooltip:sample:navHint"]')).not.toBeNull();
  });

  it("describes the nav-hint item once and shows its hidden bubble on hover", async () => {
    const user = userEvent.setup();
    renderGallery();
    const section = screen.getByRole("region", { name: "Tooltip" });
    const item = within(section).getByRole("link", { name: "資料集分析" });

    expect(item).toHaveAttribute("aria-disabled", "true");
    expect(item).toHaveAccessibleDescription("導覽項說明泡泡在項目右側，深底淺字。");

    await user.hover(item);

    const bubble = await screen.findByRole("tooltip", { hidden: true });
    expect(bubble.closest('[data-slot="tooltip-content"]')).toHaveAttribute(
      "data-variant",
      "navHint",
    );
    expect(item).toHaveAccessibleDescription("導覽項說明泡泡在項目右側，深底淺字。");
  });
});
