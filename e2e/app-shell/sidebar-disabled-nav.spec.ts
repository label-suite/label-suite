/**
 * The sidebar items a missing task role disables, and the clicks the sidebar
 * still blocks (sidebar-task-role-disable tasks 6.1; spec app-shell-sidebar
 * 「缺任務角色時標記作業與資料集分析顯示但停用」, 「停用導覽項在滑鼠移上與鍵盤聚焦時
 * 說明怎樣才能用」, 「較窄的螢幕點停用導覽項顯示說明」, 「停用狀態從下一次操作起才
 * 更新且讀取不到時不擋人」, 「在任一任務是專案負責人時資料集分析可點」, and the
 * two blocked clicks). Real backend and Vite dev server; every journey signs in
 * its own account, and its tasks and memberships are written with
 * shared/tasks.ts.
 *
 * A disabled item is `aria-disabled`, which Playwright will not click, so the
 * clicks on one are forced: the point is that the click does nothing. 07-01-S99
 * and S100 check the sidebar half only: the analysis list does not exist yet
 * (#738), so the journeys check the addresses the click passed through, never
 * where the router ends. 07-01-S13 and S19 reach a clickable item whose role is
 * gone by the click by removing the membership while the page stays put.
 * Waits are web-first assertions or expect.poll.
 */
import type { Locator, Page } from "@playwright/test";

import { createAccount, type TestAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, pathIs, signIn, taskRolesAnswered } from "../shared/fixtures/roles.ts";
import {
  ANNOTATION_LINK,
  DATASET_LINK,
  mainNav,
  signInDrawnClickable,
  taskWith,
} from "../shared/sidebar-roles.ts";
import { openDetail } from "../shared/task-detail-page.ts";
import {
  DATASET_NOTICE,
  DESKTOP,
  LIST_PATH,
  PHONE,
  boxOf,
  listHeading,
  listUrl,
} from "../shared/task-list-page.ts";

const BLOCKED_ANNOTATION = "你目前在任何任務都沒有標記或審核角色，所以還不能進入標記作業。";
const ANNOTATION_HINT =
  "你還沒有參與任何任務。被加入任務擔任標記員、審核員或專案負責人之後，就能使用標記作業。";
const DATASET_HINT = "資料集分析只開放給專案負責人。你成為任一個任務的專案負責人之後，就能使用。";
/** How long "the state did not change" is held after a trigger. */
const HOLD_MS = 2_000;
/** A tapped hint goes away after four seconds (clarification Q3); this allows for the run. */
const TOUCH_HINT_GONE_MS = 8_000;

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

/** A sidebar item by its accessible name: a link, or a disabled `role="link"`. */
function item(page: Page, name: string): Locator {
  return mainNav(page).getByRole("link", { name, exact: true });
}

/** The hint bubble beside a disabled item; hidden from assistive technology. */
function hintBubble(page: Page): Locator {
  return page.locator('[data-slot="tooltip-content"][data-variant="navHint"]');
}

/** The item is drawn disabled: in place, `aria-disabled`, no address to follow. */
async function expectDisabled(page: Page, name: string): Promise<void> {
  const disabled = item(page, name);
  await expect(disabled).toBeVisible();
  await expect(disabled).toHaveAttribute("aria-disabled", "true");
  expect(await disabled.getAttribute("href")).toBeNull();
}

/** The item is an ordinary link to `href`, not disabled. */
async function expectClickable(page: Page, name: string, href: string): Promise<void> {
  const link = item(page, name);
  await expect(link).toHaveAttribute("href", href);
  expect(await link.getAttribute("aria-disabled")).toBeNull();
}

/** Records every main-frame address `page` visits from now on. */
function visitedUrls(page: Page): string[] {
  const visited: string[] = [];
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) visited.push(frame.url());
  });
  return visited;
}

/** The path and query of a visited URL. */
function pathAndQuery(url: string): string {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
}

/** Counts the role summary reads `page` sends from now on. */
function countSummaryReads(page: Page): () => number {
  let reads = 0;
  page.on("request", (request) => {
    if (
      request.method() === "GET" &&
      new URL(request.url()).pathname === "/api/v1/task-role-summary"
    ) {
      reads += 1;
    }
  });
  return () => reads;
}

/** Holds HOLD_MS from now and fails as soon as `check()` reports a change. */
async function expectUnchanged(check: () => Promise<string | null>, what: string): Promise<void> {
  const since = Date.now();
  await expect
    .poll(
      async () => {
        const changed = await check();
        if (changed !== null) return changed;
        return Date.now() - since >= HOLD_MS ? "held" : "waiting";
      },
      { message: `${what} stays as it was`, timeout: HOLD_MS + 5_000, intervals: [100] },
    )
    .toBe("held");
}

