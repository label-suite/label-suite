/** The round history (spec task-overview 「試標回合歷程在沒有回合資料時不畫任何列」). */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TrialRoundTable } from "./trial-round-table";

describe("TrialRoundTable", () => {
  it("草稿任務的回合歷程沒有列: the title, the description and the draft sentence, no table", () => {
    render(<TrialRoundTable emptyKey="overview.rounds.emptyDraft" />);

    const title = screen.getByRole("heading", { level: 3, name: "試標回合歷程" });
    // Sans-serif in the prototype (`h3.sub-panel-title`), so neither shared heading class (#1176).
    expect(title).not.toHaveClass("heading-card");
    expect(title).not.toHaveClass("font-heading");
    expect(
      screen.getByText(
        "每個回合使用新的抽樣樣本；IAA 未達標不會擋下推進，可以直接開始正式標記或再試標一回合。",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("尚未建立任何試標回合。先建立 R1 再開始追蹤一致性。"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("非草稿任務沒有回合資料時不畫假的列", () => {
    render(<TrialRoundTable emptyKey="overview.rounds.unavailable" />);

    expect(screen.getByText("試標回合資料尚未開放。")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryAllByRole("row")).toEqual([]);
  });
});
