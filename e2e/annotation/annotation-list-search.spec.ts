/**
 * Filtering and searching the annotator's list with its own controls, in a real
 * browser against the real backend (annotator-list-view task 6.3; spec 04-01
 * §篩選與搜尋, §清單檢視狀態往返工作區). What a search may find is proven by the
 * backend's integration tests; here it is the page, the address and the way to
 * the workspace and back. Typed the way a person types. Waits are web-first
 * assertions; a slow answer is held until the journey lets it go.
 */
import type { Browser, Page } from "@playwright/test";

import {
  DESKTOP,
  ENTRY_QUERY,
  LIST_PATH,
  NO_MATCH,
  filterRow,
  infoCard,
  listAddress,
  listRows,
  listTable,
  openAnnotationList,
  pageBar,
  picker,
  publishedTexts,
  readItems,
  searchBox,
  signedInPerson,
  statusFilter,
  type PublishedTask,
} from "../shared/annotation-list-page.ts";
import { doWork } from "../shared/annotation-work.ts";
import { crumb, currentRow, workspaceAddress } from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { member } from "../shared/task-list-page.ts";
import { submitWork } from "../shared/trial-rounds.ts";
import { expectTitles, tab, urlIs } from "../shared/workspace-tabs.ts";

test.describe.configure({ timeout: 120_000 });

/** The gap after each key; far below the pause after which a search is applied. */
const KEY_GAP = { delay: 70 };

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("標記清單搜尋負責人"));
});

/** `count` texts holding 湯頭, then `others` that do not. */
function texts(count: number, others = 0): string[] {
  return [
    ...Array.from({ length: count }, (_, index) => `湯頭很濃，第 ${String(index + 1)} 則`),
    ...Array.from({ length: others }, (_, index) => `等了很久，第 ${String(index + 1)} 則`),
  ];
}

/**
 * How many of her items hold `word`; one of the texts always stays out of the round.
 * Asked before the list is opened: the first question of a page opens the dashboard.
 */
async function countOf(hers: Page, taskId: string, word: string): Promise<number> {
  const { items } = await readItems(hers, { taskId });
  return items.filter(({ summary }) => summary.includes(word)).length;
}

/** Publishes all but one of `contents` and signs the first annotator in. */
async function openAs(
  browser: Browser,
  leader: Page,
  contents: readonly string[],
): Promise<PublishedTask & { hers: Page }> {
  const made = await publishedTexts(leader, contents);
  const { page: hers } = await signedInPerson(browser, made.team.annotators[0]!);
  return { ...made, hers };
}

test("[04-01-S66][04-01-S67] 篩選即時反映、清除篩選還原完整列表", async ({ browser, page }) => {
  const { hers, task } = await openAs(browser, page, texts(6, 5));
  await doWork(hers, { taskId: task.id }, 2);
  await doWork(hers, { taskId: task.id }, 3, { status: "draft" });
  await openAnnotationList(hers, listAddress({ taskId: task.id, more: "&limit=50" }));
  await expect(listRows(hers)).toHaveCount(10);
  await expect(filterRow(hers).getByRole("button", { name: "清除篩選" })).toBeHidden();

  // Choosing by script does not move the focus, as a person's click does.
  await statusFilter(hers).focus();
  await statusFilter(hers).selectOption({ label: "已儲存" });

  await expect(listRows(hers)).toHaveCount(3);
  await expect(listTable(hers).getByText("已儲存", { exact: true })).toHaveCount(3);
  await expect(pageBar(hers).getByText("共 3 筆 · 第 1 / 1 頁")).toBeVisible();
  await expect(statusFilter(hers)).toBeFocused();

  await searchBox(hers).pressSequentially("則", KEY_GAP);
  await expect(hers).toHaveURL(/[?&]q=/);
  await filterRow(hers).getByRole("button", { name: "清除篩選" }).click();

  await expect(listRows(hers)).toHaveCount(10);
  await expect(statusFilter(hers)).toHaveValue("");
  await expect(searchBox(hers)).toHaveValue("");
  await expect(hers).toHaveURL(urlIs(listAddress({ taskId: task.id, more: "&limit=50" })));
  await expect(pageBar(hers).getByRole("combobox", { name: "每頁筆數" })).toHaveValue("50");
  await expect(hers.getByRole("region", { name: "標記清單", exact: true })).toBeFocused();
});

