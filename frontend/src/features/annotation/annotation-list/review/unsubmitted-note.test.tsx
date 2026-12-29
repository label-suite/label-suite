/**
 * The items nobody has submitted yet, on a reviewer's card (reviewer-list-summary
 * ui-design §尚未送出的說明列; spec 04-01 §沒有人提交的樣本). Which items they are is
 * the platform's; MSW only answers. Where the parts stand on a narrow and a wide
 * card is checked in a browser (e2e); here it is their order in the document.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { readTaskAddress } from "@/lib/annotation-address";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import {
  OTHER_TASK_ID,
  TASK_ID,
  denied,
  errorResponse,
  itemsPageHandler,
  taskBody,
  taskData,
  taskDataHandler,
  taskHandler,
} from "../annotation-fixtures.test-helper";
import {
  LIST_PATH,
  renderAnnotationList,
  type ShowToast,
} from "../render-annotation-list.test-helper";
import {
  OTHER_RUN_ID,
  REVIEWER_TASK,
  RUN_ID,
  itemId,
  reviewSummaryBody,
  reviewSummaryDataHandler,
  reviewSummaryHandler,
  unsubmittedBody,
  unsubmittedHandler,
  unsubmittedItem,
  unsubmittedPage,
  unitsBody,
  unitsHandler,
  unitsPageHandler,
} from "./review-fixtures.test-helper";
import { UnsubmittedNote } from "./unsubmitted-note";
import type { UnsubmittedItems } from "./use-unsubmitted-items";

const close = vi.fn();

const at = (task = TASK_ID) => `${LIST_PATH}?task_id=${task}&role=reviewer&run_type=dry_run`;
const URL_DRY = at();

const note = () => screen.findByTestId("list-not-submitted-note");
const entries = () => screen.queryAllByTestId("list-not-submitted-entry");
const more = () => screen.getByTestId("list-not-submitted-more");
const failure = () => errorResponse("INTERNAL_ERROR", 500);

/** Serves a reviewer's task with `total` items nobody has submitted yet. */
function serve(total: number, answer?: Parameters<typeof unsubmittedHandler>[0]) {
  const items = unsubmittedHandler(answer ?? ((request) => unsubmittedPage(request, total)));
  server.use(
    taskDataHandler(REVIEWER_TASK),
    unitsPageHandler({ items: [] }),
    reviewSummaryDataHandler({ unsubmittedItemCount: total }),
    items,
  );
  return items;
}

