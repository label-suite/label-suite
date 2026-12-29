/**
 * The task information card (annotation-list-shell 8.2; spec 04-01 §任務資訊卡,
 * §兩種入口並存; ui-design §任務資訊卡): the summary, the progress bar, the
 * status badge and the quick entry, for an annotator and for a reviewer. The
 * numbers are the backend's and are only written out.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation, useNavigationType } from "react-router";
import { afterEach, describe, expect, it } from "vitest";

import type { AnnotationTaskData, ReviewSummaryData } from "@/api/generated/label-suite.schemas";
import { readTaskAddress } from "@/lib/annotation-address";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { taskData, workStats } from "./annotation-fixtures.test-helper";
import { REVIEWER_TASK, agreementOf, reviewSummary } from "./review/review-fixtures.test-helper";
import { TaskInfoCard } from "./task-info-card";

/** The URL and the way it was reached, for the quick review's notice. */
function Where() {
  const location = useLocation();
  const type = useNavigationType();
  return <output data-testid="where">{`${type} ${location.pathname}${location.search}`}</output>;
}

/** Draws the card for `task` at `query`; a reviewer's with `summary`. */
function renderCard(
  task: AnnotationTaskData,
  query = "",
  summary: ReviewSummaryData | null = task.actingRole === "reviewer" ? reviewSummary() : null,
) {
  const search = new URLSearchParams(
    `task_id=${task.taskId}&role=${task.actingRole}&run_type=${task.runType}${query}`,
  );
  const address = readTaskAddress(search);
  if (address === null) throw new Error("the fixture names a task");
  return render(
    <MemoryRouter initialEntries={[`/annotation/annotation-list?${search.toString()}`]}>
      <TaskInfoCard
        task={task}
        address={address}
        review={summary && { summary, unsubmitted: { kind: "reading" } }}
        notify={() => undefined}
      />
      <Where />
    </MemoryRouter>,
  );
}

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

const OFFICIAL = { runType: "official_run", cycleNo: null, roundNo: null, itemCount: 80 } as const;

describe("標記員的進度摘要", () => {
  it("[04-01-S40] 進度摘要的兩段: the rate, today, the speed and the count of the official run", () => {
    renderCard(taskData(OFFICIAL));

    expect(
      screen.getByText("完成率 40.0% · 今日完成 3 筆 · 平均速度 2.5 分/筆 · 共 80 筆資料"),
    ).toBeVisible();
  });

  it("[04-01-S41] 試標階段的筆數段二選一: the trial count, not the official one", () => {
    renderCard(taskData({ cycleNo: 1, roundNo: 2, itemCount: 10 }));

    const summary = screen.getByText(/本回合清單 10 筆/);
    expect(summary).toHaveTextContent("第 1 輪 · 試標回合 R2 · 本回合清單 10 筆");
    expect(screen.queryByText(/共 \d+ 筆資料/)).toBeNull();
  });

  it("[04-01-S43] 只有一輪也標輪次: the first cycle is named, too", () => {
    renderCard(taskData({ cycleNo: 1, roundNo: 1, itemCount: 4 }));

    expect(screen.getByText(/第 1 輪 · 試標回合 R1/)).toBeVisible();
  });

  it("in English one item of a dry run is an item, not items", async () => {
    await changeInterfaceLanguage("en");
    renderCard(taskData({ cycleNo: 1, roundNo: 1, itemCount: 1 }));

    expect(screen.getByText(/Cycle 1 · trial round R1 · This round: 1 item$/)).toBeVisible();
  });

  it("names the cycle that went back to draft, and an official run not begun with 0 items", () => {
    const { unmount } = renderCard(
      taskData({ cycleNo: 2, roundNo: 1, itemCount: 0, workStats: null }),
    );
    expect(screen.getByText("第 2 輪 · 試標回合 R1 · 本回合清單 0 筆")).toBeVisible();
    unmount();

    renderCard(taskData({ ...OFFICIAL, itemCount: 0, workStats: null }));
    expect(screen.getByText("共 0 筆資料")).toBeVisible();
  });

  it("[04-01-S205] writes an unknown speed as 未知, never 0", () => {
    renderCard(taskData({ ...OFFICIAL, workStats: workStats({ averageMinutesPerItem: null }) }));

    expect(screen.getByText(/平均速度 未知/)).toBeVisible();
    expect(screen.queryByText(/平均速度 0/)).toBeNull();
  });

  it("[04-01-S46] 查不到工作統計就退回筆數段: only the count, and the bar at 0", () => {
    renderCard(taskData({ ...OFFICIAL, itemCount: 0, workStats: null }));

    expect(screen.queryByText(/完成率/)).toBeNull();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  });

  it("says one item in the singular in English", async () => {
    const { changeInterfaceLanguage } = await import("@/lib/i18n");
    await changeInterfaceLanguage("en");
    try {
      renderCard(taskData({ ...OFFICIAL, itemCount: 1 }));
      expect(screen.getByText(/1 item total/)).toBeVisible();
    } finally {
      await changeInterfaceLanguage("zh-TW");
    }
  });
});

