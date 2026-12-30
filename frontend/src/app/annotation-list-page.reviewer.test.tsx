/**
 * The reviewer's list on the real page (reviewer-list-rows specs/review-unit-list,
 * specs/annotation-list; ui-design §畫面狀態): what its read becomes on screen,
 * and that nothing of another list ever stays there. MSW drives the answers
 * only; which units a person may see is the backend's.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import type { ReviewListUnitData } from "@/api/generated/label-suite.schemas";
import {
  OTHER_TASK_ID,
  TASK_ID,
  denied,
  errorResponse,
  itemData,
  itemsPageHandler,
  taskBody,
  taskData,
  taskDataHandler,
  taskHandler,
} from "@/features/annotation/annotation-list/annotation-fixtures.test-helper";
import {
  OTHER_RUN_ID,
  REVIEWER_TASK,
  RUN_ID,
  itemId,
  nextUnitBody,
  nextUnitHandler,
  reviewSummaryBody,
  reviewSummaryDataHandler,
  reviewSummaryHandler,
  unit,
  unitsBody,
  unitsHandler,
  unitsPageHandler,
  unsubmittedHandler,
  unsubmittedPage,
} from "@/features/annotation/annotation-list/review/review-fixtures.test-helper";
import { deviceTimeZone } from "@/lib/date";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { endSession } from "@/lib/session-signal";
import { server } from "@/test/msw-server";

import {
  DASHBOARD_PATH,
  LIST_PATH,
  currentQuery,
  currentRouter,
  openAt,
} from "./annotation-list-page.test-helper";
import { createQueryClient } from "./query-client";

const at = (task: string, runType: string) =>
  `${LIST_PATH}?task_id=${task}&role=reviewer&run_type=${runType}`;
const URL_DRY = at(TASK_ID, "dry_run");
const URL_OFFICIAL = at(TASK_ID, "official_run");

/** A row whose item is called `sampleId`. */
function row(sampleId: string, overrides: Partial<ReviewListUnitData> = {}): ReviewListUnitData {
  return unit({ sampleId, ...overrides });
}

/** An answer that never comes. */
const never = () => new Promise<Response>(() => undefined);

function go(to: string): Promise<void> {
  return act(() => currentRouter().navigate(to));
}

/** The table's name in Chinese; the page has one. */
const table = () => screen.findByRole("table", { name: "標記清單" });

