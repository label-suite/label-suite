/**
 * Sorting the member list in a real browser against the real backend (spec
 * task-members 「成員清單依看得到的內容排序」「手機的成員清單有排序按鈕」「成員清單的
 * 頁碼記在網址的 mm_page 與 mm_limit」; member-list-sorting ui-design
 * §版面與控制項對照): that the rows really change places, a reload, the way
 * back, and the layout at 1470 and 390 pixels.
 */
import type { Locator, Page } from "@playwright/test";

import { createAccount, type TestAccount } from "../shared/accounts.ts";
import { fulfillError } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { detailHref, detailTab } from "../shared/task-detail-page.ts";
import {
  DESKTOP,
  PHONE,
  boxOf,
  chooseSort,
  expectNoSideScroll,
  sortButton,
} from "../shared/task-list-page.ts";
import { INVITATION_WORDS, card, openMembers, type Language } from "../shared/task-members.ts";
import { addInvitations, createTask, journeyTag, type NewMember } from "../shared/tasks.ts";

/** Signs in a project leader 「王小明」 and creates their task with `members`. */
async function leaderOf(page: Page, members: readonly NewMember[] = []) {
  const leader = createAccount({ name: "王小明" });
  const task = createTask({
    creator: leader,
    name: `成員排序 ${journeyTag()}`,
    members: [{ account: leader, role: "project_leader" }, ...members],
  });
  await signIn(page, leader);
  return { leader, task };
}

/** The member list's table. */
function table(page: Page, language: Language = "zh-TW"): Locator {
  return page.getByRole("table", { name: INVITATION_WORDS[language].table, exact: true });
}

/** What the name column shows, top to bottom. */
function names(page: Page): Locator {
  return table(page).locator("tbody tr td:first-child");
}

/** How far the table's own frame scrolls sideways. */
function frameOverflow(list: Locator): Promise<number> {
  return list.evaluate((element) => {
    const frame = element.closest("[data-slot='data-table']");
    return frame === null ? Number.NaN : frame.scrollWidth - frame.clientWidth;
  });
}

function annotator(name: string): NewMember & { account: TestAccount } {
  return { account: createAccount({ name }), role: "annotator" };
}

test("[03-03-S473] 排序看不出邀請的 Email 有沒有帳號: an invitation stands where its Email belongs", async ({
  page,
}) => {
  const { task } = await leaderOf(page, [annotator("丁語彤"), annotator("Bob")]);
  // The invited address has an account, whose name would put it last.
  const invited = createAccount({ name: "陳艾美", emailPrefix: "amy" });
  addInvitations(task.id, [invited.email], "annotator");
  await page.setViewportSize(DESKTOP);
  await openMembers(page, task);
  const head = table(page).getByRole("button", { name: "姓名" });

  await head.click();
  await expect(names(page)).toHaveText(["王小明", invited.email, "Bob", "丁語彤"]);
  await head.click();

  // The project leader stays first in both directions.
  await expect(names(page)).toHaveText(["王小明", "丁語彤", "Bob", invited.email]);
  await expect(page.getByText("陳艾美")).toHaveCount(0);
});

test("[03-03-S477] 成員清單的排序寫進網址", async ({ page }) => {
  const { task } = await leaderOf(page);
  const tag = journeyTag();
  const emails = Array.from(
    { length: 24 },
    (_, index) => `m${String(index + 1).padStart(2, "0")}-${tag}@example.com`,
  );
  addInvitations(task.id, emails, "annotator");
  await page.setViewportSize(DESKTOP);
  await openMembers(page, task, "&mm_sort=name.desc");
  await card(page, "目前成員清單").getByRole("button", { name: "下一頁" }).click();
  // Page one has the leader and m24 to m06.
  const second = emails.slice(0, 5).toReversed();
  await expect(names(page)).toHaveText(second);

  await page.reload();

  await expect(names(page)).toHaveText(second);
  await expect(table(page).getByRole("columnheader", { name: "姓名" })).toHaveAttribute(
    "aria-sort",
    "descending",
  );
  const { searchParams } = new URL(page.url());
  expect(Object.fromEntries(searchParams)).toEqual({
    task_id: task.id,
    tab: "member-management",
    mm_sort: "name.desc",
    mm_page: "2",
  });
});

test("[03-03-S480] 成員清單換排序不留瀏覽紀錄", async ({ page }) => {
  const { task } = await leaderOf(page);
  await page.setViewportSize(DESKTOP);
  await page.goto(detailHref(task.id));
  await detailTab(page, "成員管理").click();
  await expect(names(page)).toHaveText(["王小明"]);
  await table(page).getByRole("button", { name: "姓名" }).click();
  await expect(page).toHaveURL(/&mm_sort=name\.asc$/);
  await table(page).getByRole("button", { name: "最後活動" }).click();
  await expect(page).toHaveURL(/&mm_sort=last_active\.desc$/);

  await page.goBack();

  await expect(detailTab(page, "概覽")).toHaveAttribute("aria-selected", "true");
  expect(new URL(page.url()).search).toBe(`?task_id=${task.id}`);
});