/** An answer the test lets go of when it wants to. */
function held(): { wait: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

afterEach(async () => {
  close.mockClear();
  await changeInterfaceLanguage("zh-TW");
});

describe("尚未送出的說明列", () => {
  it("[04-01-S134] 沒人提交的樣本有說明列", async () => {
    serve(1);
    renderAnnotationList({ url: URL_DRY });

    expect(await note()).toHaveTextContent("其中 1 筆尚未送出，不計入審核清單：");
    expect(await screen.findByRole("link", { name: "查看 S-1" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "顯示更多" })).toBeNull();
    expect(screen.getByTestId("list-task-info-card")).toContainElement(await note());
  });

  it("[04-01-S181] 入口文字帶出樣本 ID: an id of the data set, or the row's number", async () => {
    serve(2, () =>
      HttpResponse.json(
        unsubmittedBody({
          items: [
            { datasetItemId: itemId(1), sampleId: "ofs-05" },
            { datasetItemId: itemId(2), sampleId: "12" },
          ],
        }),
      ),
    );
    renderAnnotationList({ url: URL_DRY });

    await screen.findByRole("link", { name: "查看 ofs-05" });
    expect(entries().map((entry) => entry.textContent)).toEqual(["查看 ofs-05", "查看 12"]);
  });

  it("an entry is a link that names no annotator, though the address did", async () => {
    serve(1);
    renderAnnotationList({
      url: `${URL_DRY}&annotator_id=a-1&reviewer_id=r-1&status=pending&limit=50`,
    });

    const link = await screen.findByRole("link", { name: "查看 S-1" });
    const target = new URL(link.getAttribute("href") ?? "", "http://x");
    expect(target.pathname).toBe("/annotation/annotation-workspace");
    expect(Object.fromEntries(target.searchParams)).toEqual({
      task_id: TASK_ID,
      sample_id: itemId(1),
      role: "reviewer",
      run_type: "dry_run",
      reviewer_id: "r-1",
      status: "pending",
      limit: "50",
    });
  });

  it("[04-01-S136] 標記員視圖沒有那則說明列, and nothing is read for it", async () => {
    const items = serve(5);
    server.use(taskDataHandler(taskData()), itemsPageHandler({ items: [] }));
    renderAnnotationList({ url: URL_DRY.replace("=reviewer", "=annotator") });

    await screen.findByRole("link", { name: "快速繼續" });
    expect(screen.queryByTestId("list-not-submitted-note")).toBeNull();
    expect(items.count()).toBe(0);
  });

  it("沒有這種樣本時整列不存在, and nothing is read for it", async () => {
    const items = serve(0);
    renderAnnotationList({ url: URL_DRY });

    await screen.findByText(/任務覆蓋 3 \/ 4/);
    expect(screen.queryByTestId("list-not-submitted-note")).toBeNull();
    expect(items.count()).toBe(0);
  });

  it.each([
    ["zh-TW", "其中 45 筆尚未送出，不計入審核清單：", "顯示更多"],
    ["en", "45 sample(s) not yet submitted, excluded from this review list:", "Show more"],
  ] as const)("[04-01-S225] 尚未送出的入口一次列二十個 (%s)", async (language, words, showMore) => {
    await changeInterfaceLanguage(language);
    const items = serve(45);
    renderAnnotationList({ url: URL_DRY });
    const user = userEvent.setup();

    const button = await screen.findByRole("button", { name: showMore });
    expect(await note()).toHaveTextContent(words);
    expect(entries()).toHaveLength(20);

    await user.click(button);
    await waitFor(() => {
      expect(entries()).toHaveLength(40);
    });
    expect(entries()[20]).toHaveFocus();
    expect(entries()[39]).toHaveTextContent(/ S-40$/);

    await user.click(screen.getByRole("button", { name: showMore }));
    await waitFor(() => {
      expect(entries()).toHaveLength(45);
    });
    expect(entries()[40]).toHaveFocus();
    expect(screen.queryByRole("button", { name: showMore })).toBeNull();
    expect(
      items
        .urls()
        .map(({ searchParams }) => [searchParams.get("limit"), searchParams.get("offset")]),
    ).toEqual([
      ["20", "0"],
      ["20", "20"],
      ["20", "40"],
    ]);
  });

  it("puts a comma between thousands", async () => {
    serve(1248);
    renderAnnotationList({ url: URL_DRY });
    expect(await note()).toHaveTextContent("其中 1,248 筆尚未送出");
  });

  it.each([
    ["en", "…excluded from this review list: View S-1"],
    ["zh-TW", "…不計入審核清單：查看 S-1"],
  ] as const)("英文的冒號與第一個入口之間有空白 (%s)", async (language, words) => {
    await changeInterfaceLanguage(language);
    serve(1);
    renderAnnotationList({ url: URL_DRY });
    await waitFor(() => {
      expect(entries()).toHaveLength(1);
    });

    expect((await note()).textContent).toContain(words.slice(1));
  });

  it("窄的畫面上快速審核在說明列之前: in the document and for Tab, with the bar last", async () => {
    serve(45);
    renderAnnotationList({ url: URL_DRY });
    await waitFor(() => {
      expect(entries()).toHaveLength(20);
    });
    const user = userEvent.setup();
    const card = screen.getByTestId("list-task-info-card");
    const quick = within(card).getByRole("button", { name: "快速審核" });

    const order = [
      within(card).getByRole("heading", { level: 2 }),
      screen.getByTestId("list-review-summary"),
      screen.getByTestId("list-task-status"),
      quick,
      await note(),
      within(card).getByRole("progressbar"),
    ];
    for (const [index, part] of order.slice(1).entries()) {
      const before = order[index];
      if (before === undefined) throw new Error("no part before it");
      expect(before.compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }

    screen.getByRole("heading", { level: 2 }).focus();
    for (const stop of [quick, ...entries(), more()]) {
      await user.tab();
      expect(stop).toHaveFocus();
    }
  });
});

describe("入口還沒讀到或讀不到", () => {
  it("is only the sentence while the entries are on their way", async () => {
    serve(3, () => new Promise<Response>(() => undefined));
    renderAnnotationList({ url: URL_DRY });

    expect((await note()).textContent).toBe("其中 3 筆尚未送出，不計入審核清單：");
  });

  it("入口讀不到: the sentence and 「重試」, which leads on to the first entry", async () => {
    const answers = [failure, failure];
    const items = serve(3, (request) => answers.shift()?.() ?? unsubmittedPage(request, 3));
    renderAnnotationList({ url: URL_DRY });
    const user = userEvent.setup();

    const retry = await within(await note()).findByRole("button", { name: "重試" });
    expect(await note()).toHaveTextContent("其中 3 筆尚未送出");
    // The list and the numbers are not touched by it.
    expect(screen.getByText(/任務覆蓋 3 \/ 4/)).toBeVisible();
    expect(screen.queryByText("標記清單載入失敗")).toBeNull();

    await user.click(retry);
    await waitFor(() => {
      expect(items.count()).toBe(2);
    });
    const again = await within(await note()).findByRole("button", { name: "重試" });
    await waitFor(() => {
      expect(again).not.toHaveAttribute("aria-busy");
    });
    expect(again).toHaveFocus();

    await user.click(again);
    expect(await screen.findByRole("link", { name: "查看 S-1" })).toHaveFocus();
  });

  it("a refusal is the page's own screen", async () => {
    serve(3, denied);
    renderAnnotationList({ url: URL_DRY });
    expect(await screen.findByText("無法開啟標記清單")).toBeVisible();
  });
});

describe("顯示更多", () => {
  it.each([
    ["zh-TW", "沒有讀到更多樣本，請再試一次。"],
    ["en", "Couldn't load more samples. Please try again."],
  ] as const)("顯示更多讀取失敗 (%s)", async (language, message) => {
    await changeInterfaceLanguage(language);
    let fails = true;
    serve(45, (request, n) => (n > 1 && fails ? failure() : unsubmittedPage(request, 45)));
    const showToast = vi.fn<ShowToast>(() => close);
    renderAnnotationList({ url: URL_DRY, showToast });
    const user = userEvent.setup();
    await waitFor(() => {
      expect(entries()).toHaveLength(20);
    });

    await user.click(more());

    await waitFor(() => {
      expect(showToast).toHaveBeenCalledTimes(1);
    });
    expect(showToast.mock.calls[0]?.[0]).toMatchObject({
      variant: "error",
      message,
      placement: "top-center",
    });
    expect(entries()).toHaveLength(20);
    expect(more()).toHaveFocus();
    expect(more()).not.toHaveAttribute("aria-busy");

    await user.click(more());
    await waitFor(() => {
      expect(showToast).toHaveBeenCalledTimes(2);
    });

    expect(close).not.toHaveBeenCalled();
    fails = false;
    await user.click(more());
    await waitFor(() => {
      expect(entries()).toHaveLength(40);
    });
    // What failed has worked now, so its notice goes.
    expect(close).toHaveBeenCalledTimes(1);
    expect(entries()[20]).toHaveFocus();
  });

  it("two presses at once read one page", async () => {
    const items = serve(65);
    renderAnnotationList({ url: URL_DRY });
    await waitFor(() => {
      expect(entries()).toHaveLength(20);
    });
    const button = more();

    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });

    await waitFor(() => {
      expect(entries()).toHaveLength(40);
    });
    expect(items.count()).toBe(2);
  });

  it("leaves the focus where he took it while the page was on its way", async () => {
    const slow = held();
    serve(45, async (request, n) => {
      if (n > 1) await slow.wait;
      return unsubmittedPage(request, 45);
    });
    renderAnnotationList({ url: URL_DRY });
    const user = userEvent.setup();
    await waitFor(() => {
      expect(entries()).toHaveLength(20);
    });
    await user.click(more());
    const box = screen.getByRole("searchbox");
    box.focus();

    slow.release();
    await waitFor(() => {
      expect(entries()).toHaveLength(40);
    });
    expect(box).toHaveFocus();
  });

  it("a failure that comes after he went to another task says nothing there", async () => {
    const slow = held();
    server.use(
      taskHandler((_request, _n, { taskId = "" }) =>
        HttpResponse.json(taskBody({ ...REVIEWER_TASK, taskId, taskName: `CANARY-${taskId}` })),
      ),
      unitsPageHandler({ items: [] }),
      reviewSummaryDataHandler({ unsubmittedItemCount: 45 }),
      unsubmittedHandler(async (request, _n, { taskId }) => {
        const isMore = new URL(request.url).searchParams.get("offset") !== "0";
        if (taskId === TASK_ID && isMore) {
          await slow.wait;
          return failure();
        }
        return unsubmittedPage(request, 45);
      }),
    );
    const showToast = vi.fn<ShowToast>(() => close);
    const view = renderAnnotationList({ url: URL_DRY, showToast });
    await waitFor(() => {
      expect(entries()).toHaveLength(20);
    });
    fireEvent.click(more());

    act(() => {
      view.navigate(at(OTHER_TASK_ID));
    });
    await screen.findByText(`CANARY-${OTHER_TASK_ID}`);
    await waitFor(() => {
      expect(entries()).toHaveLength(20);
    });
    slow.release();
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));

    expect(showToast).not.toHaveBeenCalled();
    expect(more()).not.toHaveAttribute("aria-busy");
  });
});