/** The window losing and regaining focus, as TanStack Query hears it. */
async function refocusWindow(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(new Event("blur"));
    window.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
}

/** Signs `account` in at `viewport` and waits for the sidebar to have the role summary's answer. */
async function signedIn(
  page: Page,
  account: TestAccount,
  viewport: { width: number; height: number } = DESKTOP,
): Promise<void> {
  await page.setViewportSize(viewport);
  const answered = taskRolesAnswered(page);
  await signIn(page, account);
  await answered;
  await expect(mainNav(page)).toBeVisible();
}

test.describe("drawn disabled", () => {
  test("[07-01-S95] 沒有任務角色時標記作業顯示但停用: in place, no address, and a click changes nothing", async ({
    page,
  }) => {
    await signedIn(page, createAccount({ name: "沒有任務角色" }));
    await expectDisabled(page, "標記作業");
    const visited = visitedUrls(page);

    await item(page, "標記作業").click({ force: true });

    await expectUnchanged(async () => {
      if (visited.length > 0) return `navigated to ${visited.join(", ")}`;
      return (await page.getByText(BLOCKED_ANNOTATION).count()) > 0 ? "blocked notice" : null;
    }, "the dashboard after a click on the disabled item");
    await expect(page).toHaveURL(pathIs(LANDING_PATH));
  });

  test("[07-01-S96] 不是專案負責人時資料集分析顯示但停用: in place, and a click does not lead to the task list", async ({
    page,
  }) => {
    const account = createAccount({ name: "只當標記員" });
    taskWith(account, "annotator");
    await signedIn(page, account);
    await expectDisabled(page, "資料集分析");
    await expectClickable(page, "標記作業", ANNOTATION_LINK);
    const visited = visitedUrls(page);

    await item(page, "資料集分析").click({ force: true });

    await expectUnchanged(async () => {
      if (visited.length > 0) return `navigated to ${visited.join(", ")}`;
      return (await page.getByText(DATASET_NOTICE).count()) > 0 ? "blocked notice" : null;
    }, "the dashboard after a click on the disabled item");
    await expect(page).toHaveURL(pathIs(LANDING_PATH));
  });

  test("[07-01-S102] 系統管理員沒有任務角色時兩項停用: six items, 標記作業 and 資料集分析 disabled, 系統管理 open", async ({
    page,
  }) => {
    await signedIn(page, createAccount({ name: "管理員", role: "super_admin" }));

    const items = mainNav(page).locator(
      ":scope > a, :scope > div > button, :scope > div > a, :scope > [data-nav-disabled]",
    );
    await expect(items).toHaveCount(6);
    await expectDisabled(page, "標記作業");
    await expectDisabled(page, "資料集分析");
    await expect(mainNav(page).locator('[aria-disabled="true"]')).toHaveCount(2);
    const admin = mainNav(page).getByRole("button", { name: "系統管理" });
    await expect(admin).toBeEnabled();
    await admin.click();
    await expect(page.getByRole("link", { name: "角色設定" })).toBeVisible();
  });

  test("專案負責人兩項都可點", async ({ page }) => {
    const account = createAccount({ name: "專案負責人側欄" });
    taskWith(account, "project_leader");
    await signedIn(page, account);

    await expectClickable(page, "資料集分析", DATASET_LINK);
    await expect(mainNav(page).locator('[aria-disabled="true"]')).toHaveCount(0);
  });
});

