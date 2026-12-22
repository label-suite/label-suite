/**
 * The whole overview (spec task-overview 「概覽依序顯示六塊且不另設階段標示」,
 * 「概覽自己載入並在資料改變後更新」, 「概覽只呈現彙總資料」). MSW answers.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import type { TaskOverviewData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";

import { TASK_ID, taskData, type TaskDataOptions } from "../task-detail-fixtures.test-helper";
import {
  draftOption,
  draftOverview,
  emptyOverview,
  nextRoundOption,
  officialOption,
  overviewError,
  overviewHandler,
  publicationHandler,
  refusal,
  waitingOverview,
} from "./overview-fixtures.test-helper";
import { OverviewTab } from "./overview-tab";

const onRetry = vi.fn();
const onAccessLoss = vi.fn();
const notify = vi.fn();

/** Draws the overview without waiting for its read. */
function drawOverview(task: TaskDataOptions = {}) {
  onRetry.mockClear();
  onAccessLoss.mockClear();
  notify.mockClear();
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <OverviewTab
        task={taskData(task)}
        onRetry={onRetry}
        onAccessLoss={onAccessLoss}
        notify={notify}
      />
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

describe("OverviewTab publishing without a dialog", () => {
  it("有仲裁者的第一回合直接送出: one request, then the success notice", async () => {
    const publication = publicationHandler();
    server.use(publication.handler);
    await renderOverview();

    await userEvent.setup().click(screen.getByRole("button", { name: "新增試標回合 R1" }));

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith({
        variant: "success",
        message: "已建立試標回合",
        placement: "bottom-end",
      });
    });
    expect(publication.sent().map((request) => request.body)).toEqual([
      { kind: "dry_run", latestRoundNo: null, revisionNotes: null },
    ]);
  });

  it("starts the official run with the round on screen", async () => {
    const publication = publicationHandler();
    server.use(publication.handler);
    await renderOverview(waitingOverview());

    await userEvent.setup().click(screen.getByRole("button", { name: "開始正式標記" }));

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ message: "已啟動正式標記" }));
    });
    expect(publication.sent()[0]?.body).toEqual({
      kind: "official_run",
      latestRoundNo: 1,
      revisionNotes: null,
    });
  });

  it("says why a publication was refused", async () => {
    const change = { annotators: { met: false, actual: 2 } };
    server.use(
      publicationHandler(
        overviewError(400, "TASK_PUBLICATION_INVALID", [refusal("annotators_short")]),
      ).handler,
    );
    await renderOverview(waitingOverview({ publications: [officialOption(change)] }));

    await userEvent.setup().click(screen.getByRole("button", { name: "開始正式標記" }));

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith({
        variant: "error",
        message: "啟用中成員人數不足，無法發布：標記員還差 1 位",
        placement: "bottom-end",
      });
    });
  });

  it.each([
    [
      "the missing arbiter's confirmation",
      draftOverview({ publications: [draftOption({}, { arbiterMissing: true })] }),
      "新增試標回合 R1",
    ],
    [
      "the revision notes",
      waitingOverview({ publications: [officialOption(), nextRoundOption()] }),
      "新增試標回合 R2",
    ],
  ])("never publishes past %s: disabled with a visible reason", async (_name, overview, name) => {
    const publication = publicationHandler();
    server.use(publication.handler);
    await renderOverview(overview);

    const button = screen.getByRole("button", { name });
    await userEvent.setup().click(button);

    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription("推進操作尚未開放");
    expect(publication.sent()).toEqual([]);
  });
});
