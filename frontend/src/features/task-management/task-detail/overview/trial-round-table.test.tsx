/**
 * The round history (spec task-overview 「試標回合表寫出每個回合的進度與結果」,
 * 「回合表有兩輪以上時標出輪次」).
 */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { TaskTrialRoundData } from "@/api/generated/label-suite.schemas";

import {
  OUTPUTS,
  computedRound,
  cycleData,
  outputData,
  roundData,
  sentBackCycle,
} from "./overview-fixtures.test-helper";
import { TrialRoundTable, type TrialRoundTableProps } from "./trial-round-table";

const DRAFT = "overview.rounds.emptyDraft";
const RUNNING = { completedAt: null, iaaStatus: null } as const;

function renderTable(props: Partial<TrialRoundTableProps>) {
  return render(
    <TrialRoundTable
      rounds={[]}
      cycles={[cycleData()]}
      status="waiting_iaa_confirmation"
      emptyKey="overview.rounds.empty"
      {...props}
    />,
  );
}

function renderRounds(...rounds: TaskTrialRoundData[]) {
  return renderTable({ rounds });
}

/** Every row of the table's body as one text, the separators included. */
function order(): string[] {
  return screen
    .getAllByRole("row")
    .slice(1)
    .map((row) =>
      row.dataset.testid === "trial-round-row"
        ? (within(row).getAllByRole("cell")[0]?.textContent ?? "")
        : row.textContent,
    );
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
    renderTable({ cycles: [], status: "draft", emptyKey: DRAFT });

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
      ["R1", "20", "3", "無法計算", "無法計算", "無法判定", "2026-12-20"],
      ["R2", "20", "3", "—", "—", "進行中", ""],
    ]);
  });

  it("separates the thousands of the counts", () => {
    renderRounds(roundData({ itemCount: 1248, annotatorsPerItem: 1024 }));

    expect(rows()[0]?.slice(0, 3)).toEqual(["R1", "1,248", "1,024"]);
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
      ["無法計算", "無法計算", "無法判定"],
    ]);
    expect(screen.getByTestId("trial-round-table")).not.toHaveTextContent("0.00");
  });

  it("算完而且有數值的回合顯示數值與結果, in two colours", () => {
    renderRounds(
      computedRound([outputData({ value: 0.7612, met: false })]),
      computedRound([outputData({ value: 0.8231 })], { roundNo: 2 }),
    );

    expect(rows().map((cells) => cells.slice(3, 6))).toEqual([
      ["0.76", "—", "未通過"],
      ["0.82", "—", "已通過"],
    ]);
    const [failed, passed] = screen.getAllByTestId("trial-round-result");
    expect(failed).toHaveClass("text-error");
    expect(passed).toHaveClass("text-success");
  });

  it("好幾種輸出類型: one line each, IAA and Std side by side, and one result", () => {
    renderRounds(
      computedRound([OUTPUTS.passed, OUTPUTS.below, OUTPUTS.uncomputable, OUTPUTS.notMeasured]),
    );

    const [, , , iaa, std, result] = within(screen.getByTestId("trial-round-row")).getAllByRole(
      "cell",
    );
    const lines = (cell: HTMLElement | undefined) =>
      cell === undefined
        ? []
        : within(cell)
            .getAllByTestId("round-output-line")
            .map((line) => line.textContent);
    expect(lines(iaa)).toEqual([
      "單一標籤 0.84",
      "實體辨識 0.71",
      "關係識別 無法計算",
      "自由文字 不適用—由審核員評估",
    ]);
    expect(lines(std)).toEqual(["—", "—", "無法計算", "—"]);
    expect(result).toHaveTextContent(/^未通過$/);
  });
});

describe("TrialRoundTable with cycles", () => {
  const FIRST = roundData();
  const SECOND = roundData({ cycleNo: 2 });
  const SENT_BACK = sentBackCycle("標記說明要重寫");
  const OPEN = cycleData({ cycleNo: 2 });

  it("已關閉的輪次留在回合表上", () => {
    renderTable({ rounds: [FIRST, SECOND], cycles: [SENT_BACK, OPEN] });

    expect(order()).toEqual([
      "第 1 輪試標（已退回：標記說明要重寫）",
      "R1",
      "第 2 輪試標（進行中）",
      "R1",
    ]);
  });

  it("剛退回還沒發新回合: one cycle has no separator, and its reason is nowhere", () => {
    renderTable({ rounds: [FIRST], cycles: [SENT_BACK], status: "draft" });

    expect(order()).toEqual(["R1"]);
    expect(document.body).not.toHaveTextContent("標記說明要重寫");
  });

  it("第二次退回還沒發新回合: both separators with their reasons", () => {
    renderTable({
      rounds: [FIRST, SECOND],
      cycles: [SENT_BACK, sentBackCycle("第二次的原因", { cycleNo: 2 })],
      status: "draft",
    });

    expect(order()).toEqual([
      "第 1 輪試標（已退回：標記說明要重寫）",
      "R1",
      "第 2 輪試標（已退回：第二次的原因）",
      "R1",
    ]);
  });

  it.each([
    ["dry_run_in_progress", OPEN, "第 2 輪試標（進行中）"],
    ["official_run_in_progress", OPEN, "第 2 輪試標"],
    ["completed", cycleData({ cycleNo: 2, closeReason: "completed" }), "第 2 輪試標"],
  ] as const)("試標結束後的輪次: %s", (status, current, text) => {
    renderTable({ rounds: [FIRST, SECOND], cycles: [SENT_BACK, current], status });

    expect(order()[2]).toBe(text);
  });

  it("gives every cycle its own row group, with one separator over all its rounds", () => {
    renderTable({
      rounds: [FIRST, roundData({ roundNo: 2 }), SECOND],
      cycles: [SENT_BACK, OPEN],
    });

    // The first group is the table's header.
    const groups = screen.getAllByRole("rowgroup").slice(1);
    expect(groups.map((group) => within(group).getAllByRole("row").length)).toEqual([3, 2]);
  });
});