test("[04-01-S72][04-01-S73][04-01-S74] 篩選與搜尋後回第一頁，一筆都不剩時沒有分頁列", async ({
  browser,
  page,
}) => {
  const { hers, task, team } = await openAs(browser, page, texts(26, 20));
  submitWork(task.id, 22, { member: team.annotators[0]! });
  const found = await countOf(hers, task.id, "湯頭");
  const third = listAddress({ taskId: task.id, more: "&page=3" });
  await openAnnotationList(hers, third);
  await expect(pageBar(hers).getByText("共 45 筆 · 第 3 / 3 頁")).toBeVisible();

  await statusFilter(hers).selectOption({ label: "已送出" });
  await expect(pageBar(hers).getByText("共 22 筆 · 第 1 / 2 頁")).toBeVisible();
  await expect(hers).toHaveURL(urlIs(listAddress({ taskId: task.id, more: "&status=submitted" })));

  await openAnnotationList(hers, third);
  await expect(pageBar(hers).getByText("共 45 筆 · 第 3 / 3 頁")).toBeVisible();
  await searchBox(hers).pressSequentially("湯頭", KEY_GAP);
  await expect(pageBar(hers).getByText(`共 ${String(found)} 筆 · 第 1 / 2 頁`)).toBeVisible();
  await expect(hers).toHaveURL(
    urlIs(listAddress({ taskId: task.id, more: `&q=${encodeURIComponent("湯頭")}` })),
  );

  await searchBox(hers).fill("沒有這個詞");
  const empty = hers.locator("[data-slot=empty]");
  await expect(empty.getByText(NO_MATCH)).toBeVisible();
  await expect(empty.getByRole("button", { name: "清除篩選" })).toBeVisible();
  await expect(pageBar(hers)).toHaveCount(0);
});

test("[04-01-S224] 搜尋字串最多 200 個字: the box takes no more, and an address with more is no search", async ({
  browser,
  page,
}) => {
  const { hers, task } = await openAs(browser, page, texts(4));
  await openAnnotationList(hers, listAddress({ taskId: task.id }));
  await expect(listRows(hers)).toHaveCount(3);
  await searchBox(hers).fill("a".repeat(200));
  await searchBox(hers).press("End");
  await searchBox(hers).press("b");
  await expect(searchBox(hers)).toHaveValue("a".repeat(200));

  const asked: string[] = [];
  hers.on("request", (request) => {
    if (request.url().includes("/annotation-items")) asked.push(request.url());
  });
  await openAnnotationList(hers, listAddress({ taskId: task.id, more: `&q=${"a".repeat(201)}` }));
  await expect(listRows(hers)).toHaveCount(3);
  await expect(searchBox(hers)).toHaveValue("");
  await expect(hers).toHaveURL(urlIs(listAddress({ taskId: task.id })));
  expect(asked.filter((url) => url.includes("search="))).toEqual([]);
});

test("[04-01-S22] 檢視狀態帶進工作區: chosen with the controls, the four values go along and come back", async ({
  browser,
  page,
}) => {
  const { hers, task, team } = await openAs(browser, page, texts(53, 2));
  submitWork(task.id, 54, { member: team.annotators[0]!, status: "draft" });
  const found = await countOf(hers, task.id, "湯頭");
  // The task's tab is open already, on another item.
  await openAnnotationList(hers, listAddress({ taskId: task.id }));
  await listRows(hers)
    .first()
    .getByRole("link", { name: /^編輯 / })
    .click();
  await expect(currentRow(hers)).toBeVisible();
  await tab(hers, "標記清單").click();

  await statusFilter(hers).selectOption({ label: "已儲存" });
  await searchBox(hers).pressSequentially("湯頭", KEY_GAP);
  await expect(pageBar(hers).getByText(`共 ${String(found)} 筆 · 第 1 / 3 頁`)).toBeVisible();
  await pageBar(hers).getByRole("combobox", { name: "每頁筆數" }).selectOption("50");
  await pageBar(hers).getByRole("button", { name: "下一頁" }).click();
  const more = `&status=saved&q=${encodeURIComponent("湯頭")}&limit=50&page=2`;
  const expectView = async () => {
    await expect(hers).toHaveURL(urlIs(listAddress({ taskId: task.id, more })));
    await expect(pageBar(hers).getByText(`共 ${String(found)} 筆 · 第 2 / 2 頁`)).toBeVisible();
    await expect(listRows(hers)).toHaveCount(found - 50);
    await expect(statusFilter(hers)).toHaveValue("saved");
    await expect(searchBox(hers)).toHaveValue("湯頭");
    await expect(pageBar(hers).getByRole("combobox", { name: "每頁筆數" })).toHaveValue("50");
  };
  await expectView();

  const link = listRows(hers)
    .last()
    .getByRole("link", { name: /^編輯 / });
  const clicked = new URL((await link.getAttribute("href")) ?? "", "http://x").searchParams.get(
    "sample_id",
  );
  if (clicked === null) throw new Error("the row names no item");
  await listRows(hers).last().getByRole("cell").nth(1).click();

  await expect(hers).toHaveURL(urlIs(workspaceAddress({ taskId: task.id, more }, clicked)));
  await expect(currentRow(hers)).toHaveAttribute("data-dataset-item-id", clicked);
  await expectTitles(hers, ["儀表板", "標記清單", `標記 ${task.name}`]);
  await crumb(hers, 1).getByRole("link").click();
  await expectView();
});

