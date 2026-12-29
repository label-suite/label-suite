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
  REVIEWER_TASK,
  itemId,
  unit,
  unitsBody,
  unitsHandler,
  unitsPageHandler,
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
    ["dry_run", { cycleNo: 1, roundNo: 2 }, "第 1 輪 · 試標回合 R2"],
    ["official_run", { cycleNo: null, roundNo: null, runType: "official_run" }, null],
  ] as const)(
    "%s: the nine heads, his rows and the page bar, and no number on the card",
    async (runType, place, words) => {
      const items = itemsPageHandler({ items: [itemData()] });
      const units = unitsPageHandler({ items: [row("absa-001"), row("absa-001")] });
      server.use(taskDataHandler({ ...REVIEWER_TASK, ...place }), items, units);
      openAt(at(TASK_ID, runType));

      expect(await screen.findAllByText("absa-001")).toHaveLength(2);
      expect(within(await table()).getAllByRole("columnheader")).toHaveLength(9);
      expect(screen.getByText("共 2 筆 · 第 1 / 1 頁")).toBeVisible();
      const card = screen.getByTestId("list-task-info-card");
      expect(card).not.toHaveTextContent(/%|\d+ 筆/);
      if (words !== null) expect(card).toHaveTextContent(words);
      expect(Object.fromEntries(units.urls()[0]?.searchParams ?? [])).toEqual({
        runType,
        limit: "20",
        offset: "0",
      });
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
    "[04-01-S121] 審核狀態篩選的選項, [04-01-S147] 篩選選項不附註記 (%s)",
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
    expect(reviewReads(client)).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: /^關閉 .*標記清單/ }));

    await waitFor(() => {
      expect(reviewReads(client)).toEqual([]);
    });
  });
});
