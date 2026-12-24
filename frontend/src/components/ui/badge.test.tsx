import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Badge, TASK_BADGE_SHAPE, badgeVariantValues } from "./badge";

describe("Badge", () => {
  it("declares exactly the success, warning, error, info, neutral, role and official variants", () => {
    expect([...badgeVariantValues]).toEqual([
      "success",
      "warning",
      "error",
      "info",
      "neutral",
      "role",
      "official",
    ]);
  });

  it("draws the official variant only from the mapping layer's official-run names", () => {
    render(<Badge variant="official">正式標記</Badge>);

    const badge = screen.getByText("正式標記");
    expect(badge).toHaveAttribute("data-variant", "official");
    expect(badge).toHaveClass(
      "text-official-run",
      "bg-official-run-bg",
      "border-official-run-border",
    );
    expect(badge.className).not.toMatch(/accent/);
  });

  it("draws the role variant as a primary-family pill", () => {
    render(<Badge variant="role">平台成員</Badge>);

    const badge = screen.getByText("平台成員");
    expect(badge).toHaveAttribute("data-variant", "role");
    expect(badge).toHaveClass("rounded-full", "bg-accent", "text-accent-foreground");
    expect(badge).toHaveClass("border-primary-border");
  });

  it("renders every declared variant with its text", () => {
    for (const variant of badgeVariantValues) {
      const { unmount } = render(<Badge variant={variant}>{variant}</Badge>);
      expect(screen.getByText(variant)).toHaveAttribute("data-variant", variant);
      unmount();
    }
  });

  it("is neutral when no variant is given", () => {
    render(<Badge>Draft</Badge>);
    expect(screen.getByText("Draft")).toHaveAttribute("data-variant", "neutral");
  });

  it("exports the task badges' small-radius shape, not the pill", () => {
    expect(TASK_BADGE_SHAPE).toBe("rounded-(--radius-sm)");
  });
});
