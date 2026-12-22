/**
 * The task list's layout and controls at 1470 and 390 pixels (task-list
 * ui-design §版面與控制項對照; tasks 8.2), against the real backend and Vite
 * dev server. jsdom has no layout, so these checks live here. Titles carry no
 * Scenario tag: each is one expectation row of the ui-design table. page.route
 * only drives a screen state (no New Task, an empty list, a failed read); the
 * blocked screen's rows close a real cell and live in task-list-matrix.spec.ts.
 */
import type { Page, Route } from "@playwright/test";

import { fulfillError } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { signInDrawnClickable } from "../shared/sidebar-roles.ts";
import {
  DATASET_NOTICE,
  DESKTOP,
  PHONE,
  boxOf,
  expectAboveBottomNav,
  expectNoOverlap,
  expectNoSideScroll,
  listHeading,
  listUrl,
  member,
  openList,
  rowOf,
  table,
  toast,
} from "../shared/task-list-page.ts";
import { createTask, createTasks, journeyTag } from "../shared/tasks.ts";

// route.fetch interceptors must finish before the page closes.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

const SEARCH = "搜尋任務名稱、輸出類型、標記階段與狀態";
const FILTERS = ["依輸出類型篩選", "依標記階段篩選", "依狀態篩選"] as const;

/** A member leading one draft (Delete shown) and annotating one dry run (Edit only). */
async function withRows(page: Page, viewport: { width: number; height: number }) {
  const account = member();
  const tag = journeyTag();
  const draft = createTask({
    creator: account,
    name: `草稿列 ${tag}`,
    outputs: ["relation_identification", "entity_recognition", "sequence_tagging"],
    updatedAt: "2026-12-08T09:00:00+00:00",
    members: [{ account, role: "project_leader" }],
  });
  const running = createTask({
    creator: account,
    name: `試標列 ${tag}`,
    status: "dry_run_in_progress",
    updatedAt: "2026-12-07T09:00:00+00:00",
    members: [{ account, role: "annotator" }],
  });
  await page.setViewportSize(viewport);
  await signIn(page, account);
  await openList(page);
  return { account, draft, running, tag };
}

/** Answers New Task's permission read with `canCreateTask: false` (a closed create cell). */
async function noCreate(page: Page): Promise<void> {
  await page.route("**/api/v1/task-list-access", async (route) => {
    const response = await route.fetch();
    const body: unknown = await response.json();
    const data = typeof body === "object" && body !== null ? body : {};
    await route.fulfill({ response, json: { ...data, data: { canCreateTask: false } } });
  });
}

/** Answers the list read with an empty page. */
async function emptyList(route: Route): Promise<void> {
  const response = await route.fetch();
  const body: unknown = await response.json();
  const data = typeof body === "object" && body !== null ? body : {};
  await route.fulfill({
    response,
    json: {
      ...data,
      data: {
        items: [],
        total: 0,
        limit: 20,
        offset: 0,
        hasMore: false,
        nextOffset: null,
        totalPages: 0,
      },
    },
  });
}

/** The toolbar's controls, in the order the page draws them. */
function toolbar(page: Page) {
  const bar = page.getByRole("search", { name: "任務搜尋與篩選" });
  return {
    bar,
    selects: FILTERS.map((name) => bar.getByRole("combobox", { name })),
    clear: bar.getByRole("button", { name: "清除篩選", includeHidden: true }),
    search: bar.getByRole("searchbox", { name: SEARCH }),
    create: bar.getByRole("link", { name: "新增任務" }),
  };
}

