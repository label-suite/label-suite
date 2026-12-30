/**
 * The annotation list across rounds and cycles (annotation-list-shell 9.4; spec
 * 04-01 §任務資訊卡 and 「退回草稿的任務打得開」): which round and cycle the summary names,
 * and the task that was sent back to draft. The first round is finished with
 * `endRound`; sending the task back and publishing again are the product's
 * own actions. Waits are web-first assertions or expect.poll; there is no
 * fixed sleep.
 */
import type { Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import {
  DESKTOP,
  NO_DATA,
  infoCard,
  listAddress,
  listTable,
  openAnnotationList,
  publishedTask,
  readTaskCard,
  signedInPerson,
  type PublishedTask,
} from "../shared/annotation-list-page.ts";
import { member } from "../shared/task-list-page.ts";
import { endRound } from "../shared/round-end.ts";
import { closeCycle, publishRound } from "../shared/trial-rounds.ts";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("標記清單回合負責人"));
});

/**
 * A published task whose rounds R1 and R2 both ended and which was sent back to draft: the second
 * cycle has no round yet, so the summary's round R1 is a fallback and differs from the R2 left over.
 */
async function sentBack(page: Page): Promise<PublishedTask> {
  const made = await publishedTask(page);
  await endRound(page, made.task.id);
  await publishRound(page, made.task.id);
  await endRound(page, made.task.id);
  await closeCycle(page, made.task.id, "測試用的退回原因");
  return made;
}

test("[04-01-S20] 試標顯示回合與清單筆數: the second round of the first cycle says its number and its count", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page);
  await endRound(page, task.id);
  await publishRound(page, task.id);
  const person = await signedInPerson(browser, team.annotators[0]!);
  const card = await readTaskCard(person.page, { taskId: task.id });

  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  await expect(
    infoCard(person.page).getByText(
      `第 1 輪 · 試標回合 R2 · 本回合清單 ${String(card.itemCount)} 筆`,
      { exact: false },
    ),
  ).toBeVisible();
});

test("[04-01-S42] 進度摘要分得出哪一輪: the second cycle's first round reads 第 2 輪, not only the round", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page);
  await endRound(page, task.id);
  await closeCycle(page, task.id, "測試用的退回原因");
  await publishRound(page, task.id);
  const person = await signedInPerson(browser, team.annotators[0]!);
  const card = await readTaskCard(person.page, { taskId: task.id });

  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  await expect(
    infoCard(person.page).getByText(
      `第 2 輪 · 試標回合 R1 · 本回合清單 ${String(card.itemCount)} 筆`,
    ),
  ).toBeVisible();
});

test("[04-01-S47] 讀不到回合就預設第一回合: a cycle with no round yet names round 1", async ({
  browser,
  page,
}) => {
  const { team, task } = await sentBack(page);
  const person = await signedInPerson(browser, team.annotators[0]!);

  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  await expect(infoCard(person.page).getByText(/第 2 輪 · 試標回合 R1/)).toBeVisible();
  await expect(infoCard(person.page).getByText(/試標回合 R2/)).toHaveCount(0);
});

test("[04-01-S211] 退回草稿的任務打得開: 「目前尚無資料。」, only the cycle and round in the summary, the bar at 0 and still in progress", async ({
  browser,
  page,
}) => {
  const { team, task } = await sentBack(page);
  const person = await signedInPerson(browser, team.annotators[0]!);

  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  const card = infoCard(person.page);
  await expect(card.getByText("第 2 輪 · 試標回合 R1 · 本回合清單 0 筆")).toBeVisible();
  await expect(card.getByText(/完成率/)).toHaveCount(0);
  await expect(card.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  await expect(card.getByText("進行中", { exact: true })).toBeVisible();
  await expect(listTable(person.page).getByRole("columnheader")).toHaveCount(6);
  await expect(person.page.getByText(NO_DATA, { exact: true }).first()).toBeVisible();
});

test("[04-01-S212] 沒有資料時快速繼續停用: focusable by keyboard, named 快速繼續, disabled, explained, and Enter does nothing", async ({
  browser,
  page,
}) => {
  const { team, task } = await sentBack(page);
  const person = await signedInPerson(browser, team.annotators[0]!);
  await openAnnotationList(person.page, listAddress({ taskId: task.id }));
  const button = infoCard(person.page).getByRole("button", { name: "快速繼續" });
  await expect(button).toBeVisible();

  await button.focus();
  await expect(button).toBeFocused();
  await person.page.keyboard.press("Enter");

  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(button).toHaveAccessibleDescription(NO_DATA);
  await expect(person.page).toHaveURL(
    new RegExp(`${listAddress({ taskId: task.id }).replace(/[?]/g, "\\?")}$`),
  );
  await expect(button).toBeFocused();
});
