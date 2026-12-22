/**
 * The task pages' titles as the prototype draws them (#1176; spec
 * design-token-mapping 「任務詳情的卡片標題」 「每一頁的頁首一樣大」 「原型是無襯線的標題
 * 不變」), measured in a real browser at 1470 and 390 pixels, in both themes and
 * both languages. The task is written with the settings a created one has.
 * Real backend and Vite dev server.
 */
import type { Page } from "@playwright/test";

import { fulfillError } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { HEADING, expectHeadings, expectOneLine, inEachView } from "../shared/prototype-look.ts";
import { detailHref, openDetail } from "../shared/task-detail-page.ts";
import { DESKTOP, LIST_PATH, member } from "../shared/task-list-page.ts";
import { openMembers } from "../shared/task-members.ts";
import { openNew } from "../shared/task-new-page.ts";
import {
  SECTIONS,
  SINGLE_OUTPUT,
  createConfiguredTask,
  openSettings,
  settingsApi,
  settingsHref,
} from "../shared/task-settings.ts";
import type { TestTask } from "../shared/tasks.ts";

// Each title or panel is measured in two widths, two themes and two languages.
test.describe.configure({ timeout: 60_000 });

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

/** A project leader signed in at 1470 pixels, with a new draft task. */
async function leaderWith(page: Page): Promise<TestTask> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("外觀負責人"));
  return createConfiguredTask(page, SINGLE_OUTPUT);
}

test("任務列表與新增任務的頁首一樣大，步驟卡片的標題仍是無襯線", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("外觀成員"));
  await page.goto(LIST_PATH);
  await inEachView(page, () => expectHeadings(page, page.locator("h1"), 1, HEADING.page));

  await openNew(page);
  await inEachView(page, async () => {
    await expectHeadings(page, page.locator("h1"), 1, HEADING.page);
    const card = page.locator("main h2").first();
    await expectHeadings(page, card, 1, HEADING.subheading);
  });
});

test("概覽的標題是襯線體，下一步與試標回合歷程仍是無襯線", async ({ page }) => {
  const task = await leaderWith(page);
  await openDetail(page, task.id, task.name);
  const [card, small] = [page.locator("main h2"), page.locator("main h3")];
  await expect(card).toHaveText("任務狀態與執行控制");
  await expect(small).toHaveText([/^下一步/, "試標回合歷程"]);

  await inEachView(page, async () => {
    await expectHeadings(page, page.locator("h1"), 1, HEADING.page);
    await expectHeadings(page, card, 1, HEADING.card);
    await expectOneLine(page, card);
    await expectHeadings(page, small.first(), 1, HEADING.subheading);
    await expectHeadings(page, small.last(), 1, HEADING.rounds);
  });
});

test("成員管理的三個標題是襯線體，搜尋與邀請的小標仍是無襯線", async ({ page }) => {
  const task = await leaderWith(page);
  await openMembers(page, task);
  const [cards, small] = [page.locator("main h2"), page.locator("main h3")];
  await expect(cards).toHaveText(["加入成員", "目前成員清單", "審核指派"]);
  await expect(small).toHaveText(["搜尋平台成員", "電子郵件邀請"]);

  await inEachView(page, async () => {
    await expectHeadings(page, cards, 3, HEADING.card);
    await expectOneLine(page, cards);
    await expectHeadings(page, small, 2, HEADING.notice);
  });
});

test("設定五個區塊的標題是 600 的襯線體，標記說明的兩個小標仍是無襯線", async ({ page }) => {
  const task = await leaderWith(page);
  for (const section of SECTIONS) {
    await openSettings(page, task, section);
    const title = page.locator("main h2");
    await expect(title).toHaveText(section);
    await inEachView(page, async () => {
      await expectHeadings(page, title, 1, HEADING.cardSemibold);
      await expectOneLine(page, title);
      if (section === "標記說明") {
        await expectHeadings(page, page.locator("main h3"), 2, HEADING.notice);
      }
    });
  }
});

test("分頁載入失敗與找不到任務的標題仍是無襯線", async ({ page }) => {
  const task = await leaderWith(page);
  await page.route(
    (url) => url.pathname === settingsApi(task.id, "task-settings-detail"),
    (route) => fulfillError(route, 500, "INTERNAL_ERROR"),
  );
  await page.goto(settingsHref(task.id));
  await expect(page.locator("main h2")).toHaveText("這個分頁載入失敗");
  await inEachView(page, () => expectHeadings(page, page.locator("main h2"), 1, HEADING.notice));

  await page.goto(detailHref("00000000-0000-4000-8000-000000000000"));
  await expect(page.locator("main h2")).toHaveText("找不到任務");
  await inEachView(page, () => expectHeadings(page, page.locator("main h2"), 1, HEADING.notice));
});