test.describe("頁首", () => {
  test("頁首（1470）：主標題在上、副標題在下，靠內容區左上，頁首沒有按鈕", async ({ page }) => {
    await withRows(page, DESKTOP);
    const title = await boxOf(listHeading(page));
    const subtitle = await boxOf(page.getByText("查看與管理所有標記任務"));
    const panel = await boxOf(page.getByRole("tabpanel"));

    expect(subtitle.y).toBeGreaterThanOrEqual(title.y + title.height - 1);
    expect(Math.abs(subtitle.x - title.x)).toBeLessThanOrEqual(1);
    expect(title.x - panel.x).toBeLessThanOrEqual(48);
    const header = page.getByRole("tabpanel").locator("header");
    await expect(header.getByRole("button")).toHaveCount(0);
    await expect(header.getByRole("link")).toHaveCount(0);
  });

  test("頁首（390）：上下堆疊靠左、內距比桌面窄，完整顯示不截斷", async ({ page }) => {
    await withRows(page, PHONE);
    const title = listHeading(page);
    const subtitle = page.getByText("查看與管理所有標記任務");

    const titleBox = await boxOf(title);
    const subtitleBox = await boxOf(subtitle);
    expect(subtitleBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height - 1);
    expect(titleBox.x).toBeLessThan(24);
    for (const text of [title, subtitle]) {
      expect(await text.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    }
    await expectNoSideScroll(page);
  });
});

test.describe("工具列", () => {
  test("工具列（1470）：三個下拉、清除篩選、搜尋框同一列，新增任務在最右端，搜尋框不超過 280px", async ({
    page,
  }) => {
    await withRows(page, DESKTOP);
    const { bar, selects, clear, search, create } = toolbar(page);
    const boxes = await Promise.all([...selects, clear, search].map(boxOf));
    const createBox = await boxOf(create);
    const barBox = await boxOf(bar);

    for (const [i, box] of boxes.entries()) {
      expect(
        Math.abs(box.y + box.height / 2 - (boxes[0]?.y ?? 0) - (boxes[0]?.height ?? 0) / 2),
      ).toBeLessThan(4);
      if (i > 0) expect(box.x).toBeGreaterThan(boxes[i - 1]?.x ?? 0);
    }
    expect((await boxOf(search)).width).toBeLessThanOrEqual(280);
    expect(Math.abs(createBox.x + createBox.width - (barBox.x + barBox.width))).toBeLessThanOrEqual(
      1,
    );
  });

  test("工具列（1470）：沒有條件時清除篩選不可見也不可聚焦，位置保留，搜尋框不移動", async ({
    page,
  }) => {
    await withRows(page, DESKTOP);
    const { clear, search } = toolbar(page);
    await expect(clear).toBeHidden();
    expect(await clear.evaluate((node) => getComputedStyle(node).visibility)).toBe("hidden");
    expect(await clear.getAttribute("tabindex")).toBe("-1");
    const before = await boxOf(search);

    await page.getByRole("combobox", { name: "依狀態篩選" }).selectOption("draft");

    await expect(page.getByRole("button", { name: "清除篩選" })).toBeVisible();
    expect((await boxOf(search)).x).toBe(before.x);
  });

  test("工具列（1470）：建立新任務那一格關掉時最右端沒有按鈕，其餘控制項位置不變", async ({
    page,
  }) => {
    const { search } = toolbar(page);
    const account = await withRows(page, DESKTOP);
    const before = await boxOf(search);
    await noCreate(page);

    await page.reload();
    await expect(table(page).getByRole("link", { name: `草稿列 ${account.tag}` })).toBeVisible();

    await expect(toolbar(page).create).toHaveCount(0);
    await expect(page.getByRole("tabpanel").getByRole("link", { name: "新增任務" })).toHaveCount(0);
    expect(await boxOf(search)).toEqual(before);
  });

  test("工具列（390）：垂直堆疊全寬，沒有條件時清除篩選不佔高度，新增任務撐滿寬度", async ({
    page,
  }) => {
    await withRows(page, PHONE);
    const { bar, selects, clear, search, create } = toolbar(page);
    const barBox = await boxOf(bar);
    await expect(clear).toBeHidden();
    expect(await clear.evaluate((node) => getComputedStyle(node).display)).toBe("none");

    const order = [...selects, search, create];
    const boxes = await Promise.all(order.map(boxOf));
    for (const [i, box] of boxes.entries()) {
      expect(Math.abs(box.width - barBox.width)).toBeLessThanOrEqual(1);
      if (i > 0) expect(box.y).toBeGreaterThan(boxes[i - 1]?.y ?? 0);
    }
    await expectNoOverlap(order);

    await page.getByRole("combobox", { name: "依狀態篩選" }).selectOption("draft");

    const shown = page.getByRole("button", { name: "清除篩選" });
    await expect(shown).toBeVisible();
    const clearBox = await boxOf(shown);
    expect(Math.abs(clearBox.x - barBox.x)).toBeLessThanOrEqual(1);
    expect(clearBox.width).toBeLessThan(barBox.width / 2);
    await expectNoSideScroll(page);
  });

  test("工具列（390）：資料集分析被擋下的說明在頁首與工具列之間、與內容區同寬", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    // 資料集分析 is drawn clickable for a project lead, who is no longer one by the click.
    await signInDrawnClickable(page, "project_leader");

    await page
      .getByRole("navigation", { name: "主導覽" })
      .getByRole("link", { name: "資料集分析" })
      .click();

    const notice = page.getByRole("alert").filter({ hasText: DATASET_NOTICE });
    await expect(notice).toBeVisible();
    const noticeBox = await boxOf(notice);
    const heading = await boxOf(listHeading(page));
    const barBox = await boxOf(toolbar(page).bar);
    expect(noticeBox.y).toBeGreaterThan(heading.y + heading.height);
    expect(noticeBox.y + noticeBox.height).toBeLessThanOrEqual(barBox.y);
    expect(Math.abs(noticeBox.width - barBox.width)).toBeLessThanOrEqual(1);
  });
});

