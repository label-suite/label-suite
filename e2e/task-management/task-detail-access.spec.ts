/**
 * Getting into the task detail and being kept out of it, in a real browser
 * against the real backend (task-detail-overview tasks 6.3; design D11): the
 * 403 that sends a direct visit back to the task list, the denied panel on a
 * page already open, the not-found screen for a missing, archived or
 * unreachable task, and the whole-page retry. It is also where #721's two
 * screens are first reached from a real page.
 *
 * Memberships are changed while a page is open through shared/task_db.py
 * (`setTaskMember`). Three journeys narrow the permission matrix for a whole
 * role (06-02-S44, 06-02-S81, 07-03-S09), so this file runs in the
 * matrix-exclusive project (playwright.config.ts), one journey after
 * another, after every other journey; every journey puts the cells back.
 * page.route only fails one read, to reach the whole-page error; whether a
 * person may read a task is the backend integration tests' business.
 */
import type { Browser, Page } from "@playwright/test";

import type { TestAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, pathIs, signIn, signedInDevice } from "../shared/fixtures/roles.ts";
import {
  ALL_TABS,
  BACK_TO_LIST,
  DENIED_NOTICE,
  DENIED_TITLE,
  FALLBACK_TITLE,
  NOT_FOUND_TITLE,
  PAGE_ERROR_DESCRIPTION,
  PAGE_ERROR_TITLE,
  breadcrumb,
  detailHref,
  detailTab,
  detailUrl,
  failReads,
  header,
  markDocument,
  openDetail,
  overview,
  sameDocument,
  tabNames,
  tabRow,
  title,
} from "../shared/task-detail-page.ts";
import {
  DESKTOP,
  VIEW_NOTICE,
  activeIndex,
  admin,
  listHeading,
  listUrl,
  member,
  tabTitles,
  toast,
} from "../shared/task-list-page.ts";
import {
  createTask,
  journeyTag,
  restoreCell,
  setCellOnRoleSettings,
  setTaskCell,
  setTaskMember,
  type TaskRole,
  type TestTask,
} from "../shared/tasks.ts";

test.describe.configure({ mode: "serial", timeout: 120_000 });

const DETAIL_KEY = "task.detail.view";
const LIST_KEY = "task.list.view";
const MEMBER_LIST_CELL = "平台成員 × 檢視任務列表";
const MISSING_ID = "7f3c2a9e-0000-4c8e-9a62-0d4e1b7f3a55";

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
  // Whatever happened, the next journey (and every later run) starts with the matrix as shipped.
  setTaskCell("project_leader", DETAIL_KEY, true);
  setTaskCell("annotator", DETAIL_KEY, false);
  restoreCell("user", LIST_KEY);
});

/** A member and one task they hold `roles` in, signed in on a desktop. */
async function signedInWith(
  page: Page,
  roles: readonly TaskRole[],
  options: { archived?: boolean } = {},
): Promise<{ account: TestAccount; task: TestTask }> {
  const account = member("進入任務詳情旅程");
  const task = createTask({
    creator: account,
    name: `客服對話意圖標記 ${journeyTag()}`,
    ...(options.archived === true ? { archived: true } : {}),
    members: roles.map((role) => ({ account, role })),
  });
  await page.setViewportSize(DESKTOP);
  await signIn(page, account);
  return { account, task };
}

/** Closes (or opens) a system-role `cell` through the role settings page of a separate administrator device. */
async function setCell(browser: Browser, cell: string, allowed: boolean): Promise<void> {
  const { context, page } = await signedInDevice(browser, admin("矩陣管理員"), {
    viewport: { width: 1470, height: 900 },
  });
  await setCellOnRoleSettings(page, cell, allowed);
  await context.close();
}

/**
 * Records, from the next document on, whether `name` ever appears on the page
 * while the address is the task detail's.
 */
async function watchForName(page: Page, name: string): Promise<void> {
  await page.addInitScript((text) => {
    const seen = { hit: false };
    Object.assign(window, { __nameOnDetail: seen });
    new MutationObserver(() => {
      if (
        window.location.pathname.endsWith("/task-detail") &&
        (document.body?.textContent ?? "").includes(text)
      ) {
        seen.hit = true;
      }
    }).observe(document, { subtree: true, childList: true, characterData: true });
  }, name);
}

/** Whether the name watched by {@link watchForName} appeared on the task detail. */
async function nameAppeared(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const seen: unknown = Reflect.get(window, "__nameOnDetail");
    return typeof seen === "object" && seen !== null && Reflect.get(seen, "hit") === true;
  });
}

/** Expects the task list with the one-time denial notice, and no task detail tab. */
async function expectSentToList(page: Page): Promise<void> {
  await expect(page).toHaveURL(listUrl());
  await expect(listHeading(page)).toBeVisible();
  await expect(toast(page).filter({ hasText: DENIED_NOTICE })).toHaveCount(1);
  await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "任務列表"]);
  await expect.poll(() => activeIndex(page)).toBe(1);
}

