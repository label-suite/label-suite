/**
 * The whole overview (spec task-overview 「概覽依序顯示六塊且不另設階段標示」,
 * 「概覽自己載入並在資料改變後更新」, 「概覽只呈現彙總資料」). MSW answers.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TaskOverviewData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";

import { settingsEditKey } from "../settings/settings-edit-store";
import {
  TASK_ID,
  getTaskHandler,
  taskData,
  type TaskDataOptions,
} from "../task-detail-fixtures.test-helper";
import { TASK_DETAIL_PANEL_ID } from "../visible-tabs";
import {
  OUTPUTS,
  computedRound,
  closureData,
  closureHandler,
  cycleData,
  draftOption,
  draftOverview,
  emptyOverview,
  nextRoundOption,
  officialOption,
  officialOverview,
  officialProgress,
  outputData,
  overviewError,
  overviewHandler,
  publicationData,
  publicationHandler,
  refusal,
  retryData,
  retryHandler,
  roundData,
  runningOverview,
  sentBackCycle,
  waitingOverview,
} from "./overview-fixtures.test-helper";
import { isPublishUnfinished, prunePublishWork } from "./publish-store";
import { OverviewTab } from "./overview-tab";

const onRetry = vi.fn();
const onAccessLoss = vi.fn();
const notify = vi.fn();

afterEach(() => {
  prunePublishWork([]);
});

/** Draws the overview without waiting for its read. */
function drawOverview(task: TaskDataOptions = {}) {
  onRetry.mockClear();
  onAccessLoss.mockClear();
  notify.mockClear();
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <div id={TASK_DETAIL_PANEL_ID}>
        <OverviewTab
          task={taskData(task)}
          editKey={settingsEditKey("tab-1", TASK_ID)}
          onRetry={onRetry}
          onAccessLoss={onAccessLoss}
          notify={notify}
          travel={{ hrefFor: (to) => `/${to}`, onGo: vi.fn() }}
        />
      </div>
    </QueryClientProvider>,
  );
}

/** Draws the overview once it was read. */
async function renderOverview(
  overview: TaskOverviewData = draftOverview(),
  roles?: TaskDataOptions["roles"],
) {
  server.use(overviewHandler(overview).handler);
  const { status, currentRoundNo } = overview;
  const view = drawOverview({ status, currentRoundNo, roles });
  await screen.findByRole("region", { name: "任務狀態與執行控制" });
  return view;
}

/** The order the six blocks appear in, by a mark each block carries. */
function blockOrder(container: HTMLElement): string[] {
  const marks: [string, Element | null][] = [
    ["stepper", container.querySelector("[data-testid='overview-stage-stepper']")],
    ["decision", container.querySelector("[data-testid='overview-decision']")],
    ["metrics", container.querySelector("[data-testid='overview-metrics']")],
    ["pool", container.querySelector("[data-testid='overview-split-summary']")],
    ["nextStep", container.querySelector("[data-testid='next-step-card']")],
    ["rounds", screen.getByRole("heading", { level: 3, name: "試標回合歷程" })],
  ];
  return marks
    .filter((mark): mark is [string, Element] => mark[1] !== null)
    .sort(([, a], [, b]) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
    )
    .map(([name]) => name);
}