test.describe("表格", () => {
  test("表格（1470）：欄位順序、名稱粗體、日期不換行、刪除在編輯左邊", async ({ page }) => {
    const { draft } = await withRows(page, DESKTOP);
    const headers = await table(page).getByRole("columnheader").allTextContents();
    expect(headers).toEqual(["任務名稱", "輸出類型", "標記階段", "狀態", "更新時間", "操作"]);
    const row = rowOf(page, draft.name);
    const name = row.getByRole("link", { name: draft.name });
    expect(
      Number(
        await name.evaluate((node) => getComputedStyle(node.closest("td") ?? node).fontWeight),
      ),
    ).toBeGreaterThanOrEqual(600);
    const date = row.getByText(/^\d{4}-\d{2}-\d{2}$/);
    await expect(date).toBeVisible();
    expect(await date.evaluate((node) => getComputedStyle(node).whiteSpace)).toBe("nowrap");
    const remove = await boxOf(row.getByRole("button", { name: "刪除" }));
    const edit = await boxOf(row.getByRole("link", { name: "編輯" }));
    expect(remove.x + remove.width).toBeLessThanOrEqual(edit.x);
    expect(Math.abs(remove.y - edit.y)).toBeLessThan(4);
  });

  test("表格（1470）：輸出類型欄不超過 280px、標籤在格內換行，整頁沒有橫向捲軸", async ({
    page,
  }) => {
    const { draft } = await withRows(page, DESKTOP);
    const cell = rowOf(page, draft.name).getByRole("cell").nth(1);
    expect((await boxOf(cell)).width).toBeLessThanOrEqual(280);
    const tags = rowOf(page, draft.name).getByRole("listitem");
    await expect(tags).toHaveCount(3);
    await expectNoOverlap([0, 1, 2].map((n) => tags.nth(n)));
    for (const n of [0, 1, 2]) {
      const inside = await boxOf(tags.nth(n));
      const box = await boxOf(cell);
      expect(inside.x + inside.width).toBeLessThanOrEqual(box.x + box.width + 1);
    }
    await expectNoSideScroll(page);
  });

  test("表格（1470）：不是草稿或沒有刪除權限的列只有編輯，沒有停用的刪除", async ({ page }) => {
    const { running } = await withRows(page, DESKTOP);
    const row = rowOf(page, running.name);
    await expect(row.getByRole("link", { name: "編輯" })).toBeVisible();
    await expect(row.getByRole("button", { name: "刪除", includeHidden: true })).toHaveCount(0);
  });

  test("表格（1470）：切換成英文後任務名稱不變，標籤與徽章換成英文", async ({ page }) => {
    const { draft } = await withRows(page, DESKTOP);

    await page.getByRole("banner").getByTestId("lang-toggle").click();

    const row = table(page, "Task list")
      .getByRole("row")
      .filter({ has: page.getByRole("link", { name: draft.name, exact: true }) });
    await expect(row.getByText("Relation Identification")).toBeVisible();
    await expect(row.getByText("No List Yet")).toBeVisible();
    await expect(row.getByText("Draft", { exact: true })).toBeVisible();
    await expect(row.getByRole("link", { name: draft.name, exact: true })).toBeVisible();
  });

  test("表格（390）：整頁沒有橫向捲軸，表格在自己的容器內可左右捲動，標籤仍在格內換行", async ({
    page,
  }) => {
    const { draft } = await withRows(page, PHONE);
    const region = page.getByRole("region", { name: "任務列表" });
    const scrolls = await region.evaluate((node) => node.scrollWidth > node.clientWidth);
    expect(scrolls).toBe(true);
    await expectNoSideScroll(page);
    const tags = rowOf(page, draft.name).getByRole("listitem");
    await expectNoOverlap([0, 1, 2].map((n) => tags.nth(n)));
    await expect(table(page).getByRole("columnheader")).toHaveCount(6);
  });

  for (const [label, viewport] of [
    ["1470", DESKTOP],
    ["390", PHONE],
  ] as const) {
    test(`表格（${label}）：骨架狀態表頭照常、下面五列灰條、沒有分頁列`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await signIn(page, member());
      let release: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route("**/api/v1/tasks?**", async (route) => {
        await held;
        await route.fallback();
      });

      await page.goto("/task-management/task-list");

      await expect(table(page).getByRole("columnheader")).toHaveCount(6);
      await expect(table(page).locator("tbody tr")).toHaveCount(5);
      await expect(table(page).locator("tbody [data-slot='skeleton']").first()).toBeVisible();
      await expect(page.getByRole("navigation", { name: "分頁" })).toHaveCount(0);
      release();
      await page.unrouteAll({ behavior: "wait" });
    });
  }
});

