/**
 * Sorting the task list against the real backend (spec 03-01 §表頭排序;
 * task-list-controls specs/task-list): that the rows really change places,
 * and what only a browser has, a reload and a width.
 */
import type { Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import {
  DESKTOP,
  PHONE,
  chooseSort,
  listUrl,
  member,
  openList,
  sortButton,
  table,
} from "../shared/task-list-page.ts";
import { createTask, createTasks, journeyTag } from "../shared/tasks.ts";

/** From the first to the last: digits, letters, then characters by their strokes. */
const ORDERED = ["2026", "Alpha", "beta", "丁", "王", "林", "陳"];

/** Signs in a member with the seven tasks above, made in another order. */
async function withNames(page: Page): Promise<string> {
  const account = member();
  const tag = journeyTag();
  for (const name of ["陳", "beta", "丁", "2026", "林", "Alpha", "王"]) {
    createTask({
      creator: account,
      name: `${name} ${tag}`,
      members: [{ account, role: "annotator" }],
    });
  }
  await signIn(page, account);
  return tag;
}

/** The rows are the tasks `names`, from top to bottom. */
async function expectOrder(page: Page, names: readonly string[], tag: string): Promise<void> {
  await expect(table(page).locator("tbody tr td:first-child")).toHaveText(
    names.map((name) => `${name} ${tag}`),
  );
}

test("[03-01-S89] 任務名稱依數字、英文、筆劃排序: a press on the head turns the rows", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  const tag = await withNames(page);
  await openList(page);
  const head = table(page).getByRole("button", { name: "任務名稱" });

  await head.click();
  await expectOrder(page, ORDERED, tag);
  await head.click();

  await expectOrder(page, ORDERED.toReversed(), tag);
  await expect(page).toHaveURL(listUrl("?sort=task_name.desc"));
});

test("[03-01-S93] 重新整理還原排序", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  const tag = await withNames(page);
  await openList(page, "?sort=task_name.desc");
  await expectOrder(page, ORDERED.toReversed(), tag);

  await page.reload();

  await expectOrder(page, ORDERED.toReversed(), tag);
  await expect(page).toHaveURL(listUrl("?sort=task_name.desc"));
  await expect(table(page).getByRole("columnheader", { name: "任務名稱" })).toHaveAttribute(
    "aria-sort",
    "descending",
  );
});

test("[03-01-S96] 手機選了排序就套用", async ({ page }) => {
  const account = member();
  const name = `手機排序 ${journeyTag()}`;
  createTasks({
    creator: account,
    name,
    count: 25,
    members: [{ account, role: "annotator" }],
  });
  await page.setViewportSize(PHONE);
  await signIn(page, account);
  await openList(page, "?page=2");

  await chooseSort(page, "任務名稱：筆劃少到多");

  await expect(sortButton(page)).toHaveText("任務名稱：筆劃少到多");
  await expect(sortButton(page)).toBeFocused();
  await expect(page).toHaveURL(listUrl("?sort=task_name.asc"));
  await expect(table(page).locator("tbody tr td:first-child")).toHaveText(
    Array.from({ length: 20 }, (_, index) => `${name} ${String(index + 1).padStart(2, "0")}`),
  );
});

test("排序按鈕只在手機出現: at 767 pixels, not at 768", async ({ page }) => {
  await page.setViewportSize({ width: 767, height: 900 });
  await signIn(page, member());
  await openList(page);
  await expect(sortButton(page)).toBeVisible();

  await page.setViewportSize({ width: 768, height: 900 });

  await expect(sortButton(page)).toBeHidden();
  await expect(table(page).getByRole("button", { name: "任務名稱" })).toBeVisible();
});