describe("OverviewTab", () => {
  it("概覽依序顯示六塊 under 任務狀態與執行控制", async () => {
    const { container } = await renderOverview();

    expect(screen.getByRole("region", { name: "任務狀態與執行控制" })).toBeInTheDocument();
    expect(blockOrder(container)).toEqual([
      "stepper",
      "decision",
      "metrics",
      "pool",
      "nextStep",
      "rounds",
    ]);
  });

  it("草稿任務的概覽: no round, 0 / 100, the whole pool, only the total and no round row", async () => {
    await renderOverview();

    const tiles = screen.getAllByTestId("overview-metric");
    expect(tiles.map((tile) => tile.textContent)).toEqual([
      "目前回合—",
      "最新 IAA—",
      "已用試標0 / 100",
      "正式標記池100",
    ]);
    expect(screen.getByTestId("overview-split-summary")).toHaveTextContent(/^總筆數 100 筆$/);
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("沒有資料集的草稿概覽: four dashes and an empty track", async () => {
    await renderOverview(emptyOverview("draft"));

    const tiles = screen.getAllByTestId("overview-metric");
    expect(tiles.map((tile) => tile.textContent.endsWith("—"))).toEqual([true, true, true, true]);
    expect(screen.getByTestId("overview-split-summary")).toHaveTextContent(/^總筆數 —$/);
    expect(screen.queryAllByTestId("sample-pool-segment")).toEqual([]);
  });

  it("概覽沒有已完成試標回合那張卡, 執行控制區沒有狀態徽章 and no notes", async () => {
    const { container } = await renderOverview();

    expect(screen.getAllByTestId("overview-metric")).toHaveLength(4);
    expect(screen.queryByText(/已完成試標回合/)).toBeNull();
    expect(container.querySelectorAll("[data-slot='badge']")).toHaveLength(0);
    expect(screen.queryByText(/已隔離|isolated|已用 \d+ 個回合|正式池 \d+ 筆/)).toBeNull();
  });

  it("概覽不含設定區塊, 概覽不顯示達標條件, 階段進度指示不是權威的標示", async () => {
    const { container } = await renderOverview(waitingOverview());

    for (const text of [
      /基本資料|標記設定|審核設定|抽樣設定|標記說明/,
      /一致性指標|目標門檻|標準差門檻|最少標記者/,
    ]) {
      expect(container.textContent).not.toMatch(text);
    }
    expect(screen.queryByText(/目前任務階段/)).toBeNull();
    expect(container.querySelector("[data-testid='overview-stage-stepper']")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
  });

  it("兼任標記員的審核員在概覽看不到答案: reads the overview only, and no canary is drawn", async () => {
    const canary = ["GOLD", "CANARY", "6610"].join("-");
    const requests: string[] = [];
    server.events.on("request:start", ({ request }) => {
      requests.push(new URL(request.url).pathname);
    });
    server.use(
      http.get(`${TEST_API_BASE_URL}/api/v1/*`, () =>
        HttpResponse.json({ data: { guideline: canary, labels: [canary], files: [canary] } }),
      ),
    );

    const { container } = await renderOverview(waitingOverview({ publications: null }), [
      "reviewer",
      "annotator",
    ]);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(container.textContent).not.toContain(canary);
    expect(requests).toEqual([`/api/v1/tasks/${TASK_ID}/task-overview`]);
    expect(within(container).getByText("只有專案負責人能操作")).toBeInTheDocument();
    server.events.removeAllListeners();
  });
});

describe("OverviewTab when the task read and the overview disagree", () => {
  it("is read-only for a leader in the task read whom the overview gives no publications", async () => {
    await renderOverview(waitingOverview({ publications: null }), ["project_leader"]);

    const card = within(screen.getByTestId("next-step-card"));
    expect(card.getAllByRole("button").map((each) => each.textContent)).toEqual([
      "開始正式標記（唯讀）",
      "新增試標回合 R2（唯讀）",
      "退回草稿（唯讀）",
    ]);
    expect(card.getByText("只有專案負責人能操作")).toBeInTheDocument();
    expect(card.queryByRole("list")).toBeNull();
  });

  it("publishes for a reviewer in the task read whom the overview gives publications", async () => {
    await renderOverview(waitingOverview(), ["reviewer"]);

    const card = within(screen.getByTestId("next-step-card"));
    expect(card.getByRole("button", { name: "開始正式標記" })).toBeEnabled();
    expect(card.getAllByRole("listitem")).toHaveLength(5);
    expect(card.queryByText(/（唯讀）|只有專案負責人能操作/)).toBeNull();
  });
});

describe("OverviewTab reading", () => {
  it("切換語言時輸出類型的名稱跟著換, with the same values and result", async () => {
    const round = (first: string, second: string) =>
      waitingOverview({
        rounds: [
          computedRound([
            outputData({ name: first }),
            outputData({ outputType: "sample_type_2", name: second, value: 0.86 }),
          ]),
        ],
      });
    await renderOverview(round("單一標籤", "實體辨識"));
    server.use(overviewHandler(round("Single label", "Entity recognition")).handler);

    await act(() => changeInterfaceLanguage("en"));

    expect(await screen.findByText("Single label 0.81")).toBeInTheDocument();
    expect(screen.getByText("Entity recognition 0.86")).toBeInTheDocument();
    expect(screen.getByTestId("trial-round-result")).toHaveTextContent("Passed");
    await act(() => changeInterfaceLanguage("zh-TW"));
  });

  it("第一次載入的骨架: skeletons and one 載入中 until the overview is read", async () => {
    server.use(overviewHandler(draftOverview()).handler);
    const { container } = drawOverview();

    expect(screen.getByRole("status")).toHaveTextContent("載入中");
    expect(container.querySelectorAll("[data-slot='skeleton']").length).toBeGreaterThan(2);
    expect(screen.queryByTestId("overview-metrics")).toBeNull();
    expect(await screen.findByTestId("overview-metrics")).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("概覽讀取失敗不影響其他分頁: this tab's error with the page's Retry", async () => {
    server.use(overviewHandler(overviewError(500, "INTERNAL_ERROR")).handler);
    drawOverview();

    expect(await screen.findByText("這個分頁載入失敗")).toBeInTheDocument();
    expect(screen.queryByText(/CANARY/)).toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: "重試" }));

    expect(onRetry).toHaveBeenCalledOnce();
    expect(onAccessLoss).not.toHaveBeenCalled();
  });

  it.each([
    [403, "PERMISSION_DENIED"],
    [404, "NOT_FOUND"],
  ])("hands %i %s to the page, with no error card and no Retry", async (status, code) => {
    server.use(overviewHandler(overviewError(status, code)).handler);
    drawOverview();

    await waitFor(() => {
      expect(onAccessLoss).toHaveBeenCalledOnce();
    });
    expect(screen.queryByText("這個分頁載入失敗")).toBeNull();
    expect(screen.queryByRole("button", { name: "重試" })).toBeNull();
  });
});

/** What the page says about the latest round's IAA, block by block. */
function shownIaa() {
  const cells = screen.getAllByTestId("trial-round-row").map((row) =>
    within(row)
      .getAllByRole("cell")
      .slice(3, 6)
      .map((cell) => {
        const lines = within(cell).queryAllByTestId("round-output-line");
        return lines.length === 0 ? cell.textContent : lines.map((line) => line.textContent);
      }),
  );
  const reminders = within(screen.getByTestId("next-step-card"))
    .queryAllByRole("listitem")
    .filter((row) => row.dataset.status === "reminder")
    .map((row) => row.textContent.trim());
  return {
    tile: screen.getAllByTestId("overview-metric")[1]?.textContent.replace("最新 IAA", ""),
    decision: screen.getByTestId("overview-decision").querySelector("strong")?.textContent,
    rounds: cells,
    reminders,
  };
}

/** Both publications are usable, whatever the IAA says. */
function expectBothUsable() {
  for (const name of ["開始正式標記", /^新增試標回合 R/]) {
    expect(screen.getByRole("button", { name })).toBeEnabled();
  }
}

const PASSED_TITLE = "R1 已達標，可啟動正式標記";
const UNDECIDED_TITLE = "R1 尚無法判定是否達標";
const UNDECIDED_REMINDER =
  "提醒 IAA 無法判定 R1 的 IAA 無法判定是否達標，可直接開始正式標記，或再試標一回合";

describe("OverviewTab with an IAA", () => {
  it("[03-03-S376] 只有一種輸出類型時的 IAA", async () => {
    const cases = [
      [outputData(), "0.81", ["0.81", "—", "已通過"], PASSED_TITLE, []],
      [
        outputData({ value: 0.62, met: false }),
        "0.62",
        ["0.62", "—", "未通過"],
        "R1 未達標，可開始正式標記或新增試標回合",
        ["提醒 IAA 未達目標 IAA 0.62，低於目標 0.80；只是提醒，不阻擋任何動作"],
      ],
      [
        OUTPUTS.uncomputable,
        "無法計算",
        ["無法計算", "無法計算", "無法判定"],
        UNDECIDED_TITLE,
        [UNDECIDED_REMINDER],
      ],
      [
        OUTPUTS.noTarget,
        "不適用",
        ["0.66", "—", "無法判定"],
        UNDECIDED_TITLE,
        [UNDECIDED_REMINDER],
      ],
    ] as const;
    for (const [output, tile, cells, decision, reminders] of cases) {
      await renderOverview(waitingOverview({ rounds: [computedRound([output])] }));

      expect(shownIaa()).toEqual({ tile, decision, rounds: [cells], reminders });
      expectBothUsable();
      cleanup();
    }
  });

  it("[03-03-S371] 沒有一種低於門檻時的結果", async () => {
    const cases = [
      [
        [
          OUTPUTS.passed,
          outputData({ outputType: "sample_type_2", name: "實體辨識", value: 0.86 }),
        ],
        "2/2 達標",
        [["單一標籤 0.84", "實體辨識 0.86"], ["—", "—"], "已通過"],
        PASSED_TITLE,
        [],
      ],
      [
        [OUTPUTS.passed, OUTPUTS.uncomputable],
        "1/2 達標",
        [["單一標籤 0.84", "關係識別 無法計算"], ["—", "無法計算"], "無法判定"],
        UNDECIDED_TITLE,
        [UNDECIDED_REMINDER],
      ],
      [
        [OUTPUTS.noTarget, OUTPUTS.notMeasured],
        "不適用",
        [["序列標註 0.66", "自由文字 不適用—由審核員評估"], ["—", "—"], "無法判定"],
        UNDECIDED_TITLE,
        [UNDECIDED_REMINDER],
      ],
    ] as const;
    for (const [outputs, tile, cells, decision, reminders] of cases) {
      await renderOverview(waitingOverview({ rounds: [computedRound([...outputs])] }));

      expect(shownIaa()).toEqual({ tile, decision, rounds: [cells], reminders });
      expect(document.body).not.toHaveTextContent(/未達標，|未達目標|未通過/);
      cleanup();
    }
  });

  it("[03-03-S372] 只有兩位標記員時沒有標準差", async () => {
    await renderOverview(
      waitingOverview({
        currentRoundNo: 3,
        nextRoundNo: 4,
        rounds: [
          computedRound([outputData()], { annotatorsPerItem: 2 }),
          computedRound([outputData({ std: 0.0432 })], { roundNo: 2 }),
          computedRound([OUTPUTS.uncomputable], { roundNo: 3 }),
        ],
      }),
    );

    expect(shownIaa().rounds.map(([, std]) => std)).toEqual(["—", "0.04", "無法計算"]);
    expect(screen.getByTestId("trial-round-table")).not.toHaveTextContent("0.00");
  });

  /** R1 passed; the latest R2 has `iaaStatus`, so neither publication is possible. */
  function unfinishedR2(iaaStatus: "pending" | "failed") {
    const change = { iaaComputed: { met: false } };
    return waitingOverview({
      currentRoundNo: 2,
      nextRoundNo: 3,
      rounds: [computedRound([OUTPUTS.passed]), roundData({ roundNo: 2, iaaStatus })],
      publications: [officialOption(change), nextRoundOption(change)],
    });
  }

  it("[03-03-S316] 計算中不顯示任何 IAA 數值", async () => {
    await renderOverview(unfinishedR2("pending"));

    expect(shownIaa()).toEqual({
      tile: "—",
      decision: "IAA 計算中",
      rounds: [
        ["0.84", "—", "已通過"],
        ["—", "—", "計算中"],
      ],
      reminders: [],
    });
    expect(screen.getByTestId("next-step-card").textContent).not.toMatch(/0\.\d|達標|未達目標/);
    expect(screen.getByTestId("overview-decision").textContent).not.toMatch(
      /0\.\d|已達標|未達標|單一標籤/,
    );
  });

  it("[03-03-S319] 算失敗不等於未達標", async () => {
    const { container } = await renderOverview(unfinishedR2("failed"));

    expect(shownIaa()).toMatchObject({
      tile: "—",
      decision: "IAA 計算失敗",
      rounds: [expect.anything(), ["—", "—", "計算失敗"]],
      reminders: [],
    });
    expect(container).not.toHaveTextContent(/未通過|未達目標|R2 未達標/);
    expect(container.querySelector("[class*='text-error']")).toBeNull();
    expect(screen.getByRole("button", { name: "重試計算" })).toBeEnabled();
  });
});

const R1_NAME = "新增試標回合 R1";
const R2_NAME = "新增試標回合 R2";
const CHANGED = "任務剛剛有變動，這次沒有發布。畫面已更新，請確認後再試一次。";
const NO_RESULT = "沒有收到發布的結果。請再按一次，不會重複發布。";
const FINDINGS = "測試用的前一輪發現";
const press = (name: string) => userEvent.setup().click(screen.getByRole("button", { name }));
const nextStepTitle = () =>
  within(screen.getByTestId("next-step-card")).getByRole("heading", { level: 3 });
const lastNotice = () => (notify.mock.lastCall as [{ message: string }] | undefined)?.[0];

/** Draws the overview, answering its reads and the publications in turn. */
async function renderPublishing(
  overviews: [TaskOverviewData, ...(TaskOverviewData | Response)[]],
  ...answers: Parameters<typeof publicationHandler>
) {
  const publication = publicationHandler(...answers);
  await renderOverview(overviews[0]);
  server.use(
    publication.handler,
    overviewHandler(...(overviews.length > 1 ? overviews.slice(1) : overviews)).handler,
    getTaskHandler(taskData()).handler,
  );
  return publication.sent;
}

/** Opens the revision notes of R2, fills them in and sends them. */
async function sendNotes() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: R2_NAME }));
  await user.type(screen.getByRole("textbox", { name: /前一輪發現摘要/ }), FINDINGS);
  await user.type(screen.getByRole("textbox", { name: /指引異動摘要/ }), "測試用的指引異動");
  await user.click(screen.getByRole("button", { name: "建立 R2" }));
}

