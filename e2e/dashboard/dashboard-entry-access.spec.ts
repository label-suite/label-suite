/**
 * The dashboard's action entry cards when the permission matrix narrows them (spec dashboard
 * 「權限設定關掉建立新任務或檢視任務列表時不顯示卡 A」; profile-permission-narrowing task 7.2;
 * ui-design §版面與控制項對照 儀表板三列), against the real backend and Vite dev server. The matrix
 * is one row set for the whole deployment and other files run in parallel, so no journey here
 * writes it: whether a cell really closes is the backend integration tests' business (design D16).
 * The real read is sent, and the browser answers it with the two flags through page.route, so the
 * page, the shell and the layout are the real ones. Titles carry no Scenario tag, so the coverage
 * map keeps the owners it has.
 */
import type { Locator, Page } from "@playwright/test";

import { createAccount } from "../shared/accounts.ts";
import { okEnvelope } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, signIn } from "../shared/fixtures/roles.ts";

// route.fetch interceptors must finish before the page closes.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

const ENTRY_ACCESS_API = "**/api/v1/dashboard-entry-access";
const DESKTOP = { width: 1470, height: 900 };
const PHONE = { width: 390, height: 844 };
const SECTION = "開始你的第一個工作流程";

/** Lets the real read go out, then answers it with `cells`: the closed cell is a 200, not a refusal. */
async function answerCells(
  page: Page,
  cells: { canCreateTask: boolean; canViewTaskList: boolean },
): Promise<void> {
  await page.route(ENTRY_ACCESS_API, async (route) => {
    await route.fetch();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: okEnvelope(cells),
    });
  });
}

/** The action cards, in document order. */
function cards(page: Page): Locator {
  return page.getByRole("article");
}

/** The section that holds the cards. */
function section(page: Page): Locator {
  return page.getByRole("region", { name: SECTION, exact: true });
}

/** The bounding boxes of every card and of the section, failing when one has none. */
async function layoutOf(page: Page): Promise<{
  section: { x: number; y: number; width: number; height: number };
  cards: { x: number; y: number; width: number; height: number }[];
}> {
  const sectionBox = await section(page).boundingBox();
  if (sectionBox === null) throw new Error("the section has no box");
  const boxes = [];
  for (const card of await cards(page).all()) {
    const box = await card.boundingBox();
    if (box === null) throw new Error("a card has no box");
    boxes.push(box);
  }
  return { section: sectionBox, cards: boxes };
}

/** How far the page scrolls sideways; zero or less means no horizontal scrollbar. */
async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

/** Opens the dashboard as a member with no task role and waits for the section. */
async function openDashboard(page: Page, viewport: { width: number; height: number }) {
  await signIn(page, createAccount({ name: "入口旅程" }));
  await page.setViewportSize(viewport);
}

test("儀表板：行動入口（三張卡，兩格都開）1470", async ({ page }) => {
  await openDashboard(page, DESKTOP);

  await page.goto(LANDING_PATH);

  await expect(section(page)).toBeVisible();
  await expect(cards(page)).toHaveCount(3);
  await expect(page.getByText("從三個行動入口開始，快速達成第一個可交付成果")).toBeVisible();
  const { section: block, cards: boxes } = await layoutOf(page);
  const [first, second, third] = boxes;
  if (first === undefined || second === undefined || third === undefined) throw new Error("cards");
  // One row, equal widths, together filling the section.
  expect(Math.abs(first.y - second.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(second.y - third.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(first.width - second.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(second.width - third.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(first.x - block.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(third.x + third.width - (block.x + block.width))).toBeLessThanOrEqual(1);
  expect(first.x).toBeLessThan(second.x);
  expect(second.x).toBeLessThan(third.x);
});

for (const [label, closed] of [
  ["建立新任務關掉", { canCreateTask: false, canViewTaskList: true }],
  ["檢視任務列表關掉", { canCreateTask: true, canViewTaskList: false }],
] as const) {
  test(`儀表板：行動入口（只剩卡 B、C）1470，${label}`, async ({ page }) => {
    await openDashboard(page, DESKTOP);
    await answerCells(page, closed);

    await page.goto(LANDING_PATH);

    await expect(section(page)).toBeVisible();
    await expect(cards(page)).toHaveCount(2);
    await expect(page.getByRole("heading", { level: 3 })).toHaveText([
      "進行資料標記",
      "進行標記審核",
    ]);
    await expect(page.getByText("建立標記專案")).toHaveCount(0);
    await expect(page.getByText("開始建立任務")).toHaveCount(0);
    await expect(page.getByText("從兩個行動入口開始，快速達成第一個可交付成果")).toBeVisible();
    const { section: block, cards: boxes } = await layoutOf(page);
    const [left, right] = boxes;
    if (left === undefined || right === undefined) throw new Error("cards");
    // Card B on the left, card C on the right, one row, equal halves, no empty column.
    expect(Math.abs(left.y - right.y)).toBeLessThanOrEqual(1);
    expect(left.x).toBeLessThan(right.x);
    expect(Math.abs(left.width - right.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(left.x - block.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(right.x + right.width - (block.x + block.width))).toBeLessThanOrEqual(1);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    // The two buttons keep their places and no action link points at the task list
    // (the sidebar's own 任務管理 entry is outside the section).
    await expect(page.getByRole("link", { name: "開始標記" })).toHaveAttribute(
      "href",
      "/annotation/annotation-list?entry=nav&role=annotator",
    );
    await expect(page.getByRole("link", { name: "開始審核" })).toHaveAttribute(
      "href",
      "/annotation/annotation-list?entry=nav&role=reviewer",
    );
    await expect(section(page).locator("a[href='/task-management/task-list']")).toHaveCount(0);
  });
}

test("儀表板：行動入口（只剩卡 B、C）390", async ({ page }) => {
  await openDashboard(page, PHONE);
  await answerCells(page, { canCreateTask: false, canViewTaskList: true });

  await page.goto(LANDING_PATH);

  await expect(section(page)).toBeVisible();
  await expect(cards(page)).toHaveCount(2);
  const { section: block, cards: boxes } = await layoutOf(page);
  const [top, bottom] = boxes;
  if (top === undefined || bottom === undefined) throw new Error("cards");
  // One column: card B above card C, each across the whole content width.
  expect(top.y + top.height).toBeLessThanOrEqual(bottom.y);
  expect(Math.abs(top.width - block.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(bottom.width - block.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(top.x - bottom.x)).toBeLessThanOrEqual(1);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
