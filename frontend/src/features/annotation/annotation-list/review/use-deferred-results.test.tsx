/**
 * Answers that were too large for the page (reviewer-list-rows design D6;
 * ui-design §畫面狀態, §九欄): the list is there first, and what its rows leave
 * out is read afterwards, one item at a time.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ReviewListItemData, ReviewListUnitData } from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import {
  TASK_ID,
  errorBody,
  denied,
  errorResponse,
  notFound,
  taskDataHandler,
} from "../annotation-fixtures.test-helper";
import { renderAnnotationList } from "../render-annotation-list.test-helper";
import {
  REVIEWER_TASK,
  annotator,
  content,
  itemId,
  result,
  reviewItemBody,
  reviewItemHandler,
  statistics,
  unit,
  unitsBody,
  unitsHandler,
} from "./review-fixtures.test-helper";

const URL_DRY = `/annotation/annotation-list?task_id=${TASK_ID}&role=reviewer&run_type=dry_run`;

/** What a row holds whose answers were too large. */
const DEFERRED = content({ answersDeferred: true, results: null, statistics: null });

/** Two units of item `n`, whose answers were too large. */
function large(n: number): ReviewListUnitData[] {
  const item = { datasetItemId: itemId(n), sampleId: `large-${String(n)}`, review: DEFERRED };
  return [
    unit({ ...item, annotator: annotator("王小明") }),
    unit({ ...item, annotator: annotator("李雅婷") }),
  ];
}

/** An ordinary row of item `n`. */
function small(n: number): ReviewListUnitData {
  return unit({ datasetItemId: itemId(n), sampleId: `small-${String(n)}` });
}

/** What reading item `id` gives for the rows of `units`. */
function filled(units: ReviewListUnitData[], id: string): ReviewListItemData {
  return {
    datasetItemId: id,
    statistics: [statistics({ counts: [{ name: `統計${id.slice(-1)}`, count: 2 }] })],
    units: units
      .filter(({ datasetItemId }) => datasetItemId === id)
      .map(({ unitId, annotator: { name } }) => ({
        unitId,
        results: [result({ lines: [[`答案${id.slice(-1)}-${name ?? ""}`]] })],
      })),
  };
}

/** 409: he has to annotate the item first. */
const ownPending = () =>
  HttpResponse.json(
    { ...errorBody("NOT_FOUND"), code: "REVIEW_OWN_ITEM_PENDING" },
    { status: 409 },
  );