const findings = () => screen.queryByRole("textbox", { name: /前一輪發現摘要/ });

describe("OverviewTab publishing", () => {
  it("有仲裁者的第一回合直接送出, and 發布成功後的畫面: the notice, R1 and focus on the title", async () => {
    const sent = await renderPublishing([draftOverview(), runningOverview()], publicationData());

    await press(R1_NAME);

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith({
        variant: "success",
        message: "已建立試標回合",
        placement: "bottom-end",
      });
    });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(sent().map((request) => request.body)).toEqual([
      { kind: "dry_run", cycleNo: null, latestRoundNo: null, revisionNotes: null },
    ]);
    expect(screen.getAllByTestId("overview-metric")[0]).toHaveTextContent("R1");
    expect(screen.getAllByTestId("trial-round-row")).toHaveLength(1);
    expect(nextStepTitle()).toHaveFocus();
  });

  it("連按兩次只送一次, busy meanwhile", async () => {
    const sent = await renderPublishing([draftOverview(), runningOverview()], publicationData());

    await userEvent.setup().dblClick(screen.getByRole("button", { name: R1_NAME }));

    await waitFor(() => {
      expect(notify).toHaveBeenCalledOnce();
    });
    expect(sent()).toHaveLength(1);
  });

  it("沒有仲裁者時先確認再發布: 取消 sends nothing and gives focus back, 發布 sends", async () => {
    const without = draftOverview({ publications: [draftOption({}, { arbiterMissing: true })] });
    const sent = await renderPublishing([without, runningOverview()], publicationData());

    await press(R1_NAME);
    await press("取消");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: R1_NAME })).toHaveFocus();
    });
    expect(sent()).toEqual([]);

    await press(R1_NAME);
    await press("發布");

    await waitFor(() => {
      expect(lastNotice()?.message).toBe("已建立試標回合");
    });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(sent()).toHaveLength(1);
    await waitFor(() => {
      expect(nextStepTitle()).toHaveFocus();
    });
  });

  it("asks for the confirmation first and the notes next, then sends both rounds of answers once", async () => {
    const without = waitingOverview({
      publications: [officialOption(), nextRoundOption({}, { arbiterMissing: true })],
    });
    const sent = await renderPublishing([without, runningOverview()], publicationData());

    await press(R2_NAME);
    expect(screen.getByRole("alertdialog", { name: "發布試標回合 R2？" })).toBeInTheDocument();
    await press("發布");
    await waitFor(() => {
      expect(findings()).toHaveFocus();
    });
    expect(sent()).toEqual([]);
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox", { name: /前一輪發現摘要/ }), FINDINGS);
    await user.type(screen.getByRole("textbox", { name: /指引異動摘要/ }), "測試用的指引異動");
    await press("建立 R2");

    await waitFor(() => {
      expect(findings()).toBeNull();
    });
    expect(sent().map((request) => request.body)).toEqual([
      {
        kind: "dry_run",
        cycleNo: 1,
        latestRoundNo: 1,
        revisionNotes: {
          priorRoundFindings: FINDINGS,
          guidelineChangeSummary: "測試用的指引異動",
          noChangeReason: null,
        },
      },
    ]);
  });
});