/** Expects the page's fallback header: 「任務詳情」, no tab row or stage, the breadcrumb root only. */
async function expectFallbackHeader(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(title(page)).toHaveText(FALLBACK_TITLE);
  await expect(tabRow(page)).toHaveCount(0);
  await expect(header(page).getByText(/草稿|試標階段|正式標記中|已完成/)).toHaveCount(0);
  await expect(breadcrumb(page)).toHaveText("任務管理");
}

/** Expects the not-found screen naming `taskId`, under the fallback header. */
async function expectNotFound(page: Page, taskId: string): Promise<void> {
  await expect(page.getByRole("heading", { level: 2, name: NOT_FOUND_TITLE })).toBeVisible();
  await expect(
    page.getByText(`任務編號 ${taskId} 不存在，請確認網址或回到任務列表重新選擇任務。`),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: BACK_TO_LIST })).toHaveCount(1);
  await expect(page.getByRole("link", { name: BACK_TO_LIST })).toHaveAttribute(
    "href",
    "/task-management/task-list",
  );
  await expectFallbackHeader(page);
}

/** Expects the denied panel naming `taskId`, under the fallback header. */
async function expectDenied(page: Page, taskId: string): Promise<void> {
  await expect(page.getByRole("heading", { level: 2, name: DENIED_TITLE })).toBeVisible();
  await expect(
    page.getByText(`你目前無權限檢視任務編號 ${taskId}，請回到任務列表或聯絡管理員。`),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: BACK_TO_LIST })).toHaveCount(1);
  await expect(page.getByRole("link", { name: BACK_TO_LIST })).toHaveAttribute(
    "href",
    "/task-management/task-list",
  );
  await expectFallbackHeader(page);
}

test.describe("a direct visit without the cell goes back to the task list", () => {
  test("[03-03-S05][03-01-S53] 標記員被帶回任務列表 with the notice once; a reload shows it no more", async ({
    page,
  }) => {
    const { task } = await signedInWith(page, ["annotator"]);
    await watchForName(page, task.name);

    await page.goto(detailHref(task.id));

    await expectSentToList(page);
    expect(await nameAppeared(page)).toBe(false);
    await page.reload();
    await expect(listHeading(page)).toBeVisible();
    await expect(page.getByText(DENIED_NOTICE)).toHaveCount(0);
    await expect(page).toHaveURL(listUrl());
  });

  test("[06-02-S81] 存檔被改壞時授權仍把上限外的格當關: the annotator is sent back as when the cell is off", async ({
    page,
  }) => {
    const { task } = await signedInWith(page, ["annotator"]);
    setTaskCell("annotator", DETAIL_KEY, true);

    await page.goto(detailHref(task.id));

    await expectSentToList(page);
    await expect(tabRow(page)).toHaveCount(0);
  });

  test("[07-03-S09] 返回之後仍被擋下: the task list judges again and sends the annotator to the dashboard", async ({
    page,
    browser,
  }) => {
    const { task } = await signedInWith(page, ["annotator"]);
    await setCell(browser, MEMBER_LIST_CELL, false);

    await page.goto(detailHref(task.id));

    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    await expect(page.getByRole("alert").filter({ hasText: VIEW_NOTICE })).toHaveCount(1);
    await expect(page.getByText(task.name)).toHaveCount(0);
    await expect(tabRow(page)).toHaveCount(0);
    await expect(page.getByRole("table", { name: "任務列表" })).toHaveCount(0);
    expect(await tabTitles(page)).toEqual(["儀表板"]);
  });
});

test.describe("not found", () => {
  test("[03-03-S14][03-03-S349] 任務不存在時標頭不顯示名稱", async ({ page }) => {
    await signedInWith(page, ["project_leader"]);

    await page.goto(detailHref(MISSING_ID));

    await expectNotFound(page, MISSING_ID);
    await expect(breadcrumb(page).getByText(MISSING_ID)).toHaveCount(0);
  });

  test("[03-03-S06] 沒有任務角色的系統管理員進不來: the same screen as a task that does not exist", async ({
    page,
  }) => {
    const owner = member("任務負責人");
    const task = createTask({
      creator: owner,
      name: `管理員看不到 ${journeyTag()}`,
      members: [{ account: owner, role: "project_leader" }],
    });
    await page.setViewportSize(DESKTOP);
    await signIn(page, admin("沒有任務角色的管理員"));

    await page.goto(detailHref(task.id));
    await expectNotFound(page, task.id);
    await expect(page.getByText(task.name)).toHaveCount(0);
    const unreachable = await page.getByRole("tabpanel").first().innerText();

    await page.goto(detailHref(MISSING_ID));
    await expectNotFound(page, MISSING_ID);
    const missing = await page.getByRole("tabpanel").first().innerText();
    expect(unreachable.replaceAll(task.id, "<id>")).toBe(missing.replaceAll(MISSING_ID, "<id>"));
  });

  test("[06-02-S42] 授權要過資源條件: leading task A does not open task B", async ({ page }) => {
    const { account, task: led } = await signedInWith(page, ["project_leader"]);
    const other = createTask({
      creator: account,
      name: `別人的任務 ${journeyTag()}`,
      members: [{ account: member("任務 B 的負責人"), role: "project_leader" }],
    });

    await openDetail(page, led.id, led.name);
    await page.goto(detailHref(other.id));

    await expectNotFound(page, other.id);
    await expect(page.getByText(other.name)).toHaveCount(0);
  });

  test("[03-01-S64] 用舊連結打開已封存的任務; 重送拿回已封存的任務時顯示找不到 (the arrival end)", async ({
    page,
  }) => {
    // A replay within 24 hours answers the original taskId and New Task goes to
    // the same taskDetailHref (#762's test_task_create_replay.py and
    // task-new-page.test.tsx); what is left is arriving on an archived task.
    const { task } = await signedInWith(page, ["project_leader"], { archived: true });

    await page.goto(detailHref(task.id));

    await expectNotFound(page, task.id);
    await expect(page).toHaveURL(detailUrl(task.id));
    await expect(page.getByText(task.name)).toHaveCount(0);
  });

  test("網址沒有指定任務: the not-found screen without an id and no read", async ({ page }) => {
    await signedInWith(page, ["project_leader"]);
    const reads: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/v1/tasks/")) reads.push(request.url());
    });

    await page.goto("/task-management/task-detail");

    await expect(page.getByRole("heading", { level: 2, name: NOT_FOUND_TITLE })).toBeVisible();
    await expect(
      page.getByText("網址沒有指定任務，請回到任務列表重新選擇任務。", { exact: true }),
    ).toBeVisible();
    await expectFallbackHeader(page);
    expect(reads).toEqual([]);
  });
});