describe("進度條與狀態徽章", () => {
  it("[04-01-S44] 進度條等於完成率", () => {
    renderCard(taskData({ workStats: workStats({ completionRate: 40 }) }));

    const bar = screen.getByRole("progressbar", { name: "CANARY-任務甲 的完成率" });
    expect(bar).toHaveAttribute("aria-valuenow", "40");
    expect(screen.getByText("進行中")).toHaveAttribute("data-variant", "info");
  });

  it("[04-01-S45] 全數提交才寫 100.0%: the rate, the bar and the badge change together (1)", () => {
    renderCard(taskData({ workStats: workStats({ completionRate: 100, allSubmitted: true }) }));

    expect(screen.getByText(/完成率 100\.0%/)).toBeVisible();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getByText("已完成")).toHaveAttribute("data-variant", "success");
    expect(screen.queryByText("進行中")).toBeNull();
  });

  it("[04-01-S45] 2,999 of 3,000 is 99.9% and still in progress (2); the badge reads allSubmitted, not the rate", () => {
    renderCard(taskData({ workStats: workStats({ completionRate: 99.9, allSubmitted: false }) }));

    expect(screen.getByText(/完成率 99\.9%/)).toBeVisible();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "99.9");
    expect(screen.getByText("進行中")).toBeVisible();
  });

  it("[04-01-S55] 任務已完成的徽章", () => {
    renderCard(taskData({ workStats: workStats({ completionRate: 100, allSubmitted: true }) }));

    expect(screen.getByText("已完成")).toBeVisible();
  });
});