describe("OverviewTab revision notes", () => {
  it("關掉對話框就清空", async () => {
    await renderPublishing([waitingOverview()]);
    const user = userEvent.setup();
    await press(R2_NAME);
    await user.type(screen.getByRole("textbox", { name: /前一輪發現摘要/ }), FINDINGS);
    await press("取消");
    await waitFor(() => {
      expect(findings()).toBeNull();
    });

    await press(R2_NAME);

    expect(findings()).toHaveValue("");
  });

  it("closes them, and forgets them, once the overview offers this person no publication", async () => {
    await renderPublishing(
      [waitingOverview(), waitingOverview({ publications: null })],
      overviewError(409, "TASK_PUBLICATION_STATE_CHANGED"),
    );

    await sendNotes();

    await waitFor(() => {
      expect(findings()).toBeNull();
    });
    expect(isPublishUnfinished(settingsEditKey("tab-1", TASK_ID))).toBe(false);
  });
});

describe("OverviewTab refused publications", () => {
  it("資料池與人數都不足: the reasons as read again, and focus on the title once the button is off", async () => {
    const after = waitingOverview({
      publications: [
        officialOption({
          officialPool: { met: false, actual: 0 },
          annotators: { met: false, actual: 2 },
        }),
      ],
    });
    await renderPublishing(
      [waitingOverview(), after],
      overviewError(400, "TASK_PUBLICATION_INVALID", [
        refusal("annotators_short"),
        refusal("official_pool_short"),
      ]),
    );

    await press("開始正式標記");

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith({
        variant: "error",
        message:
          "正式標記池剩餘 0 筆，無法開始正式標記；啟用中成員人數不足，無法發布：標記員還差 1 位",
        placement: "bottom-end",
      });
    });
    expect(screen.getByRole("button", { name: "開始正式標記" })).toBeDisabled();
    expect(nextStepTitle()).toHaveFocus();
  });

  it("測試集缺答案: the card says which records, no notice, focus on the button; another press starts over", async () => {
    const missing = (total: number) =>
      overviewError(400, "TASK_PUBLICATION_INVALID", [
        refusal("dataset_not_ready"),
        refusal("missing_answer_total", `dataset.missingAnswerTotal.${String(total)}`),
        refusal("missing_answer", "dataset.files.1.records.7"),
      ]);
    await renderPublishing([draftOverview()], missing(3), missing(1));

    await press(R1_NAME);

    const alert = await screen.findByTestId("missing-answer-alert");
    expect(alert).toHaveTextContent("測試集有 3 筆沒有標準答案，不能發布試標。");
    expect(notify).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: R1_NAME })).toHaveFocus();
    expect(JSON.stringify(Object.entries(window.sessionStorage))).not.toContain("records");

    await press(R1_NAME);
    await waitFor(() => {
      expect(screen.getByTestId("missing-answer-alert")).toHaveTextContent("以下是這 1 筆。");
    });
  });

  it("closes the confirmation when a condition refused it", async () => {
    const option = draftOption({}, { arbiterMissing: true });
    const short = draftOption({ annotators: { met: false, actual: 2 } }, { arbiterMissing: true });
    await renderPublishing(
      [draftOverview({ publications: [option] }), draftOverview({ publications: [short] })],
      overviewError(400, "TASK_PUBLICATION_INVALID", [refusal("annotators_short")]),
    );

    await press(R1_NAME);
    await press("發布");

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(lastNotice()?.message).toMatch(/標記員還差 1 位$/);
  });

  it.each([
    ["the same round still waits", waitingOverview(), true],
    ["another round is running", runningOverview({ currentRoundNo: 2 }), false],
  ])("任務剛有變動: with %s the notes are kept: %s", async (_name, after, kept) => {
    await renderPublishing(
      [waitingOverview(), after],
      overviewError(409, "TASK_PUBLICATION_STATE_CHANGED"),
    );

    await sendNotes();

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith({
        variant: "warning",
        message: CHANGED,
        placement: "bottom-end",
      });
    });
    if (kept) expect(findings()).toHaveValue(FINDINGS);
    else expect(findings()).toBeNull();
  });

  it.each([
    [
      "only the known one",
      [refusal("from_the_future"), refusal("annotators_short")],
      "啟用中成員人數不足，無法發布：標記員還差 1 位",
    ],
    ["that the task changed", [refusal("from_the_future")], CHANGED],
  ])("被拒絕的原因有不認得的代碼: %s", async (_name, items, message) => {
    const short = waitingOverview({
      publications: [officialOption({ annotators: { met: false, actual: 2 } })],
    });
    await renderPublishing(
      [waitingOverview(), short],
      overviewError(400, "TASK_PUBLICATION_INVALID", items),
    );

    await press("開始正式標記");

    await waitFor(() => {
      expect(lastNotice()?.message).toBe(message);
    });
  });

  it("沒有收到發布的結果: the notes stay and pressing again sends the same request; a refusal ends the key", async () => {
    const sent = await renderPublishing(
      [waitingOverview()],
      HttpResponse.error(),
      overviewError(400, "TASK_PUBLICATION_INVALID", [
        refusal("invalid_characters", "revisionNotes.priorRoundFindings"),
      ]),
      publicationData({ roundNo: 2 }),
    );

    await sendNotes();
    await waitFor(() => {
      expect(lastNotice()?.message).toBe(NO_RESULT);
    });
    expect(findings()).toHaveValue(FINDINGS);
    await press("建立 R2");
    await waitFor(() => {
      expect(findings()).toHaveAccessibleDescription("內容有無法儲存的字元，請重新輸入這一欄。");
    });
    expect(findings()).toHaveFocus();
    await userEvent.setup().type(screen.getByRole("textbox", { name: /前一輪發現摘要/ }), "改");
    await press("建立 R2");
    await waitFor(() => {
      expect(findings()).toBeNull();
    });

    const [first, second, third] = sent();
    expect(second).toEqual(first);
    expect(third?.key).not.toBe(first?.key);
  });

  it.each([
    ["is over once the task waits in R1 of the next cycle", 2, false],
    ["is still unfinished while the same R1 waits", 1, true],
  ])("a publication without a result %s", async (_name, cycleNo, unfinished) => {
    await renderPublishing([waitingOverview()], HttpResponse.error());
    await press("開始正式標記");
    await waitFor(() => {
      expect(lastNotice()?.message).toBe(NO_RESULT);
    });
    const key = settingsEditKey("tab-1", TASK_ID);
    expect(isPublishUnfinished(key)).toBe(true);

    cleanup();
    await renderOverview(
      waitingOverview({ currentCycleNo: cycleNo, rounds: [roundData({ cycleNo })] }),
    );

    expect(isPublishUnfinished(key)).toBe(unfinished);
  });

  it("發布後讀不回來: the success, then the tab's own error with Retry in place of old figures", async () => {
    await renderPublishing(
      [draftOverview(), overviewError(500, "INTERNAL_ERROR")],
      publicationData(),
    );

    await press(R1_NAME);

    expect(await screen.findByText("這個分頁載入失敗")).toBeInTheDocument();
    expect(lastNotice()?.message).toBe("已建立試標回合");
    expect(screen.queryByTestId("overview-metrics")).toBeNull();
    const retry = screen.getByRole("button", { name: "重試" });
    await waitFor(() => {
      expect(retry).toHaveFocus();
    });
    await press("重試");
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("409 而且讀不回來: the notes stay over the error and nothing claims an update", async () => {
    await renderPublishing(
      [waitingOverview(), overviewError(500, "INTERNAL_ERROR")],
      overviewError(409, "TASK_PUBLICATION_STATE_CHANGED"),
    );

    await sendNotes();

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith({
        variant: "error",
        message: "任務剛剛有變動，這次沒有發布。",
        description: "這個分頁載入失敗",
        placement: "bottom-end",
      });
    });
    expect(findings()).toHaveValue(FINDINGS);
    expect(screen.getByText("這個分頁載入失敗")).toBeInTheDocument();
  });

  it("never shows the backend's message or the notes in a notice", async () => {
    await renderPublishing([waitingOverview()], overviewError(500, "INTERNAL_ERROR"));

    await sendNotes();
    await waitFor(() => {
      expect(notify).toHaveBeenCalled();
    });

    expect(JSON.stringify(notify.mock.calls)).not.toMatch(new RegExp(`CANARY|${FINDINGS}`));
    expect(document.body.textContent).not.toMatch(/CANARY/);
  });
});