/** An answer the test lets go of when it wants to. */
function held(): { wait: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

const rowsOf = (sample: string) =>
  screen.getAllByTestId("ws-sample-item").filter((row) => within(row).queryByText(sample) !== null);
const bars = () => screen.queryAllByTestId("list-review-answer-skeleton").length;
/** The items that were asked for, in order. */
const asked = (items: ReturnType<typeof reviewItemHandler>) =>
  items.urls().map(({ pathname }) => pathname.split("/").at(-1));

afterEach(async () => {
  vi.restoreAllMocks();
  await changeInterfaceLanguage("zh-TW");
});

describe("useDeferredResults", () => {
  it("一般的任務只有一個請求: nothing more is read when every answer is there", async () => {
    const items = reviewItemHandler(notFound);
    const list = unitsHandler(() => HttpResponse.json(unitsBody({ items: [small(1), small(2)] })));
    server.use(taskDataHandler(REVIEWER_TASK), list, items);
    renderAnnotationList({ url: URL_DRY });

    await screen.findByText("small-2");
    await waitFor(() => {
      expect(screen.getByRole("table")).not.toHaveAttribute("aria-busy");
    });
    expect([list.count(), items.count()]).toEqual([1, 0]);
  });

  it("答案很大的那幾筆先顯示載入中: only those two cells, and never as an answer that is not there", async () => {
    const slow = held();
    const units = [...large(1), small(2)];
    server.use(
      taskDataHandler(REVIEWER_TASK),
      unitsHandler(() => HttpResponse.json(unitsBody({ items: units }))),
      reviewItemHandler(async (_request, _n, { datasetItemId = "" }) => {
        await slow.wait;
        return HttpResponse.json(reviewItemBody(filled(units, datasetItemId)));
      }),
    );
    renderAnnotationList({ url: URL_DRY });
    await screen.findByText("small-2");

    for (const row of rowsOf("large-1")) {
      const cells = within(row).getAllByRole("cell");
      expect(cells[5]).toHaveTextContent(/^載入中$/);
      expect(cells[6]).toHaveTextContent(/^載入中$/);
      expect(row).not.toHaveTextContent(/（無）|×|送出後顯示/);
      // One block and three lines, as tall as what will stand there.
      expect(cells[5]?.querySelector("[data-slot=skeleton]")).toHaveClass(
        "h-16",
        "w-full",
        "rounded-md",
      );
      expect(cells[6]?.querySelectorAll("[data-slot=skeleton]")).toHaveLength(3);
      // Everything else of the row is there and works.
      expect(cells[7]).toHaveTextContent("45 秒");
      expect(within(row).getByRole("link", { name: /^編輯 large-1/ })).toBeVisible();
    }
    expect(within(rowsOf("small-2")[0] ?? document.body).getByText("正面")).toBeVisible();
    slow.release();
    await waitFor(() => {
      expect(bars()).toBe(0);
    });
  });

  it("放不下的樣本隨後補上: one item at a time, in the order of the rows, each row its own answer", async () => {
    const gates = [held(), held()];
    const units = [...large(3), small(2), ...large(1)];
    let open = 0;
    let most = 0;
    const items = reviewItemHandler(async (_request, n, { datasetItemId = "" }) => {
      open += 1;
      most = Math.max(most, open);
      await gates[n - 1]?.wait;
      open -= 1;
      return HttpResponse.json(reviewItemBody(filled(units, datasetItemId)));
    });
    server.use(
      taskDataHandler(REVIEWER_TASK),
      unitsHandler(() => HttpResponse.json(unitsBody({ items: units }))),
      items,
    );
    renderAnnotationList({ url: URL_DRY });
    await screen.findByText("small-2");
    await waitFor(() => {
      expect(items.count()).toBe(1);
    });
    expect(bars()).toBe(4);

    gates[0]?.release();
    expect(await screen.findByText("答案3-李雅婷")).toBeVisible();
    expect(screen.getAllByTestId("list-review-stats").map((cell) => cell.textContent)).toEqual([
      "統計3×2",
      "統計3×2",
      "正面×2 · 負面×1",
    ]);
    expect(bars()).toBe(2);
    await waitFor(() => {
      expect(items.count()).toBe(2);
    });
    gates[1]?.release();

    expect(await screen.findByText("答案1-王小明")).toBeVisible();
    expect(bars()).toBe(0);
    expect(asked(items)).toEqual([itemId(3), itemId(1)]);
    expect(most).toBe(1);
    expect(items.urls().every((url) => url.searchParams.get("runType") === "dry_run")).toBe(true);
  });

  describe("a read that takes long", () => {
    /** Waits without moving the clock, which stands still here. */
    async function until(check: () => void): Promise<void> {
      for (let tries = 0; ; tries += 1) {
        try {
          check();
          return;
        } catch (error) {
          if (tries >= 200) throw error;
          await act(async () => {
            // The query library tells its hooks with a timer of no length.
            await vi.advanceTimersByTimeAsync(0);
            await new Promise<void>((resolve) => {
              setImmediate(resolve);
            });
          });
        }
      }
    }

    afterEach(() => {
      vi.useRealTimers();
    });

    /** Opens a page with one large item whose read is held. */
    async function reading() {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const slow = held();
      const units = large(1);
      const signals: AbortSignal[] = [];
      server.use(
        taskDataHandler(REVIEWER_TASK),
        unitsHandler((request) =>
          new URL(request.url).searchParams.get("offset") === "20"
            ? HttpResponse.json(unitsBody({ items: [small(9)], total: 21, offset: 20 }))
            : HttpResponse.json(unitsBody({ items: units, total: 21 })),
        ),
        reviewItemHandler(async (request, _n, { datasetItemId = "" }) => {
          signals.push(request.signal);
          await slow.wait;
          return HttpResponse.json(reviewItemBody(filled(units, datasetItemId)));
        }),
      );
      const view = renderAnnotationList({ url: URL_DRY });
      await until(() => {
        expect(signals).toHaveLength(1);
      });
      const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
      return { view, slow, pass, aborted: () => signals[0]?.aborted };
    }

    it("still arrives after the platform's 20 seconds, which other reads do not get", async () => {
      const { slow, pass, aborted } = await reading();

      await pass(24_000);
      expect(aborted()).toBe(false);
      expect(bars()).toBe(2);
      slow.release();

      await until(() => {
        expect(screen.getByText("答案1-王小明")).toBeVisible();
      });
    });

    it("is given up at once on a page change, however long it has been going on", async () => {
      const { view, pass, aborted } = await reading();
      await pass(18_000);

      act(() => {
        view.navigate(`${URL_DRY}&page=2`);
      });

      await until(() => {
        expect(aborted()).toBe(true);
        expect(screen.getByText("small-9")).toBeVisible();
      });
    });

    it("ends as a failure when nothing comes at all", async () => {
      const { pass } = await reading();
      await pass(31_000);
      await until(() => {
        expect(screen.getByText("標記清單載入失敗")).toBeVisible();
      });
    });
  });

  it("換頁時停掉: the request is given up, and the items of the old page are not asked for any more", async () => {
    const units = [...large(1), ...large(2)];
    const signals: AbortSignal[] = [];
    const items = reviewItemHandler((request) => {
      signals.push(request.signal);
      return new Promise<Response>(() => undefined);
    });
    server.use(
      taskDataHandler(REVIEWER_TASK),
      unitsHandler((request) =>
        new URL(request.url).searchParams.get("offset") === "20"
          ? HttpResponse.json(unitsBody({ items: [small(9)], total: 21, offset: 20 }))
          : HttpResponse.json(unitsBody({ items: units, total: 21 })),
      ),
      items,
    );
    const view = renderAnnotationList({ url: URL_DRY });
    await waitFor(() => {
      expect(items.count()).toBe(1);
    });

    act(() => {
      view.navigate(`${URL_DRY}&page=2`);
    });

    await waitFor(() => {
      expect(signals[0]?.aborted).toBe(true);
    });
    expect(await screen.findByText("small-9")).toBeVisible();
    expect(items.count()).toBe(1);
  });

  it.each([
    ["409", ownPending],
    ["404", notFound],
  ])("%s 重讀清單一次: somebody has just changed the item", async (_status, refuse) => {
    const units = large(1);
    const list = unitsHandler((_request, n) =>
      HttpResponse.json(
        unitsBody({ items: n === 1 ? units : units.map((each) => ({ ...each, review: null })) }),
      ),
    );
    const items = reviewItemHandler(refuse);
    server.use(taskDataHandler(REVIEWER_TASK), list, items);
    renderAnnotationList({ url: URL_DRY });

    expect(await screen.findAllByText("送出後顯示")).toHaveLength(4);
    expect([list.count(), items.count()]).toEqual([2, 1]);
    expect(screen.queryByText("標記清單載入失敗")).toBeNull();
    expect(screen.queryByText("找不到這個任務")).toBeNull();
  });

  it("reads the list again only once: an item that stays refused is a failure, not a loop", async () => {
    const user = userEvent.setup();
    const units = large(1);
    let refused = true;
    const list = unitsHandler(() => HttpResponse.json(unitsBody({ items: units })));
    const items = reviewItemHandler((_request, _n, { datasetItemId = "" }) =>
      refused ? notFound() : HttpResponse.json(reviewItemBody(filled(units, datasetItemId))),
    );
    server.use(taskDataHandler(REVIEWER_TASK), list, items);
    renderAnnotationList({ url: URL_DRY });

    expect(await screen.findByText("標記清單載入失敗")).toBeVisible();
    expect([list.count(), items.count()]).toEqual([2, 2]);

    refused = false;
    await user.click(screen.getByRole("button", { name: "重試" }));
    expect(await screen.findByText("答案1-王小明")).toBeVisible();
  });

  it("失敗時是既有的失敗畫面: 「重試」 reads the list and the item again", async () => {
    const user = userEvent.setup();
    const units = [...large(1), small(2)];
    const list = unitsHandler(() => HttpResponse.json(unitsBody({ items: units })));
    const items = reviewItemHandler((_request, n, { datasetItemId = "" }) =>
      n === 1
        ? errorResponse("INTERNAL_ERROR", 500)
        : HttpResponse.json(reviewItemBody(filled(units, datasetItemId))),
    );
    server.use(taskDataHandler(REVIEWER_TASK), list, items);
    renderAnnotationList({ url: URL_DRY });

    expect(await screen.findByText("標記清單載入失敗")).toBeVisible();
    expect(screen.getAllByRole("columnheader")).toHaveLength(9);
    expect(document.body.textContent).not.toMatch(/（無）|目前尚無資料/);
    await user.click(screen.getByRole("button", { name: "重試" }));

    expect(await screen.findByText("答案1-王小明")).toBeVisible();
    expect([list.count(), items.count()]).toEqual([2, 2]);
  });

  it("a closed cell is the denied screen, as for the list", async () => {
    server.use(
      taskDataHandler(REVIEWER_TASK),
      unitsHandler(() => HttpResponse.json(unitsBody({ items: large(1) }))),
      reviewItemHandler(denied),
    );
    renderAnnotationList({ url: URL_DRY });
    expect(await screen.findByText("無法開啟標記清單")).toBeVisible();
  });

  it("another language reads the items again, and the first answers are gone meanwhile", async () => {
    const units = large(1);
    const later = held();
    const items = reviewItemHandler(async (_request, n, { datasetItemId = "" }) => {
      if (n > 1) await later.wait;
      return HttpResponse.json(reviewItemBody(filled(units, datasetItemId)));
    });
    server.use(
      taskDataHandler(REVIEWER_TASK),
      unitsHandler(() => HttpResponse.json(unitsBody({ items: units }))),
      items,
    );
    renderAnnotationList({ url: URL_DRY });
    await screen.findByText("答案1-王小明");

    await act(() => changeInterfaceLanguage("en"));

    await waitFor(() => {
      expect(items.count()).toBe(2);
    });
    expect(screen.queryByText("答案1-王小明")).toBeNull();
    expect(bars()).toBe(2);
    later.release();
    expect(await screen.findByText("答案1-王小明")).toBeVisible();
  });

  it("一起重讀、一起丟掉: a new answer of the list reads the item again and keeps no older one", async () => {
    const units = large(1);
    const items = reviewItemHandler((_request, _n, { datasetItemId = "" }) =>
      HttpResponse.json(reviewItemBody(filled(units, datasetItemId))),
    );
    server.use(
      taskDataHandler(REVIEWER_TASK),
      unitsHandler(() => HttpResponse.json(unitsBody({ items: units }))),
      items,
    );
    const first = renderAnnotationList({ url: URL_DRY });
    await screen.findByText("答案1-王小明");
    first.unmount();

    renderAnnotationList({ url: URL_DRY, client: first.client });
    // The last answers are drawn at once, as the rows are.
    expect(screen.getByText("答案1-王小明")).toBeVisible();
    await waitFor(() => {
      expect(items.count()).toBe(2);
    });
    await waitFor(() => {
      expect(bars()).toBe(0);
    });
    const kept = first.client
      .getQueryCache()
      .findAll({ predicate: ({ queryKey: [path] }) => String(path).includes("/review-items/") });
    expect(kept).toHaveLength(1);
  });

  it("puts nothing of the answers into the console, the storage or the address", async () => {
    const said = (["log", "info", "warn", "error", "debug"] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    );
    const units = large(1);
    server.use(
      taskDataHandler(REVIEWER_TASK),
      unitsHandler(() => HttpResponse.json(unitsBody({ items: units }))),
      reviewItemHandler((_request, _n, { datasetItemId = "" }) =>
        HttpResponse.json(reviewItemBody(filled(units, datasetItemId))),
      ),
    );
    const view = renderAnnotationList({ url: URL_DRY });
    await screen.findByText("答案1-王小明");

    const stored = [window.localStorage, window.sessionStorage].map((area) =>
      JSON.stringify(Object.entries(area)),
    );
    const everywhere = JSON.stringify([
      said.map((spy) => spy.mock.calls),
      stored,
      decodeURIComponent(view.location()),
    ]);
    expect(everywhere).not.toMatch(/答案1|統計1|王小明/);
  });
});