test.describe("空狀態與錯誤", () => {
  for (const [label, viewport] of [
    ["1470", DESKTOP],
    ["390", PHONE],
  ] as const) {
    test(`空狀態與錯誤（${label}）：三種都在表頭下一列內置中、最寬 520px、標題比說明大，分頁列不在`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await signIn(page, member());
      const cases = [
        { query: "", title: "尚無任務", button: null, route: emptyList },
        {
          query: "?status=completed",
          title: "找不到符合條件的任務",
          button: "清除所有篩選",
          route: emptyList,
        },
        {
          query: "",
          title: "任務列表載入失敗",
          button: "重試",
          route: (route: Route) => fulfillError(route, 500, "INTERNAL_ERROR"),
        },
      ];
      for (const item of cases) {
        await page.unrouteAll({ behavior: "wait" });
        await page.route("**/api/v1/tasks?**", item.route);
        await page.goto(`/task-management/task-list${item.query}`);
        const title = table(page).getByText(item.title, { exact: true });
        await expect(title).toBeVisible();
        await expect(table(page).getByRole("columnheader")).toHaveCount(6);
        await expect(page.getByRole("navigation", { name: "分頁" })).toHaveCount(0);
        const cell = page.locator("[data-slot='empty'][data-variant='cell']");
        const cellBox = await boxOf(cell);
        const region = await boxOf(page.getByRole("region", { name: "任務列表" }));
        expect(cellBox.width).toBeLessThanOrEqual(520);
        const centre = cellBox.x + cellBox.width / 2;
        const visible = Math.min(region.width, viewport.width);
        expect(Math.abs(centre - (region.x + visible / 2))).toBeLessThan(visible / 2);
        const description = cell.locator("p").nth(1);
        const sizes = await Promise.all(
          [title, description].map((node) =>
            node.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize)),
          ),
        );
        expect(sizes[0]).toBeGreaterThan(sizes[1] ?? 0);
        if (item.button === null) {
          await expect(cell.getByRole("button")).toHaveCount(0);
        } else {
          const button = await boxOf(cell.getByRole("button", { name: item.button }));
          expect(button.x).toBeGreaterThanOrEqual(region.x - 1);
          expect(button.x + button.width).toBeLessThanOrEqual(region.x + region.width + 1);
        }
        if (item.title === "任務列表載入失敗") {
          const red = await title.evaluate((node) => getComputedStyle(node).color);
          const ink = await description.evaluate((node) => getComputedStyle(node).color);
          expect(red).not.toBe(ink);
        }
        expect(await title.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
      }
    });
  }

  test("空狀態與錯誤（1470）：輸出類型名單讀不到、列表讀得到時也是載入失敗那一列", async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    const account = member();
    const name = `名單讀不到 ${journeyTag()}`;
    createTask({ creator: account, name, members: [{ account, role: "annotator" }] });
    await signIn(page, account);
    await page.route("**/api/v1/task-output-type-catalog", (route) =>
      fulfillError(route, 500, "INTERNAL_ERROR"),
    );

    await page.goto("/task-management/task-list");

    await expect(table(page).getByText("任務列表載入失敗")).toBeVisible();
    await expect(table(page).getByRole("button", { name: "重試" })).toBeVisible();
    await expect(page.getByText(name)).toHaveCount(0);
    await expect(table(page).getByText("single_label")).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "分頁" })).toHaveCount(0);
  });
});

