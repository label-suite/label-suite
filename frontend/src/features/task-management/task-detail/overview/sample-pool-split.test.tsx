/** The sample pool (spec task-overview 「樣本池分配逐回合畫出區段，沒有資料時只畫空的軌道」). */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { TaskOverviewData } from "@/api/generated/label-suite.schemas";

import {
  draftOverview,
  emptyOverview,
  roundData,
  runningOverview,
  waitingOverview,
} from "./overview-fixtures.test-helper";
import { overviewModel } from "./overview-model";
import { SamplePoolSplit } from "./sample-pool-split";

function renderPool(overview: TaskOverviewData) {
  const { samplePool } = overviewModel(overview);
  return render(<SamplePoolSplit {...samplePool} />);
}

/** The bar's segments as [width, colour], left to right. */
function bar(): [string, string][] {
  return screen
    .queryAllByTestId("sample-pool-segment")
    .map((segment) => [segment.style.width, segment.style.backgroundColor]);
}

function legend(): string[] {
  return screen.queryAllByTestId("sample-pool-legend-item").map((item) => item.textContent);
}

const TWO_ROUNDS = waitingOverview({
  currentRoundNo: 2,
  rounds: [roundData({ itemCount: 10 }), roundData({ roundNo: 2, itemCount: 10 })],
});

describe("SamplePoolSplit", () => {
  it("沒有資料集時的樣本池: 總筆數 —, an empty named bar and no legend", () => {
    renderPool(emptyOverview("draft"));

    expect(screen.getByText("樣本池分配")).toBeInTheDocument();
    expect(screen.getByTestId("overview-split-summary")).toHaveTextContent(/^總筆數 —$/);
    expect(screen.getByRole("img", { name: "資料分配比例" }).childElementCount).toBe(0);
    expect(legend()).toEqual([]);
  });

  it("草稿任務的樣本池只顯示總筆數: one colour across the bar", () => {
    renderPool(draftOverview());

    expect(screen.getByTestId("overview-split-summary")).toHaveTextContent(/^總筆數 100 筆$/);
    expect(screen.getByRole("img", { name: "資料分配比例" })).toBe(
      screen.getByTestId("sample-pool-bar"),
    );
    expect(bar()).toEqual([["100%", "var(--data-split-total)"]]);
    expect(legend()).toEqual(["總筆數 100 筆"]);
  });

  it("概覽顯示樣本池分配: R1, R2 and the official pool at 10%, 10% and 80%", () => {
    renderPool(TWO_ROUNDS);

    expect(bar()).toEqual([
      ["10%", "var(--data-round-1)"],
      ["10%", "var(--data-round-2)"],
      ["80%", "var(--data-split-official)"],
    ]);
  });

  it("樣本池顯示三段摘要, and the legend in the bar's order and colours", () => {
    renderPool(TWO_ROUNDS);

    expect(screen.getByTestId("overview-split-summary")).toHaveTextContent(
      /^總筆數 100 筆 · 已用試標 20 筆 · 可進正式 80 筆$/,
    );
    expect(legend()).toEqual(["R1 10 筆", "R2 10 筆", "正式 80 筆"]);
    const dots = screen
      .getAllByTestId("sample-pool-legend-item")
      .map((item) => item.querySelector<HTMLElement>("[data-slot='color-dot']"));
    expect(dots.map((dot) => dot?.style.backgroundColor)).toEqual(bar().map(([, color]) => color));
    expect(screen.getAllByTestId("legend-count").map((count) => count.textContent)).toEqual([
      "10 筆",
      "10 筆",
      "80 筆",
    ]);
  });

  it("separates the thousands of every count", () => {
    renderPool(
      waitingOverview({
        totalItemCount: 12480,
        usedTrialItemCount: 1248,
        officialPoolItemCount: 11232,
        rounds: [roundData({ itemCount: 1248 })],
      }),
    );

    expect(screen.getByTestId("overview-split-summary")).toHaveTextContent(
      /^總筆數 12,480 筆 · 已用試標 1,248 筆 · 可進正式 11,232 筆$/,
    );
    expect(legend()).toEqual(["R1 1,248 筆", "正式 11,232 筆"]);
  });

  it("正式標記池用完與超過五個回合", () => {
    const { unmount } = renderPool(
      waitingOverview({
        usedTrialItemCount: 100,
        officialPoolItemCount: 0,
        rounds: [roundData({ itemCount: 100 })],
      }),
    );
    expect(legend()).toEqual(["R1 100 筆"]);
    expect(screen.getByTestId("overview-split-summary")).toHaveTextContent("可進正式 0 筆");
    unmount();

    renderPool(
      waitingOverview({
        currentRoundNo: 6,
        usedTrialItemCount: 30,
        officialPoolItemCount: 70,
        rounds: [1, 2, 3, 4, 5, 6].map((roundNo) => roundData({ roundNo, itemCount: 5 })),
      }),
    );
    const colors = bar().map(([, color]) => color);
    expect(colors.every((color, index) => color !== colors[index + 1])).toBe(true);
    expect(colors.slice(0, 6)).not.toContain("var(--data-split-official)");
    expect(legend().map((text) => text.split(" ")[0])).toEqual([
      "R1",
      "R2",
      "R3",
      "R4",
      "R5",
      "R6",
      "正式",
    ]);
  });

  it("樣本池只畫目前這一輪", () => {
    renderPool(
      runningOverview({
        currentCycleNo: 2,
        usedTrialItemCount: 10,
        officialPoolItemCount: 90,
        rounds: [
          roundData(),
          roundData({ cycleNo: 2, itemCount: 10, completedAt: null, iaaStatus: null }),
        ],
      }),
    );

    expect(screen.getByTestId("overview-split-summary")).toHaveTextContent("已用試標 10 筆");
    expect(legend()).toEqual(["R1 10 筆", "正式 90 筆"]);
  });

  it("rounds the bar's two ends on the segments themselves, as the prototype does", () => {
    renderPool(TWO_ROUNDS);

    for (const segment of screen.getAllByTestId("sample-pool-segment")) {
      expect(segment).toHaveClass("first:rounded-l-md", "last:rounded-r-md");
    }
  });

  it("has no width transition for people who ask for less motion", () => {
    renderPool(draftOverview());

    expect(screen.getByTestId("sample-pool-segment")).toHaveClass("motion-reduce:transition-none");
  });
});