test("打字不堆瀏覽紀錄: three searches and a status later, one step back leaves the list", async ({
  browser,
  page,
}) => {
  const { hers, task } = await openAs(browser, page, texts(4));
  await hers.goto(`${LIST_PATH}${ENTRY_QUERY}`);
  await picker(hers)
    .getByRole("link", { name: `進入 ${task.name}（標記員）` })
    .click();
  await expect(listRows(hers)).toHaveCount(3);
  const entries = await hers.evaluate(() => window.history.length);

  await searchBox(hers).click();
  for (const typed of ["湯", "湯頭", "湯頭很"]) {
    await hers.keyboard.type(typed.slice(-1), KEY_GAP);
    await hers.waitForURL((url) => url.searchParams.get("q") === typed);
  }
  await statusFilter(hers).selectOption({ label: "待處理" });
  await expect(hers).toHaveURL(/status=pending/);
  expect(await hers.evaluate(() => window.history.length)).toBe(entries);

  await hers.goBack();
  await expect(picker(hers)).toBeVisible();
});

test("停頓之後可以接著打: every letter, the space, the focus and the scroll position stay", async ({
  browser,
  page,
}) => {
  const { hers, task } = await openAs(browser, page, [
    ...Array.from({ length: 23 }, (_, index) => `apple pie ${String(index + 1)}`),
    "zebra one",
    "zebra two",
  ]);
  await hers.setViewportSize({ width: 1440, height: 600 });
  const { items } = await readItems(hers, { taskId: task.id });
  await openAnnotationList(hers, listAddress({ taskId: task.id, more: "&limit=50" }));
  await expect(listRows(hers)).toHaveCount(items.length);
  const box = searchBox(hers);
  await box.click();
  await hers.evaluate(() => {
    window.scrollTo(0, 60);
  });
  await expect.poll(() => hers.evaluate(() => window.scrollY)).toBe(60);
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await hers.route(
    (url) => url.pathname.endsWith("/annotation-items") && url.searchParams.has("search"),
    async (route) => {
      await held;
      await route.continue();
    },
  );
  const top = await filterRow(hers).evaluate((row) => row.getBoundingClientRect().top);

  await hers.keyboard.type("apple ", KEY_GAP);
  await hers.waitForURL((url) => url.searchParams.get("q") === "apple");
  await hers.keyboard.type("pie", KEY_GAP);
  await expect(box).toHaveValue("apple pie");
  await expect(box).toBeFocused();
  // No answer yet: the old rows are there and say that newer ones are coming.
  await expect(listRows(hers)).toHaveCount(items.length);
  await expect(listTable(hers)).toHaveAttribute("aria-busy", "true");
  release();

  await expect(listRows(hers)).toHaveCount(await countOf(hers, task.id, "apple pie"));
  await expect(hers).toHaveURL((url) => url.searchParams.get("q") === "apple pie");
  await expect(box).toHaveValue("apple pie");
  await expect(box).toBeFocused();
  expect(await hers.evaluate(() => window.scrollY)).toBe(60);
  expect(await filterRow(hers).evaluate((row) => row.getBoundingClientRect().top)).toBe(top);
  await expect(infoCard(hers)).toBeVisible();
  await hers.unrouteAll({ behavior: "wait" });
});