/** Seeds `count` tasks the account annotates and opens the list. */
async function manyRows(page: Page, viewport: { width: number; height: number }, count: number) {
  const account = member();
  const tag = journeyTag();
  createTasks({
    creator: account,
    name: `分頁列 ${tag}`,
    count,
    members: [{ account, role: "annotator" }],
  });
  await page.setViewportSize(viewport);
  await signIn(page, account);
  return { account, tag };
}

test.describe("分頁列", () => {
  test("分頁列（1470）：左邊資訊與每頁顯示、右邊上一頁頁碼下一頁，頭尾停用", async ({ page }) => {
    const { tag } = await manyRows(page, DESKTOP, 24);
    await openList(page, `?keyword=${tag}&limit=50`);
    const nav = page.getByRole("navigation", { name: "分頁" });
    await expect(nav.getByText("共 24 筆 · 第 1 / 1 頁")).toBeVisible();
    await expect(nav.getByRole("button", { name: "上一頁" })).toBeDisabled();
    await expect(nav.getByRole("button", { name: "下一頁" })).toBeDisabled();

    await nav.getByRole("combobox", { name: "每頁顯示" }).selectOption("20");

    await expect(nav.getByText("共 24 筆 · 第 1 / 2 頁")).toBeVisible();
    const options = await nav
      .getByRole("combobox", { name: "每頁顯示" })
      .locator("option")
      .allTextContents();
    expect(options).toEqual(["20 筆/頁", "50 筆/頁", "100 筆/頁"]);
    await expect(nav.getByRole("button", { name: "上一頁" })).toBeDisabled();
    await expect(nav.getByRole("button", { name: "下一頁" })).toBeEnabled();
    const info = await boxOf(nav.getByText(/^共 24 筆/));
    const previous = await boxOf(nav.getByRole("button", { name: "上一頁" }));
    const next = await boxOf(nav.getByRole("button", { name: "下一頁" }));
    expect(info.x).toBeLessThan(previous.x);
    expect(previous.x).toBeLessThan(next.x);
    await nav.getByRole("button", { name: "2", exact: true }).click();
    await expect(nav.getByText("共 24 筆 · 第 2 / 2 頁")).toBeVisible();
    await expect(nav.getByRole("button", { name: "下一頁" })).toBeDisabled();
  });

  test("分頁列（1470）：page 大於總頁數的網址進入第 1 頁，網址上沒有 page", async ({ page }) => {
    const { tag } = await manyRows(page, DESKTOP, 24);
    await page.goto(`/task-management/task-list?keyword=${tag}&page=9`);

    await expect(page.getByText("共 24 筆 · 第 1 / 2 頁")).toBeVisible();
    await expect(page).toHaveURL(listUrl(`?keyword=${tag}`));
  });

  test("分頁列（1470）：page=007 整理成 page=7，列表請求的 offset 是 120", async ({ page }) => {
    const { tag } = await manyRows(page, DESKTOP, 125);
    const offsets: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (request.method() === "GET" && url.pathname === "/api/v1/tasks") {
        offsets.push(url.searchParams.get("offset") ?? "");
      }
    });

    await page.goto(`/task-management/task-list?keyword=${tag}&page=007`);

    await expect(page).toHaveURL(listUrl(`?keyword=${tag}&page=7`));
    await expect.poll(() => offsets).toContain("120");
  });

  test("分頁列（1470）：在第 3 頁切換語言、新結果只有 2 頁時停在第 2 頁", async ({ page }) => {
    const account = member();
    const tag = journeyTag();
    // Named with the keyword: they match in both languages.
    createTasks({
      creator: account,
      name: `試標 ${tag}`,
      count: 25,
      members: [{ account, role: "annotator" }],
    });
    // Matched in Chinese only, by the status 「試標中」 and the stage 「試標」.
    createTasks({
      creator: account,
      name: `其他 ${tag}`,
      count: 20,
      status: "dry_run_in_progress",
      members: [{ account, role: "annotator" }],
    });
    await page.setViewportSize(DESKTOP);
    await signIn(page, account);
    await openList(page, "?keyword=試標&page=3");
    await expect(page.getByText("共 45 筆 · 第 3 / 3 頁")).toBeVisible();

    await page.getByRole("banner").getByTestId("lang-toggle").click();

    await expect(page.getByText("25 records · Page 2 / 2")).toBeVisible();
    await expect(page).toHaveURL(listUrl(`?keyword=${encodeURIComponent("試標")}&page=2`));
  });

  test("分頁列（390）：放不下時換行、資訊不重疊，仍在卡片內，控制項不被底部導覽擋住", async ({
    page,
  }) => {
    const { tag } = await manyRows(page, PHONE, 45);
    await openList(page, `?keyword=${tag}`);
    const nav = page.getByRole("navigation", { name: "分頁" });
    const parts = [
      nav.getByText(/^共 45 筆/),
      nav.getByRole("combobox", { name: "每頁顯示" }),
      nav.getByRole("button", { name: "上一頁" }),
      nav.getByRole("button", { name: "下一頁" }),
    ];
    await expectNoOverlap(parts);
    const card = await boxOf(page.locator("[data-slot='card']").filter({ has: nav }));
    const navBox = await boxOf(nav);
    expect(navBox.x).toBeGreaterThanOrEqual(card.x);
    expect(navBox.x + navBox.width).toBeLessThanOrEqual(card.x + card.width + 1);
    const tableBox = await boxOf(table(page));
    expect(navBox.y).toBeGreaterThanOrEqual(tableBox.y + tableBox.height - 1);
    for (const part of parts) await expectAboveBottomNav(page, part);
    await nav.getByRole("button", { name: "下一頁" }).click();
    await expect(nav.getByText("共 45 筆 · 第 2 / 3 頁")).toBeVisible();
    await expectNoSideScroll(page);
  });
});

