/**
 * The task list in a real browser against the real backend and Vite dev server
 * (spec task-list; task-list tasks 8.2; design decision 13). Every journey
 * creates its own accounts and tasks (shared/accounts.ts, shared/tasks.ts),
 * signs in through the real sign-in page, and names its tasks with a random
 * tag, so journeys stay independent when Playwright runs them in parallel. No
 * journey here writes the permission matrix: those that close a cell live in
 * task-list-matrix.spec.ts, which runs after every other journey. page.route
 * only drives screen states (an empty list, a failed read); whether a person
 * may see a task is the backend integration tests' business.
 */
import type { Page } from "@playwright/test";

import type { TestAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { pathIs, signIn, taskRolesAnswered } from "../shared/fixtures/roles.ts";
import {
  DATASET_NOTICE,
  DESKTOP,
  LIST_PATH,
  PHONE,
  boxOf,
  expectAboveBottomNav,
  expectNoOverlap,
  expectNoSideScroll,
  listHeading,
  listUrl,
  admin,
  member,
  openList,
  rowOf,
  table,
  toast,
} from "../shared/task-list-page.ts";
import { createTask, createTasks, journeyTag, showTask, type TestTask } from "../shared/tasks.ts";

// route.fetch interceptors must finish before the page closes.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

/** A task the account leads, so it may delete it and open its details. */
function ledTask(account: TestAccount, name: string, outputs?: readonly string[]): TestTask {
  return createTask({
    creator: account,
    name,
    ...(outputs === undefined ? {} : { outputs }),
    members: [{ account, role: "project_leader" }],
  });
}

/** The pagination summary line. */
function summary(page: Page) {
  return page.getByRole("navigation", { name: "分頁" }).getByText(/^共 \d+ 筆/);
}

test.describe("who sees which tasks", () => {
  test("[03-01-S01] 平台成員只看到自己參與的任務 (the screen half)", async ({ page }) => {
    const tag = journeyTag();
    const a = member();
    const other = member("另一位成員");
    createTask({ creator: a, name: `T1 ${tag}`, members: [{ account: a, role: "annotator" }] });
    createTask({ creator: a, name: `T2 ${tag}`, members: [{ account: a, role: "reviewer" }] });
    createTask({
      creator: other,
      name: `T3 ${tag}`,
      members: [{ account: other, role: "annotator" }],
    });
    createTask({ creator: other, name: `T4 ${tag}` });
    await signIn(page, a);

    await openList(page);

    await expect(rowOf(page, `T1 ${tag}`)).toBeVisible();
    await expect(rowOf(page, `T2 ${tag}`)).toBeVisible();
    await expect(summary(page)).toHaveText("共 2 筆 · 第 1 / 1 頁");
    await expect(page.getByText(`T3 ${tag}`)).toHaveCount(0);
    await expect(page.getByText(`T4 ${tag}`)).toHaveCount(0);
  });

  test("[03-01-S02] 系統管理員看到所有任務 (the screen half)", async ({ page }) => {
    const tag = journeyTag();
    const boss = admin();
    const owner = member();
    for (const n of ["T1", "T2", "T3"]) createTask({ creator: owner, name: `${n} ${tag}` });
    createTask({ creator: owner, name: `T4 ${tag}`, archived: true });
    await signIn(page, boss);

    await openList(page, `?keyword=${tag}`);

    for (const n of ["T1", "T2", "T3"]) await expect(rowOf(page, `${n} ${tag}`)).toBeVisible();
    await expect(page.getByText(`T4 ${tag}`)).toHaveCount(0);
    await expect(summary(page)).toHaveText("共 3 筆 · 第 1 / 1 頁");
  });

  test("[03-01-S03] 系統管理員沒有檢視切換", async ({ page }) => {
    const boss = admin();
    createTask({ creator: boss, name: `管理員的任務 ${journeyTag()}` });
    await signIn(page, boss);

    await openList(page);

    const panel = page.getByRole("tabpanel");
    await expect(panel.getByText(/我的任務|全平台任務|My tasks|All tasks/)).toHaveCount(0);
    // The toolbar holds the three filters, the search box and New Task, nothing that switches scope.
    await expect(panel.getByRole("combobox")).toHaveCount(4);
    await expect(panel.getByRole("radio")).toHaveCount(0);
    await expect(panel.getByRole("switch")).toHaveCount(0);
    await expect(panel.getByRole("tablist")).toHaveCount(0);
  });

  test("[03-01-S07] 網址帶範圍參數不改變範圍 (the screen half)", async ({ page }) => {
    const tag = journeyTag();
    const a = member();
    const b = member("B 成員");
    createTask({ creator: a, name: `T1 ${tag}`, members: [{ account: a, role: "annotator" }] });
    createTask({ creator: a, name: `T2 ${tag}`, members: [{ account: a, role: "annotator" }] });
    createTask({ creator: b, name: `TB ${tag}`, members: [{ account: b, role: "annotator" }] });
    await signIn(page, a);

    await openList(page, `?user=${b.id}&scope=all`);

    await expect(rowOf(page, `T1 ${tag}`)).toBeVisible();
    await expect(rowOf(page, `T2 ${tag}`)).toBeVisible();
    await expect(page.getByText(`TB ${tag}`)).toHaveCount(0);
    await expect(summary(page)).toHaveText("共 2 筆 · 第 1 / 1 頁");
    await expect(page).toHaveURL(listUrl(`?user=${b.id}&scope=all`));
  });

  test("[03-01-S68] 這一頁看不到標記結果 (the screen half)", async ({ page }) => {
    const a = member();
    const name = `標記員的任務 ${journeyTag()}`;
    createTask({ creator: a, name, members: [{ account: a, role: "annotator" }] });
    await signIn(page, a);
    const answered = page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/api/v1/tasks",
    );

    await openList(page);

    const body = await (await answered).text();
    for (const marker of ["answer", "groundTruth", "isTestItem", 'annotation"']) {
      expect(body).not.toContain(marker);
    }
    await expect(rowOf(page, name)).toBeVisible();
    const text = await page.getByRole("tabpanel").innerText();
    expect(text).not.toMatch(/標準答案|標記結果|answer|ground truth/i);
    // Each row is only the task: name, output types, stage, status, date and actions.
    await expect(rowOf(page, name).getByRole("cell")).toHaveCount(6);
  });
});