const BACK = "退回草稿";
const COMPLETE = "標記完成";
const RETRY = "重試計算";
const REASON = "測試用的退回原因";
const IAA_OPEN = { iaaComputed: { met: false } };

/** A waiting task whose R1 has `iaaStatus` and so can neither start nor add a round. */
function unfinishedR1(iaaStatus: "pending" | "failed") {
  return waitingOverview({
    rounds: [roundData({ iaaStatus })],
    publications: [officialOption(IAA_OPEN), nextRoundOption(IAA_OPEN)],
  });
}

const sentBackFor = (reason: string) =>
  draftOverview({ cycles: [sentBackCycle(reason)], rounds: [roundData()] });
const COMPLETED = officialOverview({
  status: "completed",
  progress: null,
  cycles: [cycleData({ closeReason: "completed" })],
});

/** Draws the overview; the actions and the readings after them answer in turn. */
async function renderActing(
  [first, ...later]: [TaskOverviewData, ...(TaskOverviewData | Response)[]],
  ...answers: (Response | ReturnType<typeof closureData> | ReturnType<typeof retryData>)[]
) {
  await renderOverview(first);
  const closure = closureHandler(
    ...answers.filter((each) => each instanceof Response || "closedAt" in each),
  );
  const retry = retryHandler(
    ...answers.filter((each) => each instanceof Response || "queued" in each),
  );
  server.use(
    closure.handler,
    retry.handler,
    overviewHandler(...(later.length === 0 ? [first] : later)).handler,
    getTaskHandler(taskData()).handler,
  );
  return () => [...closure.sent(), ...retry.sent()];
}