describe("讀到的一頁沒有新的入口", () => {
  it("others have submitted meanwhile: the button is gone and the first entry takes the focus", async () => {
    serve(21, (request, n) => unsubmittedPage(request, n === 1 ? 21 : 20));
    renderAnnotationList({ url: URL_DRY });
    const user = userEvent.setup();
    await waitFor(() => {
      expect(entries()).toHaveLength(20);
    });

    await user.click(more());

    await waitFor(() => {
      expect(screen.queryByTestId("list-not-submitted-more")).toBeNull();
    });
    expect(entries()).toHaveLength(20);
    expect(entries()[0]).toHaveFocus();
  });
});

describe("入口是另一個回合的", () => {
  const summaryOf = (round: number) =>
    HttpResponse.json(
      reviewSummaryBody({
        roundNo: round,
        runId: round === 1 ? RUN_ID : OTHER_RUN_ID,
        unsubmittedItemCount: 45,
      }),
    );
  const listOf = (round: number) =>
    HttpResponse.json(unitsBody({ items: [], runId: round === 1 ? RUN_ID : OTHER_RUN_ID }));

  it("the entries of the other round are not drawn; everything is read once more", async () => {
    const items = unsubmittedHandler((request, n) =>
      n === 1 ? unsubmittedPage(request, 7) : unsubmittedPage(request, 45, OTHER_RUN_ID),
    );
    const summary = reviewSummaryHandler(() => summaryOf(2));
    server.use(
      taskDataHandler(REVIEWER_TASK),
      unitsHandler(() => listOf(2)),
      summary,
      items,
    );
    renderAnnotationList({ url: URL_DRY });

    await waitFor(() => {
      expect(entries()).toHaveLength(20);
    });
    expect(screen.getByTestId("list-review-summary")).toHaveTextContent("試標回合 R2");
    expect([summary.count(), items.count()]).toEqual([2, 2]);
  });

  it("still of the other round after that: a failure with 「重試」, and no more reading", async () => {
    const items = unsubmittedHandler((request) => unsubmittedPage(request, 45));
    server.use(
      taskDataHandler(REVIEWER_TASK),
      unitsHandler(() => listOf(2)),
      reviewSummaryHandler(() => summaryOf(2)),
      items,
    );
    renderAnnotationList({ url: URL_DRY });

    expect(await screen.findByText("標記清單載入失敗")).toBeVisible();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(items.count()).toBe(2);
    expect(entries()).toHaveLength(0);
  });

  it("「顯示更多」 that gives a page of another round lists the first 20 again, of that round", async () => {
    let round = 1;
    const items = unsubmittedHandler(async (request, n) => {
      // The entries come back last, so the button he pressed is gone by then.
      if (n === 3) await new Promise((resolve) => setTimeout(resolve, 30));
      return unsubmittedPage(request, 45, round === 1 ? RUN_ID : OTHER_RUN_ID);
    });
    server.use(
      taskDataHandler(REVIEWER_TASK),
      unitsHandler(() => listOf(round)),
      reviewSummaryHandler(() => summaryOf(round)),
      items,
    );
    renderAnnotationList({ url: URL_DRY });
    const user = userEvent.setup();
    await waitFor(() => {
      expect(entries()).toHaveLength(20);
    });

    round = 2;
    await user.click(more());

    await waitFor(() => {
      expect(screen.getByTestId("list-review-summary")).toHaveTextContent("試標回合 R2");
    });
    await waitFor(() => {
      expect(entries()).toHaveLength(20);
    });
    expect(items.urls().map(({ searchParams }) => searchParams.get("offset"))).toEqual([
      "0",
      "20",
      "0",
    ]);
    await waitFor(() => {
      expect(entries()[0]).toHaveFocus();
    });
  });
});