test.describe("tags, notices and phones", () => {
  test("[03-01-S38] 標籤在窄欄位換行", async ({ page }) => {
    const a = member();
    const name = `三種輸出 ${journeyTag()}`;
    ledTask(a, name, ["relation_identification", "entity_recognition", "sequence_tagging"]);
    await page.setViewportSize(PHONE);
    await signIn(page, a);

    await openList(page);

    const tags = rowOf(page, name).getByRole("listitem");
    await expect(tags).toHaveCount(3);
    const boxes = await Promise.all([0, 1, 2].map((n) => boxOf(tags.nth(n))));
    // They wrap inside the one cell: not all on one line.
    expect(new Set(boxes.map((box) => Math.round(box.y))).size).toBeGreaterThan(1);
    for (const n of [0, 1, 2]) {
      const fits = await tags
        .nth(n)
        .locator("[data-slot='badge']")
        .evaluate((badge) => badge.scrollWidth <= badge.clientWidth);
      expect(fits, "the tag's text is not cut").toBe(true);
    }
    await expectNoOverlap([0, 1, 2].map((n) => tags.nth(n)));
    await expectNoSideScroll(page);
  });

  test("桌機的通知位置", async ({ page }) => {
    const a = member();
    const name = `要刪的草稿 ${journeyTag()}`;
    ledTask(a, name);
    await page.setViewportSize(DESKTOP);
    await signIn(page, a);
    await openList(page);

    await rowOf(page, name).getByRole("button", { name: "刪除" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "刪除" }).click();

    const notice = toast(page).filter({ hasText: "任務已移至封存" });
    await expect(notice).toBeVisible();
    // The toast slides in; measure once it has settled.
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
  });

  test("窄螢幕上出現通知", async ({ page }) => {
    const a = member();
    const name = `看不了的任務 ${journeyTag()}`;
    createTask({ creator: a, name, members: [{ account: a, role: "annotator" }] });
    await page.setViewportSize(PHONE);
    await signIn(page, a);
    await openList(page);

    await rowOf(page, name).getByRole("link", { name }).click();

    const notice = toast(page).filter({ hasText: "無權限檢視任務詳情" });
    await expect(notice).toBeVisible();
    await expect(page).toHaveURL(listUrl());
    const box = await boxOf(notice);
    const nav = await boxOf(page.getByRole("navigation", { name: "主導覽" }));
    expect(box.y + box.height).toBeLessThanOrEqual(nav.y);
  });

  test("手機能完整操作 (the list end of 03-01-S67)", async ({ page }) => {
    const a = member();
    const tag = journeyTag();
    createTasks({
      creator: a,
      name: `手機任務 ${tag}`,
      count: 25,
      members: [{ account: a, role: "project_leader" }],
    });
    await page.setViewportSize(PHONE);
    await signIn(page, a);
    await openList(page);
    const panel = page.getByRole("tabpanel");
    const search = panel.getByRole("searchbox", { name: "搜尋任務名稱、輸出類型、標記階段與狀態" });

    await search.fill(tag);
    await expect(page).toHaveURL(listUrl(`?keyword=${tag}`));
    for (const [name, value] of [
      ["依輸出類型篩選", "single_label"],
      ["依標記階段篩選", ""],
      ["依狀態篩選", "draft"],
    ] as const) {
      await panel.getByRole("combobox", { name }).selectOption(value);
    }
    await expect(summary(page)).toHaveText("共 25 筆 · 第 1 / 2 頁");
    await panel.getByRole("button", { name: "下一頁" }).click();
    await expect(summary(page)).toHaveText("共 25 筆 · 第 2 / 2 頁");

    const controls = [
      search,
      panel.getByRole("combobox", { name: "依輸出類型篩選" }),
      panel.getByRole("combobox", { name: "依標記階段篩選" }),
      panel.getByRole("combobox", { name: "依狀態篩選" }),
      panel.getByRole("link", { name: "新增任務" }),
    ];
    for (const control of controls) await expectAboveBottomNav(page, control);
    await expectAboveBottomNav(page, page.getByRole("navigation", { name: "分頁" }));
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    await expectNoOverlap(controls);
    await expectNoSideScroll(page);

    await rowOf(page, `手機任務 ${tag} 05`).getByRole("cell").nth(3).click();

    const notice = toast(page).filter({ hasText: "前往任務詳情…" });
    await expect(notice).toBeVisible();
    const box = await boxOf(notice);
    const nav = await boxOf(page.getByRole("navigation", { name: "主導覽" }));
    expect(box.y + box.height).toBeLessThanOrEqual(nav.y);
  });

  test("點新增任務 (the list end of 03-01-S54)", async ({ page }) => {
    const a = member();
    await page.setViewportSize(PHONE);
    await signIn(page, a);
    await openList(page);
    const reached: string[] = [];
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) reached.push(new URL(frame.url()).pathname);
    });

    const create = page.getByRole("tabpanel").getByRole("link", { name: "新增任務" });
    await expect(create).toHaveAttribute("href", "/task-management/task-new");
    await create.click();

    // The New Task page itself is checked in task-new.spec.ts (03-01-S54).
    await expect.poll(() => reached).toContain("/task-management/task-new");
  });
});