const reasonField = () => screen.queryByRole("textbox", { name: "退回原因（選填）" });
const dialogButton = (name: string) =>
  within(screen.getByRole("dialog")).getByRole("button", { name });

/** Opens the dialog, types the reason and confirms. */
async function sendBack(reason = REASON) {
  const user = userEvent.setup();
  await press(BACK);
  if (reason !== "") await user.type(screen.getByRole("textbox"), reason);
  await user.click(dialogButton(BACK));
}

/** Each action on the overview it starts from, and how a person sends it. */
const ACTING = {
  returned_to_draft: { on: waitingOverview(), send: () => sendBack() },
  completed: { on: officialOverview(), send: () => press(COMPLETE) },
  iaa_retry: { on: unfinishedR1("failed"), send: () => press(RETRY) },
} as const;

describe("OverviewTab lifecycle actions", () => {
  it("退回成功後的畫面: the notice, the draft's card with R1 and focus on its title", async () => {
    await renderActing([waitingOverview(), sentBackFor(REASON)], closureData());

    await sendBack();

    await waitFor(() => {
      expect(reasonField()).toBeNull();
    });
    expect(notify).toHaveBeenCalledExactlyOnceWith({
      variant: "success",
      message: "任務已退回草稿",
      placement: "bottom-end",
    });
    expect(screen.getAllByTestId("overview-metric")[0]).toHaveTextContent("目前回合—");
    expect(screen.getByRole("button", { name: R1_NAME })).toBeEnabled();
    expect(screen.getAllByTestId("trial-round-row")).toHaveLength(1);
    expect(document.body).not.toHaveTextContent(REASON);
    await waitFor(() => {
      expect(nextStepTitle()).toHaveFocus();
    });
  });

  it("標記完成後的畫面: no question, the notice and the one sentence, with focus", async () => {
    await renderActing(
      [officialOverview(), COMPLETED],
      closureData({ kind: "completed", status: "completed" }),
    );

    await press(COMPLETE);

    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => {
      expect(lastNotice()?.message).toBe("任務已標記完成");
    });
    expect(screen.getByTestId("next-step-card")).toHaveTextContent(/^任務已完成，無待執行動作$/);
    expect(nextStepTitle()).toHaveFocus();
  });

  it("重試後畫面是計算中: no notice, no retry, and focus on the title", async () => {
    await renderActing([unfinishedR1("failed"), unfinishedR1("pending")], retryData());

    await press(RETRY);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: RETRY })).toBeNull();
    });
    expect(screen.getByTestId("overview-decision")).toHaveTextContent("IAA 計算中");
    expect(screen.getByTestId("trial-round-result")).toHaveTextContent("計算中");
    expect(notify).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(nextStepTitle()).toHaveFocus();
    });
  });

  it.each([
    ["標記完成", COMPLETE, officialOverview()],
    ["重試計算", RETRY, unfinishedR1("failed")],
  ])("連按兩次只送一次: %s is busy and the others are off", async (_name, name, on) => {
    const sent = await renderActing([on]);
    server.use(
      http.post(
        `${TEST_API_BASE_URL}/api/v1/tasks/:id/*`,
        () => new Promise<never>(() => undefined),
      ),
    );

    await userEvent.setup().dblClick(screen.getByRole("button", { name }));

    const card = within(screen.getByTestId("next-step-card"));
    expect(card.getByRole("button", { name })).toHaveAttribute("aria-busy", "true");
    for (const other of card.getAllByRole("button").filter((each) => each.textContent !== name)) {
      expect(other).toBeDisabled();
    }
    expect(sent()).toEqual([]);
  });

  it("取消退回 gives focus back to the button", async () => {
    const sent = await renderActing([waitingOverview()]);
    await press(BACK);
    expect(reasonField()).toHaveFocus();

    await userEvent.setup().click(dialogButton("取消"));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: BACK })).toHaveFocus();
    });
    expect(sent()).toEqual([]);
  });
});

