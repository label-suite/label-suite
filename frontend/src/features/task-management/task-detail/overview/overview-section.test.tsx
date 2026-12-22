/** The overview's card: a section named by its h2 (ui-design §元件樹 OverviewSection). */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { OverviewSection } from "./overview-section";

describe("OverviewSection", () => {
  it("is a region named by its level-two title, holding its blocks", () => {
    render(
      <OverviewSection title="任務狀態與執行控制">
        <p>內容</p>
      </OverviewSection>,
    );

    const region = screen.getByRole("region", { name: "任務狀態與執行控制" });
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("任務狀態與執行控制");
    expect(region).toHaveTextContent("內容");
    expect(screen.getByRole("heading", { level: 2 })).toHaveClass(
      "heading-card",
      "text-foreground",
    );
  });
});