test.describe("handed over from the shell and the dashboard", () => {
  test("[07-01-S19] 沒有任務角色時點擊資料集分析", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const answered = taskRolesAnswered(page);
    await signIn(page, member());
    await answered;

    await page
      .getByRole("navigation", { name: "主導覽" })
      .getByRole("link", { name: "資料集分析" })
      .click();

    await expect(page).toHaveURL(listUrl());
    const notice = page.getByRole("alert").filter({ hasText: DATASET_NOTICE });
    await expect(notice).toHaveCount(1);
    const heading = await boxOf(listHeading(page));
    const box = await boxOf(notice);
    const toolbar = await boxOf(page.getByRole("search", { name: "任務搜尋與篩選" }));
    expect(box.y).toBeGreaterThan(heading.y + heading.height);
    expect(box.y + box.height).toBeLessThanOrEqual(toolbar.y);

    await page.reload();
    await expect(listHeading(page)).toBeVisible();
    await expect(page.getByText(DATASET_NOTICE)).toHaveCount(0);
  });

  test("[07-01-S28] 換頁後語言保持", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page, member());
    await page.getByRole("banner").getByTestId("lang-toggle").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dashboard");

    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Task Management" })
      .click();

    await expect(listHeading(page, "Task List")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
    await expect(page).toHaveTitle("Label Suite — Task List");
  });

  test("[07-01-S58] 換頁後收合狀態保持", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signIn(page, member());
    await page.getByRole("button", { name: "收合側欄" }).click();
    await expect(page.getByRole("button", { name: "展開側欄" })).toBeVisible();

    await page
      .getByRole("navigation", { name: "主導覽" })
      .getByRole("link", { name: "任務管理" })
      .click();

    await expect(listHeading(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "展開側欄" })).toBeVisible();
  });

  test("卡 A 實際到達任務列表", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page, member());

    await page.getByRole("link", { name: "開始建立任務" }).click();

    await expect(page).toHaveURL(listUrl());
    await expect(listHeading(page)).toBeVisible();
    await expect(table(page)).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(
      page.getByTestId("workspace-tab-bar").getByRole("tab", { name: "任務列表", selected: true }),
    ).toBeVisible();
  });
});

test.describe("a delete that really goes out", () => {
  test("archives the draft the leader deletes and returns focus to New Task", async ({ page }) => {
    const a = member();
    const task = ledTask(a, `封存旅程 ${journeyTag()}`);
    await page.setViewportSize(DESKTOP);
    await signIn(page, a);
    await openList(page);

    await rowOf(page, task.name).getByRole("button", { name: "刪除" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByRole("button", { name: "取消" })).toBeFocused();
    await dialog.getByRole("button", { name: "刪除" }).click();

    await expect(rowOf(page, task.name)).toHaveCount(0);
    await expect(page.getByRole("tabpanel").getByRole("link", { name: "新增任務" })).toBeFocused();
    expect(showTask(task.id)).toEqual(expect.objectContaining({ archived: true, status: "draft" }));
    await expect(page).toHaveURL(pathIs(LIST_PATH));
  });
});