describe("OverviewTab lifecycle actions without a success", () => {
  it("標記完成被擋下時列出全部原因: one lasting notice, the new list and the button off", async () => {
    const blocked = officialOverview({
      progress: officialProgress({ disputesResolved: 2, exceptionsResolved: 1 }),
    });
    await renderActing(
      [officialOverview(), blocked],
      overviewError(400, "TASK_CLOSURE_INVALID", [
        refusal("disputes_open"),
        refusal("exceptions_open"),
      ]),
    );

    await press(COMPLETE);

    await waitFor(() => {
      expect(notify).toHaveBeenCalledExactlyOnceWith({
        variant: "error",
        message:
          "結案前置條件尚未滿足，無法標記完成：尚有 2 個審核單位處於爭議中、最終例外池尚有 1 項待處置",
        placement: "bottom-end",
      });
    });
    expect(screen.getByRole("button", { name: COMPLETE })).toBeDisabled();
    expect(
      within(screen.getByTestId("next-step-card")).getByText("尚有 2 個審核單位處於爭議中"),
    ).toBeVisible();
    expect(nextStepTitle()).toHaveFocus();
  });

  it.each([
    ["returned_to_draft", "這次沒有退回草稿"],
    ["completed", "這次沒有標記完成"],
    ["iaa_retry", "這次沒有重試計算"],
  ] as const)("別人剛改過任務: %s", async (action, words) => {
    const { on, send } = ACTING[action];
    await renderActing([on], overviewError(409, "TASK_LIFECYCLE_STATE_CHANGED"));

    await send();

    await waitFor(() => {
      expect(notify).toHaveBeenCalledExactlyOnceWith({
        variant: "warning",
        message: `任務剛剛有變動，${words}。畫面已更新，請確認後再試一次。`,
        placement: "bottom-end",
      });
    });
  });

  it.each([
    ["returned_to_draft", "沒有收到退回草稿的結果。請再按一次，不會重複退回。"],
    ["completed", "沒有收到標記完成的結果。請再按一次，不會重複處理。"],
    ["iaa_retry", "沒有收到重試計算的結果。請再按一次，不會同時算兩次。"],
  ] as const)("沒有收到結果: %s, with the page as it was", async (action, message) => {
    const { on, send } = ACTING[action];
    await renderActing([on, overviewError(500, "INTERNAL_ERROR")], HttpResponse.error());

    await send();

    await waitFor(() => {
      expect(lastNotice()?.message).toBe(message);
    });
    expect(screen.getByTestId("overview-metrics")).toBeInTheDocument();
    if (action === "returned_to_draft") expect(reasonField()).toHaveValue(REASON);
  });

  it("計算服務無法使用: the retry stays, with focus on it", async () => {
    await renderActing([unfinishedR1("failed")], retryData({ queued: false }));

    await press(RETRY);

    await waitFor(() => {
      expect(lastNotice()?.message).toBe("計算服務目前無法使用，這次沒有開始計算。請稍後再重試。");
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: RETRY })).toHaveFocus();
    });
  });

  it.each(
    (["returned_to_draft", "completed", "iaa_retry"] as const).flatMap((action) => [
      [action, 403, "PERMISSION_DENIED"] as const,
      [action, 404, "NOT_FOUND"] as const,
    ]),
  )("動作途中失去權限: %s with %i %s goes to the page", async (action, status, code) => {
    const { on, send } = ACTING[action];
    await renderActing([on], overviewError(status, code));
    server.use(
      overviewHandler(overviewError(status, code)).handler,
      http.get(`${TEST_API_BASE_URL}/api/v1/tasks/${TASK_ID}`, () => overviewError(status, code)),
    );

    await send();

    await waitFor(() => {
      expect(onAccessLoss).toHaveBeenCalled();
    });
    expect(reasonField()).toBeNull();
    expect(notify).not.toHaveBeenCalled();
  });

  it("puts neither the backend's message nor the reason in a notice", async () => {
    await renderActing([waitingOverview()], overviewError(500, "INTERNAL_ERROR"));

    await sendBack();
    await waitFor(() => {
      expect(notify).toHaveBeenCalled();
    });

    expect(JSON.stringify(notify.mock.calls)).not.toMatch(new RegExp(`CANARY|${REASON}`));
    expect(document.body.textContent).not.toMatch(/CANARY/);
  });
});