test.describe("losing access on an open page", () => {
  test("[03-03-S07][03-03-S349] 權限被撤銷時留在本頁: the denied panel names the task and links back", async ({
    page,
  }) => {
    const { account, task } = await signedInWith(page, ["reviewer"]);
    await openDetail(page, task.id, task.name);
    setTaskMember(task.id, account, { role: "annotator", status: "active" });

    await detailTab(page, "設定").click();

    await expectDenied(page, task.id);
    await expect(page).toHaveURL(detailUrl(task.id, "&tab=settings"));
    // The workspace tab keeps the name it recorded; the page itself no longer shows it.
    await expect(page.getByRole("tabpanel").first().getByText(task.name)).toHaveCount(0);
  });

  test("已停用的成員切分頁時看到找不到", async ({ page }) => {
    const { account, task } = await signedInWith(page, ["project_leader"]);
    await openDetail(page, task.id, task.name);
    setTaskMember(task.id, account, { role: "project_leader", status: "disabled" });

    await detailTab(page, "標記進度").click();

    await expectNotFound(page, task.id);
  });

  test("整個被移出的人看到找不到 when switching to the work log", async ({ page }) => {
    const { account, task } = await signedInWith(page, ["project_leader"]);
    await openDetail(page, task.id, task.name);
    setTaskMember(task.id, account, { role: "project_leader", status: "removed" });

    await detailTab(page, "工時紀錄").click();

    await expectNotFound(page, task.id);
    await expect(page.getByRole("heading", { level: 2, name: DENIED_TITLE })).toHaveCount(0);
  });

  test("[03-03-S54] 專案負責人被移出後重新整理: not found, and the tab stays", async ({ page }) => {
    const { account, task } = await signedInWith(page, ["project_leader"]);
    await openDetail(page, task.id, task.name);
    const before = await tabTitles(page);
    setTaskMember(task.id, account, { drop: true });

    await page.reload();

    await expectNotFound(page, task.id);
    await expect(page).toHaveURL(detailUrl(task.id));
    await expect.poll(() => tabTitles(page)).toHaveLength(before.length);
    await expect.poll(() => activeIndex(page)).toBe(before.length - 1);
  });
});

test.describe("permissions taken as a union, and the page error", () => {
  test("[06-02-S44] 任務頁面取聯集: the reviewer's cell lets in a leader whose own cell is off", async ({
    page,
  }) => {
    const { task } = await signedInWith(page, ["project_leader", "reviewer"]);
    setTaskCell("project_leader", DETAIL_KEY, false);

    await openDetail(page, task.id, task.name);

    expect(await tabNames(page)).toEqual([...ALL_TABS]);
    await expect(overview(page)).toBeVisible();
  });

  test("整頁載入失敗顯示重試, and 重試 draws the overview without a reload", async ({ page }) => {
    const { task } = await signedInWith(page, ["project_leader"]);
    const recover = await failReads(page, task.id);

    await page.goto(detailHref(task.id));

    await expect(page.getByText(PAGE_ERROR_TITLE, { exact: true })).toBeVisible();
    await expect(page.getByText(PAGE_ERROR_DESCRIPTION, { exact: true })).toBeVisible();
    await expectFallbackHeader(page);
    await markDocument(page);
    recover();

    await page.getByRole("button", { name: "重試" }).click();

    await expect(title(page)).toHaveText(task.name);
    await expect(overview(page)).toBeVisible();
    await expect(page.getByText(PAGE_ERROR_TITLE)).toHaveCount(0);
    expect(await sameDocument(page)).toBe(true);
  });
});