describe("快速繼續", () => {
  it("is a link to the workspace on the item to go on with, with the list's view carried", () => {
    renderCard(taskData({ resumeDatasetItemId: "item-9" }), "&status=pending&q=%E5%AE%A2%E6%9C%8D");

    const link = screen.getByRole("link", { name: "快速繼續" });
    const target = new URL(link.getAttribute("href") ?? "", "http://x");
    expect(target.pathname).toBe("/annotation/annotation-workspace");
    expect(target.searchParams.get("sample_id")).toBe("item-9");
    expect(target.searchParams.get("status")).toBe("pending");
    expect(target.searchParams.get("q")).toBe("客服");
  });

  it("全數送出時仍能按: it opens the last item", () => {
    renderCard(
      taskData({
        resumeDatasetItemId: "last",
        workStats: workStats({ completionRate: 100, allSubmitted: true }),
      }),
    );

    expect(screen.getByRole("link", { name: "快速繼續" })).toBeVisible();
  });

  it("without a target stays in place, disabled but focusable, and says why for screen readers", async () => {
    renderCard(taskData({ resumeDatasetItemId: null, itemCount: 0, workStats: null }));
    const user = userEvent.setup();

    const button = screen.getByRole("button", { name: "快速繼續" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    await user.tab();
    expect(document.activeElement).toBe(button);
    const reason = screen.getByText("目前尚無資料。");
    expect(reason).toHaveClass("sr-only");
    expect(button.getAttribute("aria-describedby")).toBe(reason.id);
    await user.click(button);
    expect(screen.getByTestId("where")).toHaveTextContent(/^POP /);
  });
});

describe("審核員的卡", () => {
  const reviewer = REVIEWER_TASK;

  it("後面接這次執行的樣本筆數: the summary's round and items, never the task read's, nor his own units", () => {
    renderCard(
      taskData({ ...reviewer, cycleNo: 7, roundNo: 9 }),
      "",
      reviewSummary({ agreement: agreementOf(0.81) }),
    );

    expect(
      screen.getByText(
        "任務覆蓋 3 / 4 個審核單位 · 待審 1 個 · 爭議中 1 個 · IAA 0.81 · 第 1 輪 · 試標回合 R2 · 本回合清單 100 筆",
      ),
    ).toBeVisible();
    expect(screen.queryByText(/完成率|第 7 輪/)).toBeNull();
  });

  it.each([
    ["zh-TW", 1248, "共 1,248 筆資料"],
    ["en", 1248, "1,248 items total"],
    ["en", 1, "1 item total"],
  ] as const)("in the official run (%s, %d) ends with the items", async (language, n, words) => {
    await changeInterfaceLanguage(language);
    renderCard(
      taskData({ ...reviewer, ...OFFICIAL, itemCount: null }),
      "",
      reviewSummary({ ...OFFICIAL, itemCount: n }),
    );

    expect(screen.getByTestId("list-review-summary")).toHaveTextContent(new RegExp(` · ${words}$`));
  });

  it("without a round says 0 of 0, and is in progress", () => {
    const none = { unitCount: 0, pendingCount: 0, disputedCount: 0, itemCount: 0, runId: null };
    renderCard(
      taskData({ ...reviewer }),
      "",
      reviewSummary({
        ...none,
        cycleNo: 2,
        roundNo: 1,
        coverageRate: 0,
        agreement: { kind: "unavailable", value: null, metCount: null, thresholdCount: null },
      }),
    );

    expect(
      screen.getByText(
        "任務覆蓋 0 / 0 個審核單位 · IAA 無法計算 · 第 2 輪 · 試標回合 R1 · 本回合清單 0 筆",
      ),
    ).toBeVisible();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
    expect(screen.getByText("進行中")).toBeVisible();
  });

  it("[04-01-S141] 覆蓋率與完成率不同: two in dispute, the bar full, still in progress", () => {
    renderCard(
      taskData({ ...reviewer }),
      "",
      reviewSummary({ pendingCount: 0, disputedCount: 2, coverageRate: 100 }),
    );

    expect(screen.getByText(/任務覆蓋 4 \/ 4 個審核單位 · 爭議中 2 個/)).toBeVisible();
    expect(screen.queryByText(/未定稿|待審/)).toBeNull();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getByText("進行中")).toHaveAttribute("data-variant", "info");
  });

  it.each([
    ["only 3 of 100 items sent", 3, false, "進行中", "In Progress"],
    ["everything sent and settled", 100, true, "已完成", "Completed"],
    ["no unit at all", 0, false, "進行中", "In Progress"],
  ])(
    "[04-01-S227] 沒有送齊就不算已完成: %s",
    async (_what, unitCount, isCompleted, chinese, english) => {
      const summary = reviewSummary({
        unitCount,
        pendingCount: 0,
        disputedCount: 0,
        coverageRate: unitCount === 0 ? 0 : 100,
        isCompleted,
      });
      const { unmount } = renderCard(taskData({ ...reviewer }), "", summary);
      expect(screen.getByTestId("list-task-status")).toHaveTextContent(chinese);
      unmount();

      await changeInterfaceLanguage("en");
      renderCard(taskData({ ...reviewer }), "", summary);
      expect(screen.getByTestId("list-task-status")).toHaveTextContent(english);
    },
  );

  it.each([
    ["zh-TW", "CANARY-任務甲 的審核覆蓋", "任務覆蓋 3 / 4 個審核單位"],
    ["en", "Review coverage of CANARY-任務甲", "Task coverage 3 / 4 review units"],
  ] as const)(
    "the bar is the coverage, read out with its denominator (%s)",
    async (language, name, text) => {
      await changeInterfaceLanguage(language);
      renderCard(taskData({ ...reviewer }));

      const bar = screen.getByRole("progressbar", { name });
      expect(bar).toHaveAttribute("aria-valuenow", "75");
      expect(bar).toHaveAttribute("aria-valuetext", text);
      expect(bar).not.toHaveAttribute("aria-hidden");
    },
  );

  it("按鈕文字跟著角色: 「快速審核」 is a button that can always be pressed", () => {
    renderCard(taskData({ ...reviewer }));

    const button = screen.getByRole("button", { name: "快速審核" });
    expect(button).not.toHaveAttribute("aria-disabled");
    expect(screen.queryByRole("link", { name: "快速審核" })).toBeNull();
  });

  it("pressing it adds the notice to the address by replacing, and focus stays on the button", async () => {
    renderCard(taskData({ ...reviewer }), "&page=1");
    const user = userEvent.setup();
    const button = screen.getByRole("button", { name: "快速審核" });

    await user.click(button);

    expect(screen.getByTestId("where")).toHaveTextContent(/^REPLACE .*notice=no_actionable_review/);
    expect(button).toHaveFocus();
  });

  it("names the card's region 任務資訊 and the task's name as its heading", () => {
    renderCard(taskData({ ...reviewer }));

    const region = screen.getByRole("region", { name: "任務資訊" });
    expect(within(region).getByRole("heading", { level: 2, name: "CANARY-任務甲" })).toBeVisible();
  });
});

describe("按鈕的最小寬度", () => {
  it("gives the quick entry the prototype's 138px at least, as a link, as a disabled button and as 「快速審核」", () => {
    const { unmount } = renderCard(taskData());
    expect(screen.getByRole("link", { name: "快速繼續" })).toHaveClass("min-w-34.5");
    unmount();
    const second = renderCard(taskData({ resumeDatasetItemId: null }));
    expect(screen.getByRole("button", { name: "快速繼續" })).toHaveClass("min-w-34.5");
    second.unmount();
    renderCard(
      taskData({
        actingRole: "reviewer",
        itemCount: null,
        workStats: null,
        resumeDatasetItemId: null,
      }),
    );
    expect(screen.getByRole("button", { name: "快速審核" })).toHaveClass("min-w-34.5");
  });
});