describe("回合換掉時的焦點", () => {
  /** Twenty entries; `resets` counts how often the list began anew. */
  function listed(resets: number, isReading: boolean): UnsubmittedItems {
    return {
      kind: "listed",
      items: Array.from({ length: 20 }, (_, index) => unsubmittedItem(index + 1)),
      hasMore: true,
      isReading,
      moreError: null,
      resets,
      more: () => undefined,
    };
  }
  const address = readTaskAddress(new URL(URL_DRY, "http://x").searchParams);
  if (address === null) throw new Error("the address names a task");
  const draw = (unsubmitted: UnsubmittedItems) => (
    <MemoryRouter>
      <UnsubmittedNote
        count={45}
        unsubmitted={unsubmitted}
        address={address}
        notify={() => () => undefined}
      />
    </MemoryRouter>
  );

  it("the same failure again is an answer too: 「重試」 can be pressed once more", async () => {
    const retry = vi.fn();
    const { rerender } = render(draw({ kind: "failed", retry }));
    await userEvent.click(screen.getByRole("button", { name: "重試" }));

    // The reading in between was never drawn.
    rerender(draw({ kind: "failed", retry }));
    await userEvent.click(screen.getByRole("button", { name: "重試" }));

    expect(retry).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: "重試" })).toHaveFocus();
  });

  it.each([
    ["the round changed", 1, () => entries()[0]],
    ["nothing new came", 0, more],
  ])("the button never went away and %s", async (_what, resets, target) => {
    const { rerender } = render(draw(listed(0, false)));
    const button = more();
    await userEvent.click(button);

    rerender(draw(listed(0, true)));
    expect(button).toHaveFocus();
    rerender(draw(listed(resets, false)));

    expect(more()).toBe(button);
    expect(target()).toHaveFocus();
  });
});

describe("再讀一次", () => {
  it("reads every page that was opened again, and keeps them on the card meanwhile", async () => {
    const items = serve(45);
    const view = renderAnnotationList({ url: URL_DRY });
    await waitFor(() => {
      expect(entries()).toHaveLength(20);
    });
    fireEvent.click(more());
    await waitFor(() => {
      expect(entries()).toHaveLength(40);
    });
    view.unmount();

    renderAnnotationList({ url: URL_DRY, client: view.client });
    expect(entries()).toHaveLength(40);
    await waitFor(() => {
      expect(items.count()).toBe(4);
    });
    expect(entries()).toHaveLength(40);
  });
});
