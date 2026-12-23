/**
 * Two task details open side by side, on the real routes against the real
 * backend (spec workspace-tabs 「每個頁籤各是自己的一份畫面」, change
 * workspace-tab-content; #1287). Both tabs draw the same route and differ only
 * by the task in the query, so what the user left on one task must neither show
 * on the other nor be sent to it. Every journey signs in its own project leader
 * of both tasks and moves between the tabs inside the app, never by a page
 * load. Waits are web-first assertions or expect.poll; there is no fixed sleep.
 */
import type { Page } from "@playwright/test";

import type { TestAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { detailUrl, title } from "../shared/task-detail-page.ts";
import {
  DESKTOP,
  closeTabAt,
  listHeading,
  mainNav,
  member,
  rowOf,
  tabTitles,
  tabs,
} from "../shared/task-list-page.ts";
import { MEMBERS_TAB, confirmDialog, inviteField, rowButton } from "../shared/task-members.ts";
import {
  SINGLE_OUTPUT,
  createConfiguredTask,
  editButton,
  leaveDialog,
  nameField,
  sectionCard,
  startEdit,
} from "../shared/task-settings.ts";
import { setTaskMember, type TestTask } from "../shared/tasks.ts";

test.describe.configure({ timeout: 120_000 });

/** Two tasks led by the signed-in account, and one annotator who is in both. */
interface TwoTasks {
  /** Its tab is the third one. */
  a: TestTask;
  /** Its tab is the fourth one. */
  b: TestTask;
  /** The annotator of both tasks. */
  annotator: TestAccount;
}

/** The positions of the two tabs: the dashboard and the task list come first. */
const TAB_A = 2;
const TAB_B = 3;

/** Goes to the task list by the sidebar, opens `task` from its row and chooses the sub-tab `name`. */
async function openFromList(page: Page, task: TestTask, name: "成員管理" | "設定"): Promise<void> {
  await mainNav(page).getByRole("link", { name: "任務管理" }).click();
  await expect(listHeading(page)).toBeVisible();
  await rowOf(page, task.name).getByRole("link", { name: task.name }).click();
  await expect(title(page)).toHaveText(task.name);
  const tab = page.getByRole("tablist", { name: "任務詳情分頁" }).getByRole("tab", { name });
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}

/** Signs a leader in and opens both tasks on the sub-tab `name`; ends on task A. */
async function twoTasksOn(page: Page, name: "成員管理" | "設定"): Promise<TwoTasks> {
  const leader = member("兩個任務旅程");
  const annotator = member("兩邊都在的標記員");
  await page.setViewportSize(DESKTOP);
  await signIn(page, leader);
  const a = await createConfiguredTask(page, SINGLE_OUTPUT);
  const b = await createConfiguredTask(page, SINGLE_OUTPUT);
  for (const task of [a, b]) {
    setTaskMember(task.id, annotator, { role: "annotator", status: "active" });
  }
  // A new tab opens right of the active one, the task list: B first, then A left of it.
  await openFromList(page, b, name);
  await openFromList(page, a, name);
  await expect
    .poll(() => tabTitles(page))
    .toEqual(["儀表板", "任務列表", `詳情 ${a.name}`, `詳情 ${b.name}`]);
  return { a, b, annotator };
}

/** Records, from now on, every request that would change something of a task. */
function recordTaskWrites(page: Page): string[] {
  const written: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (request.method() !== "GET" && pathname.startsWith("/api/v1/tasks/")) {
      written.push(`${request.method()} ${pathname}`);
    }
  });
  return written;
}

test("打好的邀請 Email 不帶到另一個任務", async ({ page }) => {
  const { a, b } = await twoTasksOn(page, "成員管理");
  const written = recordTaskWrites(page);
  await inviteField(page).fill("someone@example.com");

  await tabs(page).nth(TAB_B).click();

  await expect(title(page)).toHaveText(b.name);
  await expect(page).toHaveURL(detailUrl(b.id, MEMBERS_TAB));
  await expect(inviteField(page)).toHaveValue("");

  // Nor is it still there on the way back: it was in the page that is gone.
  await tabs(page).nth(TAB_A).click();
  await expect(title(page)).toHaveText(a.name);
  await expect(inviteField(page)).toHaveValue("");
  expect(written).toEqual([]);
});

test("移除成員的對話不帶到另一個任務", async ({ page }) => {
  const { b, annotator } = await twoTasksOn(page, "成員管理");
  const written = recordTaskWrites(page);
  await rowButton(page, "移除", annotator.name, "標記員").click();
  await expect(confirmDialog(page)).toBeVisible();

  // The dialog covers the tab strip, so the other tab is reached by its key.
  await page.keyboard.press(`Alt+${String(TAB_B + 1)}`);

  await expect(title(page)).toHaveText(b.name);
  await expect(page).toHaveURL(detailUrl(b.id, MEMBERS_TAB));
  await expect(confirmDialog(page)).toHaveCount(0);
  // The page can be used: no overlay and no scroll lock is left behind.
  await rowButton(page, "移除", annotator.name, "標記員").click();
  await expect(confirmDialog(page)).toBeVisible();
  await confirmDialog(page).getByRole("button", { name: "取消" }).click();
  await expect(confirmDialog(page)).toHaveCount(0);
  expect(written).toEqual([]);
});

test("沒儲存的設定留在自己的任務", async ({ page }) => {
  const { a, b } = await twoTasksOn(page, "設定");
  const written = recordTaskWrites(page);
  await startEdit(page, "基本資料");
  await nameField(page).fill("改過的名稱");

  await tabs(page).nth(TAB_B).click();

  await expect(title(page)).toHaveText(b.name);
  await expect(editButton(page, "基本資料")).toBeVisible();
  await expect(nameField(page)).toHaveCount(0);
  await expect(sectionCard(page, "基本資料")).toContainText(b.name);
  await expect(page.getByText("改過的名稱")).toHaveCount(0);

  await tabs(page).nth(TAB_A).click();
  await expect(title(page)).toHaveText(a.name);
  await expect(nameField(page)).toHaveValue("改過的名稱");

  await closeTabAt(page, TAB_A);
  await expect(leaveDialog(page)).toBeVisible();
  await leaveDialog(page).getByRole("button", { name: "放棄變更" }).click();
  await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "任務列表", `詳情 ${b.name}`]);
  expect(written).toEqual([]);
});