describe("審核員打開清單", () => {
  it.each([
    ["dry_run", "第 1 輪 · 試標回合 R2 · 本回合清單 100 筆"],
    ["official_run", "共 100 筆資料"],
  ] as const)(
    "%s: the task's coverage on the card, the nine heads, his rows and the page bar",
    async (runType, words) => {
      const items = itemsPageHandler({ items: [itemData()] });
      const units = unitsPageHandler({ items: [row("absa-001"), row("absa-001")] });
      const summary = reviewSummaryDataHandler();
      server.use(taskDataHandler({ ...REVIEWER_TASK, runType }), summary, items, units);
      openAt(at(TASK_ID, runType));

      expect(await screen.findAllByText("absa-001")).toHaveLength(2);
      expect(within(await table()).getAllByRole("columnheader")).toHaveLength(9);
      expect(screen.getByText("共 2 筆 · 第 1 / 1 頁")).toBeVisible();
      expect(screen.getByTestId("list-review-summary")).toHaveTextContent(
        `任務覆蓋 3 / 4 個審核單位 · 待審 1 個 · 爭議中 1 個 · ${words}`,
      );
      expect(Object.fromEntries(units.urls()[0]?.searchParams ?? [])).toEqual({
        runType,
        limit: "20",
        offset: "0",
      });
      expect(Object.fromEntries(summary.urls()[0]?.searchParams ?? [])).toEqual({ runType });
      // The annotator's list is not read any more for a reviewer.
      expect(items.count()).toBe(0);
    },
  );

  it("draws the nine heads with five rows of bars and one 「載入中」 until the answer is there", async () => {
    server.use(taskDataHandler(REVIEWER_TASK), unitsHandler(never));
    openAt(URL_DRY);

    expect(await screen.findByText("載入中")).toBeVisible();
    expect(within(await table()).getAllByRole("columnheader")).toHaveLength(9);
    expect(document.querySelectorAll("tbody tr[aria-hidden='true']")).toHaveLength(5);
    expect(screen.queryByText(/目前尚無資料|找不到符合/)).toBeNull();
  });

  it("審核員沒有任何單位: 「目前尚無資料。」, also with a condition in the address", async () => {
    server.use(taskDataHandler(REVIEWER_TASK), unitsPageHandler({ items: [], unitCount: 0 }));
    openAt(`${URL_DRY}&status=pending`);

    expect(await screen.findAllByText("目前尚無資料。")).not.toHaveLength(0);
    expect(screen.queryByText("找不到符合條件的資料。")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "分頁" })).toBeNull();
  });

  it("a filter that finds none of his units says so, and clears itself", async () => {
    const user = userEvent.setup();
    const units = unitsHandler((request) =>
      new URL(request.url).searchParams.has("state")
        ? HttpResponse.json(unitsBody({ items: [], unitCount: 6 }))
        : HttpResponse.json(unitsBody({ items: [row("absa-007")], unitCount: 6 })),
    );
    server.use(taskDataHandler(REVIEWER_TASK), units);
    openAt(`${URL_DRY}&status=finalized`);
    await screen.findAllByText("找不到符合條件的資料。");
    expect(screen.queryByText("目前尚無資料。")).toBeNull();

    await user.click(within(await cardOfTable()).getByRole("button", { name: "清除篩選" }));

    expect(await screen.findByText("absa-007")).toBeVisible();
    expect(currentQuery().has("status")).toBe(false);
  });

  it("a failure is written under the heads, and 「重試」 reads the list again", async () => {
    const user = userEvent.setup();
    const units = unitsHandler((_request, n) =>
      n === 1
        ? errorResponse("INTERNAL_ERROR", 500)
        : HttpResponse.json(unitsBody({ items: [row("absa-001")] })),
    );
    server.use(taskDataHandler(REVIEWER_TASK), units);
    openAt(URL_DRY);
    expect(await screen.findByText("標記清單載入失敗")).toBeVisible();
    expect(within(await table()).getAllByRole("columnheader")).toHaveLength(9);
    expect(screen.queryByText("目前尚無資料。")).toBeNull();

    await user.click(screen.getByRole("button", { name: "重試" }));

    expect(await screen.findByText("absa-001")).toBeVisible();
    expect(units.count()).toBe(2);
  });

  it("a closed cell is the denied screen", async () => {
    server.use(taskDataHandler(REVIEWER_TASK), unitsHandler(denied));
    openAt(URL_DRY);
    expect(await screen.findByText("無法開啟標記清單")).toBeVisible();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("審核員的任務摘要", () => {
  const card = () => screen.getByTestId("list-task-info-card");

  it("摘要讀不到: no number at all, and 「重試」 reads it again", async () => {
    const user = userEvent.setup();
    server.use(
      taskDataHandler(REVIEWER_TASK),
      unitsPageHandler({ items: [row("absa-001")] }),
      reviewSummaryHandler((_request, n) =>
        n === 1 ? errorResponse("INTERNAL_ERROR", 500) : HttpResponse.json(reviewSummaryBody()),
      ),
    );
    openAt(URL_DRY);

    expect(await screen.findByText("標記清單載入失敗")).toBeVisible();
    expect(screen.queryByText(/任務覆蓋|\d+ 筆|進行中|已完成/)).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();

    await user.click(screen.getByRole("button", { name: "重試" }));

    expect(await screen.findByText(/任務覆蓋 3 \/ 4 個審核單位/)).toBeVisible();
    expect(await screen.findByText("absa-001")).toBeVisible();
    expect(screen.getByRole("heading", { level: 2, name: "CANARY-任務甲" })).toHaveFocus();
  });

  it("waits with bars and no number while only the summary is on its way", async () => {
    server.use(
      taskDataHandler(REVIEWER_TASK),
      unitsPageHandler({ items: [row("absa-001")] }),
      reviewSummaryHandler(never),
    );
    openAt(URL_DRY);

    expect(await screen.findByText("載入中")).toBeVisible();
    expect(card()).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText("absa-001")).toBeNull();
    expect(screen.queryByText(/任務覆蓋|目前尚無資料/)).toBeNull();
  });

  it.each([
    ["denied", denied, "無法開啟標記清單"],
    ["gone", () => errorResponse("NOT_FOUND", 404), "找不到這個任務"],
  ])("a summary that is %s is the page's own screen", async (_what, answer, title) => {
    server.use(
      taskDataHandler(REVIEWER_TASK),
      unitsPageHandler({ items: [row("absa-001")] }),
      reviewSummaryHandler(answer),
    );
    openAt(URL_DRY);

    expect(await screen.findByText(title)).toBeVisible();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it.each([
    ["the task before, the summary after", 1, 2, OTHER_RUN_ID],
    ["the summary before, the task after", 2, 1, RUN_ID],
  ])(
    "兩次讀取之間發布了新的回合 (%s): name and numbers are of one round",
    async (_what, taskRound, summaryRound, runId) => {
      server.use(
        taskDataHandler({ ...REVIEWER_TASK, roundNo: taskRound }),
        reviewSummaryDataHandler({ roundNo: summaryRound, runId, itemCount: summaryRound * 10 }),
        unitsPageHandler({ items: [], runId }),
      );
      openAt(URL_DRY);

      expect(
        await screen.findByText(
          new RegExp(
            `第 1 輪 · 試標回合 R${String(summaryRound)} · 本回合清單 ${String(summaryRound)}0 筆$`,
          ),
        ),
      ).toBeVisible();
      expect(card()).not.toHaveTextContent(`R${String(taskRound)} `);
    },
  );

  it.each([
    ["the task before, the summary after", 1, "第 2 輪 · 試標回合 R1 · 本回合清單 0 筆"],
    ["the summary before, the task after", 2, "第 1 輪 · 試標回合 R2 · 本回合清單 100 筆"],
  ])("兩次讀取之間退回草稿 (%s)", async (_what, taskCycle, words) => {
    const isBack = taskCycle === 1;
    const zero = { unitCount: 0, pendingCount: 0, disputedCount: 0, itemCount: 0, coverageRate: 0 };
    const runId = isBack ? null : RUN_ID;
    server.use(
      taskDataHandler({ ...REVIEWER_TASK, cycleNo: taskCycle, roundNo: taskCycle === 1 ? 2 : 1 }),
      reviewSummaryDataHandler(isBack ? { ...zero, cycleNo: 2, roundNo: 1, runId } : {}),
      unitsPageHandler({ items: [], runId }),
    );
    openAt(URL_DRY);

    const summary = await screen.findByTestId("list-review-summary");
    expect(summary).toHaveTextContent(isBack ? "任務覆蓋 0 / 0 個審核單位" : "任務覆蓋 3 / 4 個");
    expect(summary).toHaveTextContent(words);
    expect(await screen.findAllByText("目前尚無資料。")).not.toHaveLength(0);
  });

  it("換任務與階段時不留舊的數字", async () => {
    server.use(
      taskHandler((request, _n, { taskId }) =>
        HttpResponse.json(
          taskBody({
            ...REVIEWER_TASK,
            taskId: taskId ?? "",
            runType:
              new URL(request.url).searchParams.get("runType") === "official_run"
                ? "official_run"
                : "dry_run",
          }),
        ),
      ),
      unitsPageHandler({ items: [] }),
      reviewSummaryHandler((request, _n, { taskId }) =>
        taskId === TASK_ID && new URL(request.url).searchParams.get("runType") === "dry_run"
          ? HttpResponse.json(reviewSummaryBody())
          : never(),
      ),
    );
    for (const next of [URL_OFFICIAL, at(OTHER_TASK_ID, "dry_run")]) {
      if (next === URL_OFFICIAL) openAt(URL_DRY);
      else await go(URL_DRY);
      await screen.findByText(/任務覆蓋 3 \/ 4/);

      await go(next);

      await waitFor(() => {
        expect(card()).toHaveAttribute("aria-busy", "true");
      });
      expect(screen.queryByText(/任務覆蓋/)).toBeNull();
    }
  });

  it("切回頁籤時重讀: the last numbers first, then the new ones", async () => {
    let release: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      taskDataHandler(REVIEWER_TASK),
      unitsPageHandler({ items: [row("absa-001")] }),
      reviewSummaryHandler(async (_request, n) => {
        if (n > 1) await waiting;
        return HttpResponse.json(reviewSummaryBody(n === 1 ? {} : { pendingCount: 0 }));
      }),
    );
    openAt(URL_DRY);
    await screen.findByText(/任務覆蓋 3 \/ 4/);
    await go(DASHBOARD_PATH);
    await go(URL_DRY);

    expect(await screen.findByText(/任務覆蓋 3 \/ 4/)).toBeVisible();
    release();
    expect(await screen.findByText(/任務覆蓋 4 \/ 4/)).toBeVisible();
  });
});

describe("讀取失敗的通知", () => {
  it("「顯示更多」 that failed is told at the top of the page, in the middle", async () => {
    const user = userEvent.setup();
    server.use(
      taskDataHandler(REVIEWER_TASK),
      unitsPageHandler({ items: [row("absa-001")] }),
      reviewSummaryDataHandler({ unsubmittedItemCount: 45 }),
      unsubmittedHandler((request, n) =>
        n === 1 ? unsubmittedPage(request, 45) : errorResponse("INTERNAL_ERROR", 500),
      ),
    );
    openAt(URL_DRY);

    await user.click(await screen.findByRole("button", { name: "顯示更多" }));

    const words = await screen.findByText("沒有讀到更多樣本，請再試一次。");
    expect(words.closest("[data-slot='toast-viewport']")).toHaveClass("bottom-auto", "left-1/2");
    expect(screen.getByRole("button", { name: "顯示更多" })).toHaveFocus();
    expect(screen.getByText("absa-001")).toBeVisible();
  });
});

describe("清單是另一個回合的", () => {
  /** The list first answers for R1, as often as `until` says, and then for R2; the summary is always R2's. */
  function publishedBetween(until: number) {
    const summary = reviewSummaryDataHandler({ roundNo: 2, runId: OTHER_RUN_ID });
    const units = unitsHandler((_request, n) =>
      HttpResponse.json(
        n <= until
          ? unitsBody({ items: [row("S-R1")], runId: RUN_ID })
          : unitsBody({ items: [row("S-R2")], runId: OTHER_RUN_ID }),
      ),
    );
    server.use(taskDataHandler(REVIEWER_TASK), summary, units);
    return { summary, units };
  }

  /** Every text the page ever showed, from now on. */
  function watchPage(): () => string {
    let seen = "";
    const observer = new MutationObserver(() => {
      seen += document.body.textContent;
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => seen;
  }

  it("the rows of the other round are never drawn; both are read once more", async () => {
    const { summary, units } = publishedBetween(1);
    const seen = watchPage();
    openAt(URL_DRY);

    expect(await screen.findByText("S-R2")).toBeVisible();
    expect(seen()).not.toContain("S-R1");
    expect(units.count()).toBe(2);
    expect(summary.count()).toBe(2);
  });

  it("still another round after that: it is a failure, not one more reading, until 「重試」", async () => {
    const user = userEvent.setup();
    const { summary, units } = publishedBetween(3);
    const seen = watchPage();
    openAt(URL_DRY);

    expect(await screen.findByText("標記清單載入失敗")).toBeVisible();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(units.count()).toBe(2);
    expect(summary.count()).toBe(2);

    await user.click(screen.getByRole("button", { name: "重試" }));
    await waitFor(() => {
      expect(units.count()).toBe(3);
    });
    expect(await screen.findByRole("button", { name: "重試" })).toBeVisible();
    expect(seen()).not.toContain("S-R1");

    await user.click(screen.getByRole("button", { name: "重試" }));
    expect(await screen.findByText("S-R2")).toBeVisible();
    expect(units.count()).toBe(4);
  });

  it("a page of another round: the card and the list come back as one", async () => {
    let round = 1;
    server.use(
      taskDataHandler(REVIEWER_TASK),
      reviewSummaryHandler(() =>
        HttpResponse.json(
          reviewSummaryBody({ roundNo: round, runId: round === 1 ? RUN_ID : OTHER_RUN_ID }),
        ),
      ),
      unitsHandler(() =>
        HttpResponse.json(
          unitsBody({
            items: [row(`S-R${String(round)}`)],
            total: 45,
            runId: round === 1 ? RUN_ID : OTHER_RUN_ID,
          }),
        ),
      ),
    );
    openAt(URL_DRY);
    await screen.findByText("S-R1");

    round = 2;
    await go(`${URL_DRY}&page=2`);

    expect(await screen.findByText("S-R2")).toBeVisible();
    expect(screen.getByTestId("list-review-summary")).toHaveTextContent("試標回合 R2");
  });
});

/** The card that holds the table. */
async function cardOfTable(): Promise<HTMLElement> {
  const card = (await table()).closest<HTMLElement>("[data-slot=card]");
  if (card === null) throw new Error("the table has no card");
  return card;
}

describe("審核員的篩選與搜尋", () => {
  const NAMES = {
    "zh-TW": ["依審核狀態篩選", "搜尋 ID、標記員、審核狀態、完成時間與資料內容"],
    en: [
      "Filter by review status",
      "Search by ID, annotator, review status, completion time or content",
    ],
  } as const;

  it.each([
    ["zh-TW", ["全部審核狀態", "待審", "爭議中", "已定稿"]],
    ["en", ["All review statuses", "Pending review", "Disputed", "Finalized"]],
  ] as const)(
    "[04-01-S121][04-01-S147] 審核狀態篩選的選項, 篩選選項不附註記 (%s)",
    async (language, words) => {
      await changeInterfaceLanguage(language);
      server.use(taskDataHandler(REVIEWER_TASK), unitsPageHandler({ items: [row("absa-001")] }));
      openAt(URL_DRY);
      await screen.findByText("absa-001");
      const select = screen.getByRole("combobox", { name: NAMES[language][0] });

      expect(
        within(select)
          .getAllByRole("option")
          .map((option) => option.textContent),
      ).toEqual(words);
      expect(select).not.toHaveTextContent(/未定稿|已鎖定|locked|not finalized/);
      expect(screen.getByRole("searchbox", { name: NAMES[language][1] })).toBeVisible();
    },
  );

  it("選一個狀態只剩那幾列: sends the state, and the search with the device's zone, from page one", async () => {
    const user = userEvent.setup();
    const units = unitsHandler(() =>
      HttpResponse.json(unitsBody({ items: [row("absa-001")], total: 60 })),
    );
    server.use(taskDataHandler(REVIEWER_TASK), units);
    openAt(`${URL_DRY}&q=${encodeURIComponent("王小明")}&page=2`);
    await screen.findByText("absa-001");

    await user.selectOptions(screen.getByRole("combobox", { name: NAMES["zh-TW"][0] }), "爭議中");

    await waitFor(() => {
      expect(Object.fromEntries(units.urls().at(-1)?.searchParams ?? [])).toEqual({
        runType: "dry_run",
        state: "disputed",
        search: "王小明",
        timeZone: deviceTimeZone(),
        limit: "20",
        offset: "0",
      });
    });
    expect(currentQuery().get("status")).toBe("disputed");
    expect(currentQuery().has("page")).toBe(false);
  });

  it("goes to the first page when the page is past the last one", async () => {
    const units = unitsHandler((request) =>
      new URL(request.url).searchParams.get("offset") === "0"
        ? HttpResponse.json(unitsBody({ items: [row("absa-001")], total: 21 }))
        : HttpResponse.json(unitsBody({ items: [], total: 21, offset: 80 })),
    );
    server.use(taskDataHandler(REVIEWER_TASK), units);
    openAt(`${URL_DRY}&page=5`);

    expect(await screen.findByText("absa-001")).toBeVisible();
    expect(currentQuery().has("page")).toBe(false);
  });
});

describe("有列時說明不換掉清單", () => {
  it.each([
    ["no_actionable_review", "list-no-actionable-notice"],
    ["own_annotation_first", "list-own-annotation-first"],
  ])("%s stands between the card and the filter row, and the rows stay", async (notice, id) => {
    server.use(taskDataHandler(REVIEWER_TASK), unitsPageHandler({ items: [row("absa-001")] }));
    openAt(`${URL_DRY}&notice=${notice}`);
    await screen.findByText("absa-001");

    const words = screen.getByTestId(id);
    const after = (a: Element, b: Element) =>
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(after(screen.getByTestId("list-task-info-card"), words)).toBe(true);
    expect(after(words, screen.getByRole("search"))).toBe(true);
    expect(screen.getByText("共 1 筆 · 第 1 / 1 頁")).toBeVisible();
  });
});

describe("別的清單的列不留在畫面上", () => {
  it("換頁時留著舊的列, marked as being read", async () => {
    server.use(
      taskDataHandler(REVIEWER_TASK),
      unitsHandler((request) =>
        new URL(request.url).searchParams.get("offset") === "20"
          ? never()
          : HttpResponse.json(unitsBody({ items: [row("S-P1")], total: 45 })),
      ),
    );
    openAt(URL_DRY);
    await screen.findByText("S-P1");

    await go(`${URL_DRY}&page=2`);

    expect(screen.getByText("S-P1")).toBeVisible();
    expect(await table()).toHaveAttribute("aria-busy", "true");
  });

  it.each([
    ["another stage", URL_OFFICIAL],
    ["another task", at(OTHER_TASK_ID, "dry_run")],
    ["another role", URL_DRY.replace("=reviewer", "=annotator")],
  ])("%s: the rows go at once", async (_what, url) => {
    server.use(
      taskHandler((request, _n, { taskId, actingRole }) => {
        const runType = new URL(request.url).searchParams.get("runType");
        const base = actingRole === "reviewer" ? REVIEWER_TASK : taskData();
        return HttpResponse.json(
          taskBody({
            ...base,
            taskId: taskId ?? "",
            runType: runType === "official_run" ? runType : "dry_run",
          }),
        );
      }),
      unitsHandler((request, _n, { taskId }) =>
        taskId === TASK_ID && new URL(request.url).searchParams.get("runType") === "dry_run"
          ? HttpResponse.json(unitsBody({ items: [row("S-FIRST")] }))
          : never(),
      ),
    );
    openAt(URL_DRY);
    await screen.findByText("S-FIRST");

    await go(url);

    expect(screen.queryByText("S-FIRST")).toBeNull();
    await waitFor(() => {
      expect(screen.getByText("載入中")).toBeVisible();
    });
    expect(screen.queryByText("S-FIRST")).toBeNull();
  });

  it("another language: the rows go until the answer in it is there", async () => {
    server.use(
      taskDataHandler(REVIEWER_TASK),
      unitsHandler((request) =>
        request.headers.get("Accept-Language") === "en"
          ? never()
          : HttpResponse.json(unitsBody({ items: [row("S-ZH")] })),
      ),
    );
    openAt(URL_DRY);
    await screen.findByText("S-ZH");

    await act(() => changeInterfaceLanguage("en"));

    await waitFor(() => {
      expect(screen.getByRole("table", { name: "Annotation list" })).toBeVisible();
    });
    expect(screen.queryByText("S-ZH")).toBeNull();
  });

  it("another account: an answer that comes after the sign-in ended is neither kept nor drawn", async () => {
    const client = createQueryClient();
    let release: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      taskDataHandler(REVIEWER_TASK),
      unitsHandler(async () => {
        await waiting;
        return HttpResponse.json(unitsBody({ items: [row("S-LATE")] }));
      }),
      reviewSummaryHandler(async () => {
        await waiting;
        return HttpResponse.json(reviewSummaryBody());
      }),
    );
    openAt(URL_DRY, client);
    await screen.findByText("載入中");

    endSession(client);
    release();
    await act(async () => {
      await waiting;
    });

    expect(screen.queryByText("S-LATE")).toBeNull();
    expect(reviewReads(client)).toEqual([]);
  });
});

/** The answers the cache holds of a reviewer's list. */
function reviewReads(client: ReturnType<typeof createQueryClient>): unknown[] {
  return client
    .getQueryCache()
    .findAll({ predicate: ({ queryKey: [path] }) => String(path).includes("/review-") })
    .filter(({ state }) => state.data !== undefined)
    .map(({ queryKey }) => queryKey[0]);
}

describe("離開頁籤時丟掉快取", () => {
  it("keeps the rows while the tab is open and forgets them when it is closed", async () => {
    const user = userEvent.setup();
    const client = createQueryClient();
    server.use(
      taskDataHandler(REVIEWER_TASK),
      unitsPageHandler({ items: [row("absa-001", { datasetItemId: itemId(3) })] }),
    );
    openAt(URL_DRY, client);
    await screen.findByText("absa-001");
    await go(DASHBOARD_PATH);
    // The rows and the summary.
    expect(reviewReads(client)).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: /^關閉 .*標記清單/ }));

    await waitFor(() => {
      expect(reviewReads(client)).toEqual([]);
    });
  });
});

