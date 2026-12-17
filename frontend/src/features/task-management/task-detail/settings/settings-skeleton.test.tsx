/** The settings tab's first read (ui-design §畫面狀態 loading; UXC-08). */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SettingsSkeleton } from "./settings-skeleton";

describe("SettingsSkeleton", () => {
  it("has five navigation bars and one card, says loading once and shows no value", () => {
    const { container } = render(<SettingsSkeleton />);

    expect(screen.getByRole("status")).toHaveTextContent("載入中");
    expect(container.querySelector("[aria-busy='true']")).not.toBeNull();
    expect(
      container.querySelectorAll("[data-testid='settings-skeleton-nav'] [data-slot='skeleton']"),
    ).toHaveLength(5);
    expect(container.querySelector("[data-testid='settings-skeleton-card']")).not.toBeNull();
    expect(screen.queryByText(/尚無資料/)).toBeNull();
  });
});