test.describe("the hint", () => {
  test("[07-01-S97] 滑鼠移上停用項目看到說明: shown on hover, gone when the pointer leaves", async ({
    page,
  }) => {
    const account = createAccount({ name: "滑鼠移上" });
    taskWith(account, "reviewer");
    await signedIn(page, account);
    await expectDisabled(page, "資料集分析");

    await item(page, "資料集分析").hover();

    await expect(hintBubble(page)).toBeVisible();
    await expect(hintBubble(page)).toContainText(DATASET_HINT);
    await page.getByRole("heading", { level: 1, name: "儀表板" }).hover();
    await expect(hintBubble(page)).toHaveCount(0);
  });

  test("[07-01-S98] 鍵盤聚焦停用項目讀得到說明: focusable with a visible ring, named, disabled, described once; Enter and Space do nothing", async ({
    page,
  }) => {
    await signedIn(page, createAccount({ name: "鍵盤聚焦" }));
    await expectDisabled(page, "標記作業");
    const visited = visitedUrls(page);

    await item(page, "任務管理").focus();
    await page.keyboard.press("Tab");

    const focused = page.locator(":focus");
    await expect(focused).toHaveAccessibleName("標記作業");
    await expect(focused).toHaveAttribute("aria-disabled", "true");
    await expect(focused).toHaveAccessibleDescription(ANNOTATION_HINT);
    const ring = await focused.evaluate((element) => ({
      visible: element.matches(":focus-visible"),
      shadow: getComputedStyle(element).boxShadow,
    }));
    expect(ring.visible).toBe(true);
    expect(ring.shadow, "the focus ring is drawn").not.toBe("none");
    // The bubble shows the same sentence but is hidden from assistive technology: read once.
    await expect(hintBubble(page)).toBeVisible();
    await expect(hintBubble(page)).toHaveAttribute("aria-hidden", "true");
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    // The sentence is in the tree once: the visually hidden copy the item's description points
    // at. The bubble's copy is aria-hidden and not in the tree at all.
    const tree = await page.locator("body").ariaSnapshot();
    expect(tree.split(ANNOTATION_HINT).length - 1, "the hint in the accessibility tree").toBe(1);
    await test.info().attach("disabled-item-aria", {
      body: `${await focused.ariaSnapshot()}\ndescription: ${ANNOTATION_HINT}`,
      contentType: "text/plain",
    });

    await page.keyboard.press("Enter");
    await page.keyboard.press("Space");

    await expectUnchanged(
      () => Promise.resolve(visited.length > 0 ? `navigated to ${visited.join(", ")}` : null),
      "the address after Enter and Space",
    );
    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    await expect(focused).toHaveAccessibleName("標記作業");
  });

  test("[07-01-S103] 較窄的螢幕點停用項目看到說明: at 390 a tap shows the hint above the item, inside the window, for four seconds", async ({
    page,
  }) => {
    const account = createAccount({ name: "窄螢幕點停用" });
    taskWith(account, "reviewer");
    await signedIn(page, account, PHONE);
    await expectDisabled(page, "資料集分析");
    const visited = visitedUrls(page);

    await item(page, "資料集分析").click({ force: true });

    const bubble = hintBubble(page);
    await expect(bubble).toBeVisible();
    await expect(bubble).toContainText(DATASET_HINT);
    const bubbleBox = await boxOf(bubble);
    const itemBox = await boxOf(item(page, "資料集分析"));
    expect(bubbleBox.y + bubbleBox.height, "the hint sits above the item").toBeLessThanOrEqual(
      itemBox.y,
    );
    expect(bubbleBox.x).toBeGreaterThanOrEqual(0);
    expect(bubbleBox.x + bubbleBox.width).toBeLessThanOrEqual(PHONE.width);
    await expect(bubble).toHaveCount(0, { timeout: TOUCH_HINT_GONE_MS });
    expect(visited).toEqual([]);
    await expect(page).toHaveURL(pathIs(LANDING_PATH));
  });

  test("較窄的螢幕點別處收起說明: a tap elsewhere or Esc hides the hint at once", async ({
    page,
  }) => {
    const account = createAccount({ name: "窄螢幕點別處" });
    taskWith(account, "reviewer");
    await signedIn(page, account, PHONE);

    await item(page, "資料集分析").click({ force: true });
    await expect(hintBubble(page)).toBeVisible();
    await page.getByRole("heading", { level: 1, name: "儀表板" }).click();
    await expect(hintBubble(page)).toHaveCount(0, { timeout: 1_000 });

    await item(page, "資料集分析").click({ force: true });
    await expect(hintBubble(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(hintBubble(page)).toHaveCount(0, { timeout: 1_000 });
    await expect(page).toHaveURL(pathIs(LANDING_PATH));
  });
});

test.describe("updated from the next page change", () => {
  test("[07-01-S101] 任務角色改變時停用狀態不立刻變: refocusing keeps 資料集分析 disabled; the next page change opens it", async ({
    page,
  }) => {
    const account = createAccount({ name: "剛成為負責人" });
    taskWith(account, "reviewer");
    await signedIn(page, account);
    await expectDisabled(page, "資料集分析");
    const reads = countSummaryReads(page);

    // Made a project lead while staying on the dashboard.
    taskWith(account, "project_leader");
    await refocusWindow(page);

    await expectUnchanged(async () => {
      if (reads() > 0) return `the role summary was read ${String(reads())} times`;
      return (await item(page, "資料集分析").getAttribute("aria-disabled")) === "true"
        ? null
        : "資料集分析 is no longer disabled";
    }, "資料集分析 after the window regains focus");

    await item(page, "任務管理").click();
    await expect(page).toHaveURL(listUrl());
    await expectClickable(page, "資料集分析", DATASET_LINK);
  });
});

test.describe("leading any task opens 資料集分析 (the sidebar half; the analysis list is #738's)", () => {
  test("[07-01-S99] 在別的任務是專案負責人時資料集分析可以點（側欄半段）: reviewing the current task, it passes through the analysis list, never the task list", async ({
    page,
  }) => {
    const account = createAccount({ name: "審核員兼負責人" });
    const reviewed = taskWith(account, "reviewer");
    taskWith(account, "project_leader");
    await signedIn(page, account);
    await openDetail(page, reviewed.id, reviewed.name);
    await expectClickable(page, "資料集分析", DATASET_LINK);
    const visited = visitedUrls(page);

    await item(page, "資料集分析").click();

    await expect.poll(() => visited.map(pathAndQuery)).toContain(DATASET_LINK);
    expect(visited.map(pathAndQuery)).not.toContain(LIST_PATH);
    await expect(page.getByText(DATASET_NOTICE)).toHaveCount(0);
  });

  test("[07-01-S100] 專案負責人進得去資料集分析（側欄半段）: leading the current task, it passes through the analysis list, never the task list", async ({
    page,
  }) => {
    const account = createAccount({ name: "目前任務負責人" });
    const led = taskWith(account, "project_leader");
    await signedIn(page, account);
    await openDetail(page, led.id, led.name);
    const visited = visitedUrls(page);

    await item(page, "資料集分析").click();

    await expect.poll(() => visited.map(pathAndQuery)).toContain(DATASET_LINK);
    expect(visited.map(pathAndQuery)).not.toContain(LIST_PATH);
    await expect(page.getByText(DATASET_NOTICE)).toHaveCount(0);
  });
});

test.describe("drawn clickable, the role gone by the click", () => {
  test("[07-01-S13] 沒有任務角色時點擊標記作業: back on the dashboard, the explanation once between the header and the layout, gone after a reload", async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await signInDrawnClickable(page, "annotator");
    const link = item(page, "標記作業");
    await expect(link).toHaveAttribute("href", ANNOTATION_LINK);
    expect(await link.getAttribute("href")).not.toMatch(/task_type|task_id|taskId/);
    const visited = visitedUrls(page);

    await link.click();

    const alert = page.getByRole("alert").filter({ hasText: BLOCKED_ANNOTATION });
    await expect(alert).toHaveCount(1);
    await expect(alert).toHaveText(BLOCKED_ANNOTATION);
    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    expect(new URL(page.url()).search).toBe("");
    expect(visited.map(pathAndQuery)).not.toContain(ANNOTATION_LINK);
    // After the header (title and subtitle), before the layout (dashboard-shell Q4).
    const layout = page.getByRole("region", { name: "開始你的第一個工作流程" });
    await expect(layout).toBeVisible();
    const header = await boxOf(page.getByRole("region", { name: "儀表板", exact: true }));
    const notice = await boxOf(alert);
    expect(notice.y).toBeGreaterThanOrEqual(header.y + header.height);
    expect(notice.y + notice.height).toBeLessThanOrEqual((await boxOf(layout)).y);

    await page.reload();
    await expect(layout).toBeVisible();
    await expect(page.getByText(BLOCKED_ANNOTATION)).toHaveCount(0);
  });

  test("[07-01-S19] 沒有任務角色時點擊資料集分析: on the task list, the explanation once between the header and the toolbar, gone after a reload", async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await signInDrawnClickable(page, "project_leader");
    const visited = visitedUrls(page);

    await item(page, "資料集分析").click();

    await expect(page).toHaveURL(listUrl());
    const notice = page.getByRole("alert").filter({ hasText: DATASET_NOTICE });
    await expect(notice).toHaveCount(1);
    expect(visited.map(pathAndQuery)).not.toContain(DATASET_LINK);
    const heading = await boxOf(listHeading(page));
    const box = await boxOf(notice);
    const toolbar = await boxOf(page.getByRole("search", { name: "任務搜尋與篩選" }));
    expect(box.y).toBeGreaterThan(heading.y + heading.height);
    expect(box.y + box.height).toBeLessThanOrEqual(toolbar.y);

    await page.reload();
    await expect(listHeading(page)).toBeVisible();
    await expect(page.getByText(DATASET_NOTICE)).toHaveCount(0);
  });
});
