/** The Status Pill primitive (annotator-list-view ui-design §元件樹; design/system status-pill.md). */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StatusPill, statusPillToneValues } from "./status-pill";

describe("StatusPill", () => {
  it.each([
    ["success", "bg-success-bg", "text-success"],
    ["warning", "bg-warning-bg", "text-warning"],
    ["error", "bg-error-bg", "text-error"],
    ["info", "bg-info-bg", "text-info"],
    ["cta", "bg-background", "text-cta"],
    ["primary", "bg-accent", "text-accent-foreground"],
    ["official", "bg-official-run-bg", "text-official-run"],
    ["neutral", "bg-background", "text-muted-foreground"],
    ["muted", "bg-border", "text-muted-foreground"],
    ["ink", "bg-border", "text-foreground"],
  ] as const)("draws the %s tone as a soft, borderless, bold full pill", (tone, ground, ink) => {
    render(<StatusPill tone={tone}>已送出</StatusPill>);

    const pill = screen.getByText("已送出");
    expect(pill).toHaveAttribute("data-tone", tone);
    expect(pill).toHaveClass(ground, ink, "rounded-full", "font-bold");
    expect(
      [...pill.classList].some((name) => name === "border" || name.startsWith("border-")),
    ).toBe(false);
  });

  it("gives every declared tone colours of its own", () => {
    const classes = statusPillToneValues.map((tone) => {
      const { container, unmount } = render(<StatusPill tone={tone}>{tone}</StatusPill>);
      const name = container.firstElementChild?.className;
      unmount();
      return name;
    });
    expect(statusPillToneValues).toHaveLength(10);
    expect(new Set(classes).size).toBe(statusPillToneValues.length);
  });

  it("passes the span's own attributes on", () => {
    render(
      <StatusPill tone="muted" data-status="pending" className="self-start">
        待處理
      </StatusPill>,
    );
    expect(screen.getByText("待處理")).toHaveAttribute("data-status", "pending");
    expect(screen.getByText("待處理")).toHaveClass("self-start");
  });
});