test("換排序時讀取失敗: also for an order seen before, the focus goes to 「重試」", async ({
  page,
}) => {
  const { task } = await leaderOf(page);
  await page.setViewportSize(DESKTOP);
  await openMembers(page, task, "&mm_sort=name.asc");
  await table(page).getByRole("button", { name: "審核負荷" }).click();
  await expect(table(page).getByRole("columnheader", { name: "審核負荷" })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  await expect(table(page)).not.toHaveAttribute("aria-busy", "true");
  const overview = `**/api/v1/tasks/${task.id}/task-member-overview?**`;
  await page.route(overview, (route) => fulfillError(route, 503, "DATABASE_UNAVAILABLE"));
  await table(page).getByRole("button", { name: "姓名" }).focus();

  await page.keyboard.press("Enter");

  await expect(page.getByRole("button", { name: "重試" })).toBeFocused();
  await page.unroute(overview);
  await page.keyboard.press("Enter");
  await expect(names(page)).toHaveText(["王小明"]);
  await expect(page).toHaveURL(/&mm_sort=name\.asc$/);
});

test("成員清單的排序按鈕只在手機出現: at 767 pixels, not at 768", async ({ page }) => {
  const { task } = await leaderOf(page);
  await page.setViewportSize({ width: 767, height: 900 });
  await openMembers(page, task);
  await expect(sortButton(page)).toBeVisible();
  await expectNoSideScroll(page);

  await page.setViewportSize({ width: 768, height: 900 });

  await expect(sortButton(page)).toBeHidden();
  await expect(table(page).getByRole("button", { name: "姓名" })).toBeVisible();
});

test("排序按鈕（390）：在說明下方、表格上方，靠左，高 44px；選單不超出螢幕，頁面沒有橫向捲動", async ({
  page,
}) => {
  const { task } = await leaderOf(page, [annotator("丁語彤")]);
  await page.setViewportSize(PHONE);
  await openMembers(page, task);
  const list = card(page, "目前成員清單");
  const subtitle = await boxOf(list.getByText(/^任務角色在加入時決定/));
  const button = await boxOf(sortButton(page));
  const frame = await boxOf(list.locator("[data-slot='data-table']"));
  expect(button.height).toBe(44);
  expect(button.y).toBeGreaterThanOrEqual(subtitle.y + subtitle.height);
  expect(button.y + button.height).toBeLessThanOrEqual(frame.y);
  expect(Math.abs(button.x - subtitle.x)).toBeLessThan(1);
  await expect(sortButton(page)).toHaveText("加入時間：舊到新");
  await expectNoSideScroll(page);

  await sortButton(page).click();
  await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(8);
  const panel = await boxOf(page.locator("[data-slot='popover-content']"));
  expect(panel.x).toBeGreaterThanOrEqual(0);
  expect(panel.x + panel.width).toBeLessThanOrEqual(PHONE.width);
  await page.keyboard.press("Escape");

  await chooseSort(page, "姓名：筆劃少到多");
  await expect(page).toHaveURL(/&mm_sort=name\.asc$/);
  await expect(sortButton(page)).toHaveText("姓名：筆劃少到多");
  await expectNoSideScroll(page);
});

for (const language of ["zh-TW", "en"] as const) {
  test(`表頭（1470，${language}）：高 42px、13px、不轉大寫，四欄有箭頭，文字對齊下面的列，表格不左右捲`, async ({
    page,
  }) => {
    const { task } = await leaderOf(page, [annotator("一位姓名相當長的標記員")]);
    addInvitations(task.id, [`invited-${journeyTag()}@example.com`], "reviewer", 8);
    await page.setViewportSize(DESKTOP);
    await openMembers(page, task);
    if (language === "en") await switchLanguage(page, "en");
    const list = table(page, language);
    await expect(list).toBeVisible();

    const looks = await list.getByRole("columnheader").evaluateAll((all) =>
      all.map((each) => {
        const style = getComputedStyle(each);
        return [
          each.getBoundingClientRect().height,
          style.fontSize,
          style.textTransform,
          style.backgroundColor,
          each.querySelector("svg") !== null,
        ];
      }),
    );
    const arrows = [true, false, false, true, false, true, true, false];
    expect(looks).toEqual(arrows.map((arrow) => [42, "13px", "none", "rgba(0, 0, 0, 0)", arrow]));
    // The text of a head starts where the text of the cell under it does.
    const offsets = await list.evaluate((element) => {
      const left = (node: Element | null | undefined): number => {
        const range = document.createRange();
        if (node) range.selectNodeContents(node);
        return range.getBoundingClientRect().x;
      };
      const cells = element.querySelectorAll("tbody tr:first-child td");
      const heads = element.querySelectorAll("th");
      return [0, 1, 3, 5, 6].map((n) => {
        const head = heads.item(n);
        return left(head.querySelector("button") ?? head) - left(cells.item(n));
      });
    });
    for (const offset of offsets) expect(Math.abs(offset)).toBeLessThan(1);
    expect(await frameOverflow(list)).toBeLessThanOrEqual(0);
    await expect(sortButton(page)).toBeHidden();
    await expectNoSideScroll(page);
  });
}
