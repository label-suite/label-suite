/**
 * The whole overview (spec task-overview 「概覽依序顯示六塊且不另設階段標示」,
 * 「概覽自己載入並在資料改變後更新」, 「概覽只呈現彙總資料」). MSW answers.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TaskOverviewData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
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
  draftOption,
  draftOverview,
  emptyOverview,
  nextRoundOption,
  officialOption,
  overviewError,
  overviewHandler,
  publicationData,
  publicationHandler,
  refusal,
  runningOverview,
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
  const view = drawOverview({ status: overview.status, roles });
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
    expect(card.getAllByRole("listitem")).toHaveLength(2);
    expect(card.queryByText(/（唯讀）|只有專案負責人能操作/)).toBeNull();
  });
});

describe("OverviewTab reading", () => {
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
      { kind: "dry_run", latestRoundNo: null, revisionNotes: null },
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

  it("被拒絕的原因有不認得的代碼: only the known one, or that the task changed", async () => {
    const short = waitingOverview({
      publications: [officialOption({ annotators: { met: false, actual: 2 } })],
    });
    await renderPublishing(
      [short],
      overviewError(400, "TASK_PUBLICATION_INVALID", [
        refusal("from_the_future"),
        refusal("annotators_short"),
      ]),
      overviewError(400, "TASK_PUBLICATION_INVALID", [refusal("from_the_future")]),
    );

    await press("開始正式標記");
    await waitFor(() => {
      expect(lastNotice()?.message).toBe("啟用中成員人數不足，無法發布：標記員還差 1 位");
    });
    await press("開始正式標記");
    await waitFor(() => {
      expect(lastNotice()?.message).toBe(CHANGED);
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