test.describe("刪除確認視窗與通知", () => {
  test("刪除確認視窗與通知（1470）：視窗置中、遮罩蓋住整頁、按鈕在右下、刪除是紅色實心、點遮罩不關", async ({
    page,
  }) => {
    const { draft } = await withRows(page, DESKTOP);
    await rowOf(page, draft.name).getByRole("button", { name: "刪除" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    const box = await boxOf(dialog);
    expect(Math.abs(box.x + box.width / 2 - DESKTOP.width / 2)).toBeLessThan(2);
    const overlay = await boxOf(page.locator("[data-slot='dialog-overlay']"));
    expect(overlay.width).toBeGreaterThanOrEqual(DESKTOP.width - 1);
    expect(overlay.height).toBeGreaterThanOrEqual(DESKTOP.height - 1);
    const title = await boxOf(dialog.getByRole("heading", { name: "確認刪除任務" }));
    const body = await boxOf(dialog.getByText(/移到封存？/));
    const cancel = await boxOf(dialog.getByRole("button", { name: "取消" }));
    const confirm = dialog.getByRole("button", { name: "刪除" });
    const confirmBox = await boxOf(confirm);
    expect(title.y).toBeLessThan(body.y);
    expect(body.y).toBeLessThan(cancel.y);
    expect(cancel.x).toBeLessThan(confirmBox.x);
    expect(box.x + box.width - (confirmBox.x + confirmBox.width)).toBeLessThan(48);
    const [background, colour] = await confirm.evaluate((node) => [
      getComputedStyle(node).backgroundColor,
      getComputedStyle(node).color,
    ]);
    expect(background).not.toBe("rgba(0, 0, 0, 0)");
    expect(background).not.toBe(colour);

    await page.mouse.click(10, 10);

    await expect(dialog).toBeVisible();
  });

  test("刪除確認視窗與通知（1470）：錯誤通知在右下角、寬度不超過 384px、有關閉鈕", async ({
    page,
  }) => {
    const { draft } = await withRows(page, DESKTOP);
    await page.route("**/api/v1/tasks/*", (route) =>
      route.request().method() === "DELETE"
        ? fulfillError(route, 500, "INTERNAL_ERROR")
        : route.fallback(),
    );
    await rowOf(page, draft.name).getByRole("button", { name: "刪除" }).click();

    await page.getByRole("alertdialog").getByRole("button", { name: "刪除" }).click();

    const notice = toast(page).filter({ hasText: "刪除未完成，任務仍在列表上，請重試" });
    await expect(notice).toBeVisible();
    await expect
      .poll(async () => {
        const box = await boxOf(notice);
        return [
          Math.round(DESKTOP.width - (box.x + box.width)),
          Math.round(DESKTOP.height - (box.y + box.height)),
        ];
      })
      .toEqual([24, 24]);
    expect((await boxOf(notice)).width).toBeLessThanOrEqual(384);
    await expect(notice.getByRole("button", { name: "關閉通知" })).toBeVisible();
    await expect(rowOf(page, draft.name)).toBeVisible();
  });

  test("刪除確認視窗與通知（390）：視窗不超出視窗寬度、兩顆按鈕看得到點得到，通知在底部導覽之上", async ({
    page,
  }) => {
    const { draft } = await withRows(page, PHONE);
    await rowOf(page, draft.name).getByRole("button", { name: "刪除" }).click();
    const dialog = page.getByRole("alertdialog");
    const box = await boxOf(dialog);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
    for (const name of ["取消", "刪除"]) {
      const button = await boxOf(dialog.getByRole("button", { name }));
      expect(button.y + button.height).toBeLessThanOrEqual(PHONE.height);
      expect(button.y).toBeGreaterThanOrEqual(0);
    }

    await dialog.getByRole("button", { name: "刪除" }).click();

    const notice = toast(page).filter({ hasText: "任務已移至封存" });
    await expect(notice).toBeVisible();
    const nav = await boxOf(page.getByRole("navigation", { name: "主導覽" }));
    await expect
      .poll(async () => {
        const toastBox = await boxOf(notice);
        return toastBox.y + toastBox.height <= nav.y;
      })
      .toBe(true);
  });
});
