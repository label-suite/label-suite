/** The round history (spec task-overview 「試標回合歷程一個回合一列，沒有回合時不畫任何列」). */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { TaskTrialRoundData } from "@/api/generated/label-suite.schemas";

import { roundData } from "./overview-fixtures.test-helper";
import { TrialRoundTable } from "./trial-round-table";

const DRAFT = "overview.rounds.emptyDraft";
const RUNNING = { completedAt: null, iaaStatus: null } as const;

function renderRounds(...rounds: TaskTrialRoundData[]) {
  return render(<TrialRoundTable rounds={rounds} emptyKey="overview.rounds.empty" />);
}

/** Every body row's cells. */
function rows(): string[][] {
  return screen.getAllByTestId("trial-round-row").map((row) =>
    within(row)
      .getAllByRole("cell")
      .map((cell) => cell.textContent),
  );
}

describe("TrialRoundTable", () => {
  it("草稿任務的回合歷程沒有列: the title, the description and the draft sentence, no table", () => {
    render(<TrialRoundTable rounds={[]} emptyKey={DRAFT} />);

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
    renderRounds();

    expect(screen.getByText("尚未建立任何試標回合。")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("回合表有七個欄位, in a focusable region named by the title", () => {
    renderRounds(roundData(), roundData({ roundNo: 2 }));

    expect(screen.getAllByRole("columnheader").map((head) => head.textContent)).toEqual([
      "回合",
      "筆數",
      "標記者",
      "IAA",
      "Std",
      "結果",
      "完成時間",
    ]);
    expect(screen.getByRole("table", { name: "試標回合歷程" })).toBe(
      screen.getByTestId("trial-round-table"),
    );
    const box = screen
      .getAllByRole("region", { name: "試標回合歷程" })
      .filter((region) => region.tabIndex === 0);
    expect(box).toHaveLength(1);
  });

  it("進行中的回合也在表上, after the finished one, with an empty completion time", () => {
    renderRounds(roundData(), roundData({ roundNo: 2, ...RUNNING }));

    expect(rows()).toEqual([
      ["R1", "20", "3", "無法計算", "—", "無法判定", "2026-12-20"],
      ["R2", "20", "3", "—", "—", "進行中", ""],
    ]);
  });

  it("試標回合表不畫連接線: the lines are the cells' lower borders, and a date is one line", () => {
    renderRounds(roundData(), roundData({ roundNo: 2 }), roundData({ roundNo: 3 }));

    expect(rows()).toHaveLength(3);
    const table = screen.getByTestId("trial-round-table");
    expect(table.innerHTML).not.toMatch(/border-(l|r|x)\b|connector/);
    expect(table).toHaveClass("whitespace-nowrap");
  });

  it("回合結果分得出計算中與失敗, with no 0.00", () => {
    renderRounds(
      roundData({ iaaStatus: "pending" }),
      roundData({ roundNo: 2, iaaStatus: "failed" }),
      roundData({ roundNo: 3, iaaStatus: "uncomputable" }),
    );

    expect(rows().map((cells) => cells.slice(3, 6))).toEqual([
      ["—", "—", "計算中"],
      ["—", "—", "計算失敗"],
      ["無法計算", "—", "無法判定"],
    ]);
    expect(screen.getByTestId("trial-round-table")).not.toHaveTextContent("0.00");
  });

  it("算完而且有數值的回合先不顯示數值", () => {
    renderRounds(roundData({ iaaStatus: "computed" }));

    expect(rows()[0]?.slice(3, 6)).toEqual(["—", "—", "無法判定"]);
    expect(screen.queryByText(/已通過|未通過/)).toBeNull();
  });

  it("keeps the rounds of an earlier cycle, oldest first", () => {
    renderRounds(roundData({ itemCount: 7 }), roundData({ cycleNo: 2, itemCount: 9 }));

    expect(rows().map((cells) => cells.slice(0, 2))).toEqual([
      ["R1", "7"],
      ["R1", "9"],
    ]);
  });
});