describe("裁定過的單位", () => {
  it.each([
    ["zh-TW", "快速審核", "編輯", "爭議中 · 未定稿", "這個任務沒有待你處理的審核"],
    [
      "en",
      "Quick Review",
      "Edit",
      "Disputed · not finalized",
      "No reviews waiting for you in this task",
    ],
  ] as const)(
    "[04-01-S240] 快速審核不開裁定過的單位 (%s)",
    async (language, quick, edit, state, title) => {
      await changeInterfaceLanguage(language);
      server.use(
        taskDataHandler(REVIEWER_TASK),
        reviewSummaryDataHandler(),
        // He ruled on the second one, and an item of it is left to the project leader.
        unitsPageHandler({
          items: [row("absa-001", { state: "finalized" }), row("absa-002", { state: "disputed" })],
        }),
        nextUnitHandler(() => HttpResponse.json(nextUnitBody(null))),
      );
      openAt(URL_OFFICIAL);
      const ruled = (await screen.findByText("absa-002")).closest("tr") ?? document.body;
      expect(ruled).toHaveTextContent(state);
      expect(within(ruled).getByRole("link", { name: new RegExp(edit) })).toBeVisible();
      await userEvent.click(screen.getByRole("button", { name: quick }));

      expect(await screen.findByText(title)).toBeVisible();
      expect(currentRouter().state.location.pathname).toBe(LIST_PATH);
      await changeInterfaceLanguage("zh-TW");
    },
  );
});
