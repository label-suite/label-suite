/**
 * The task detail page in a real browser against the real backend and Vite dev
 * server (task-detail-overview tasks 6.2; design D11, D12): entering, the
 * header, the six tabs, the address, the overview, loading and the three
 * widths. Every journey creates its own account and task (shared/tasks.ts) and
 * signs in through the real sign-in page. No journey writes the permission
 * matrix or changes a membership: those live in task-detail-access.spec.ts.
 *
 * Scenarios whose Then needs a tab's content, round data or the dataset's
 * total (design D12 partial) carry their ID and check only the shell's half;
 * the title says which half. The moved ones (S24, S50, S58–S62, S69, S240,
 * S241, S331) are not written here; S49 is in task-settings-access.spec.ts,
 * and S53 opens a task made through the real createTask API, since the
 * settings tab reads a real stored configuration (task-settings-edit D16). page.route only holds a read, to see
 * the loading screen. Waits are web-first assertions or expect.poll.
 */
import type { Page } from "@playwright/test";

import type { TestAccount } from "../shared/accounts.ts";
import { gate } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn, signedInDevice } from "../shared/fixtures/roles.ts";
import {
  ALL_TABS,
  DETAIL_PATH,
  NOT_AVAILABLE,
  PAGE_ERROR_TITLE,
  REVIEWER_NOTICE,
  REVIEWER_TABS,
  TAB_VALUES,
  breadcrumb,
  countTaskReads,
  currentStep,
  detailHref,
  detailTab,
  detailUrl,
  header,
  holdReads,
  markDocument,
  metrics,
  nextStep,
  openDetail,
  overview,
  panelOf,
  sameDocument,
  selectTab,
  tabNames,
  tabRow,
  title,
} from "../shared/task-detail-page.ts";
import {
  DESKTOP,
  boxOf,
  expectNoOverlap,
  expectNoSideScroll,
  member,
  openList,
  rowOf,
  tabBar,
  toast,
} from "../shared/task-list-page.ts";
import {
  SINGLE_OUTPUT,
  createConfiguredTask,
  sectionCard,
  sectionItem,
} from "../shared/task-settings.ts";
import {
  createTask,
  journeyTag,
  setTaskMember,
  setTaskStatus,
  type TaskRole,
  type TaskStatus,
  type TestTask,
} from "../shared/tasks.ts";
import {
  createReadyTask,
  finishRound,
  publishRound,
  startOfficialRun,
} from "../shared/trial-rounds.ts";

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

/** One account, one task it holds `roles` in, signed in at `viewport`. */
async function signedInWith(
  page: Page,
  roles: readonly TaskRole[],
  status: TaskStatus = "draft",
  viewport = DESKTOP,
  name = `客服對話意圖標記 ${journeyTag()}`,
): Promise<{ account: TestAccount; task: TestTask }> {
  const account = member("任務詳情旅程");
  const task = createTask({
    creator: account,
    name,
    status,
    members: roles.map((role) => ({ account, role })),
  });
  await page.setViewportSize(viewport);
  await signIn(page, account);
  return { account, task };
}

/** The four figure tiles' values, in order, once the overview was read. */
async function metricValues(page: Page): Promise<string[]> {
  await expect(metrics(page)).toHaveCount(4);
  return metrics(page).evaluateAll((all) =>
    all.map((each) => each.querySelector("strong")?.textContent ?? ""),
  );
}

/** A project leader on a desktop with a draft of 100 records, `samplingValue` a round, ready to publish. */
async function leaderOfReadyTask(page: Page, samplingValue: number): Promise<TestTask> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("試標回合旅程"));
  return createReadyTask(page, samplingValue);
}

/** Publishes R1, ends it without an IAA value and publishes R2. */
async function publishTwoRounds(page: Page, task: TestTask): Promise<void> {
  await publishRound(page, task.id);
  finishRound(task.id);
  await publishRound(page, task.id);
}

/** The query parameters of the current address, as name=value pairs. */
function queryOf(page: Page): string[] {
  return [...new URL(page.url()).searchParams.entries()].map(([name, value]) => `${name}=${value}`);
}

test.describe("who sees which tabs", () => {
  test("[03-03-S01][03-03-S09] 專案負責人看得到六個分頁 in the fixed order, on the overview", async ({
    page,
  }) => {
    const { task } = await signedInWith(page, ["project_leader"]);

    await openDetail(page, task.id, task.name);

    expect(await tabNames(page)).toEqual([...ALL_TABS]);
    await expect(detailTab(page, "概覽")).toHaveAttribute("aria-selected", "true");
    await expect(overview(page)).toBeVisible();
  });

  test("[03-03-S02] 審核員看不到成員管理", async ({ page }) => {
    const { task } = await signedInWith(page, ["reviewer"]);

    await openDetail(page, task.id, task.name);

    expect(await tabNames(page)).toEqual([...REVIEWER_TABS]);
    await expect(detailTab(page, "成員管理")).toHaveCount(0);
  });

  test("[03-03-S03] 審核員直連成員管理被導回概覽: the overview, the notice, and no way Back to that address", async ({
    page,
  }) => {
    const { task } = await signedInWith(page, ["reviewer"]);

    await page.goto(detailHref(task.id, "&tab=member-management&mm_page=2"));

    await expect(detailTab(page, "概覽")).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(detailUrl(task.id));
    await expect(toast(page).filter({ hasText: REVIEWER_NOTICE })).toHaveCount(1);
    await page.goBack();
    await expect(page).not.toHaveURL(/member-management/);
  });

  test("[03-03-S08] 同一人有多個角色取聯集: six tabs, and the leader's next step, not the read-only one", async ({
    page,
  }) => {
    const { task } = await signedInWith(page, ["project_leader", "reviewer"]);

    await openDetail(page, task.id, task.name);

    expect(await tabNames(page)).toEqual([...ALL_TABS]);
    const card = nextStep(page);
    await expect(card.getByRole("button", { name: "新增試標回合 R1", exact: true })).toBeVisible();
    await expect(card.getByText("這個動作需要", { exact: true })).toBeVisible();
    await expect(card.getByText("只有專案負責人能操作")).toHaveCount(0);
    await selectTab(page, "成員管理");
    await expect(
      panelOf(page, "成員管理").getByRole("table", { name: "目前成員清單", exact: true }),
    ).toBeVisible();
  });

  test("[03-03-S53] 審核員直連設定分頁正常進入: the label settings, read-only throughout, Tab reaches no edit control", async ({
    page,
    browser,
  }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page, member("任務詳情旅程"));
    const task = await createConfiguredTask(page, SINGLE_OUTPUT);
    const reviewer = member("任務詳情審核員");
    setTaskMember(task.id, reviewer, { role: "reviewer", status: "active" });
    const { context, page: other } = await signedInDevice(browser, reviewer, { viewport: DESKTOP });

    await other.goto(detailHref(task.id, "&tab=settings&section=labeling"));

    await expect(detailTab(other, "設定")).toHaveAttribute("aria-selected", "true");
    await expect(other).toHaveURL(detailUrl(task.id, "&tab=settings&section=labeling"));
    const card = sectionCard(other, "標記設定");
    await expect(card.getByTestId("settings-row")).toHaveCount(3);
    const panel = panelOf(other, "設定");
    await expect(panel.getByRole("button", { name: /^(編輯|儲存|取消)/ })).toHaveCount(0);
    await expect(panel.locator("input, textarea, select, [contenteditable='true']")).toHaveCount(0);
    await sectionItem(other, "標記設定").focus();
    for (let step = 0; step < 6; step += 1) {
      await other.keyboard.press("Tab");
      const reached = await other.evaluate(() => {
        const active = document.activeElement;
        return {
          tag: active?.tagName ?? "",
          name: active?.textContent?.trim() ?? "",
          inPanel: active?.closest("[role='tabpanel']") !== null,
        };
      });
      if (!reached.inPanel) break;
      expect(["INPUT", "TEXTAREA", "SELECT"]).not.toContain(reached.tag);
      expect(reached.name).not.toMatch(/^(編輯|儲存|取消)/);
    }
    await context.close();
  });

  test("a direct address opens member management for the project leader (the page of members is task-members.spec.ts)", async ({
    page,
  }) => {
    const { task } = await signedInWith(page, ["project_leader"]);

    await page.goto(detailHref(task.id, "&tab=member-management"));

    await expect(detailTab(page, "成員管理")).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(detailUrl(task.id, "&tab=member-management"));
    await expect(toast(page).filter({ hasText: REVIEWER_NOTICE })).toHaveCount(0);
  });
});

test.describe("switching tabs", () => {
  test("[03-03-S10] 切換分頁不換頁: the work log, no reload, read again", async ({ page }) => {
    const { task } = await signedInWith(page, ["project_leader"]);
    await openDetail(page, task.id, task.name);
    const reads = countTaskReads(page, task.id);
    await markDocument(page);

    await selectTab(page, "工時紀錄");

    await expect(panelOf(page, "工時紀錄")).toHaveText(NOT_AVAILABLE);
    await expect(page).toHaveURL(detailUrl(task.id, "&tab=work-log"));
    // The development build's StrictMode may read twice on the remount; a read happened either way.
    await expect.poll(reads).toBeGreaterThanOrEqual(1);
    expect(await sameDocument(page)).toBe(true);
  });

  test("[03-03-S332] 切分頁可以用上一頁回去", async ({ page }) => {
    const { task } = await signedInWith(page, ["project_leader"]);
    await openDetail(page, task.id, task.name);
    await selectTab(page, "工時紀錄");

    await page.goBack();

    await expect(page).toHaveURL(detailUrl(task.id));
    await expect(detailTab(page, "概覽")).toHaveAttribute("aria-selected", "true");
    await expect(title(page)).toHaveText(task.name);
  });

  test("[03-03-S11] 方向鍵可以移動分頁, wrapping from the last tab to the first", async ({
    page,
  }) => {
    const { task } = await signedInWith(page, ["project_leader"]);
    await openDetail(page, task.id, task.name);
    await detailTab(page, "概覽").focus();

    await page.keyboard.press("ArrowRight");

    await expect(detailTab(page, "設定")).toBeFocused();
    await expect(detailTab(page, "設定")).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(detailUrl(task.id, "&tab=settings"));

    await selectTab(page, "工時紀錄");
    await detailTab(page, "工時紀錄").focus();
    await page.keyboard.press("ArrowRight");

    await expect(detailTab(page, "概覽")).toBeFocused();
    await expect(detailTab(page, "概覽")).toHaveAttribute("aria-selected", "true");
  });
});

test.describe("the header", () => {
  test("[03-03-S12] 標頭顯示任務名稱與階段, in the second trial round", async ({ page }) => {
    const task = await leaderOfReadyTask(page, 10);
    await publishTwoRounds(page, task);

    await openDetail(page, task.id, task.name);

    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    const stage = header(page).getByText("試標階段 · 第 2 回合", { exact: true });
    await expect(stage).toBeVisible();
    expect(await stage.evaluate((element) => element.tagName)).toBe("P");
    await expect(header(page).locator("[data-slot='badge']")).toHaveCount(0);
    const name = await boxOf(title(page));
    expect((await boxOf(stage)).x).toBeGreaterThanOrEqual(name.x + name.width);
    await expect(breadcrumb(page)).toHaveText(`任務管理/${task.name}`);
    await expect(breadcrumb(page).locator("[aria-current='page']")).toHaveText(
      (await title(page).textContent()) ?? "",
    );
    await expect(breadcrumb(page).getByRole("link", { name: "任務管理" })).toHaveAttribute(
      "href",
      "/task-management/task-list",
    );
    expect((await boxOf(breadcrumb(page))).y).toBeGreaterThan(name.y);
  });

  test("[03-03-S13] 標頭不放主要操作 on each of the six tabs", async ({ page }) => {
    const { task } = await signedInWith(page, ["project_leader"]);
    await openDetail(page, task.id, task.name);

    for (const name of ALL_TABS) {
      await selectTab(page, name);
      await expect(header(page).getByRole("button")).toHaveCount(0);
    }
  });

  test("[03-03-S15][03-03-S66] 標頭的階段與概覽同源 through the five statuses, with the round in the trial stage only", async ({
    page,
  }) => {
    const task = await leaderOfReadyTask(page, 10);
    const steps: { stage: string; line: string; round: string; reach: () => Promise<void> }[] = [
      { stage: "草稿", line: "草稿", round: "—", reach: () => Promise.resolve() },
      {
        stage: "試標階段",
        line: "試標階段 · 第 2 回合",
        round: "R2",
        reach: () => publishTwoRounds(page, task),
      },
      {
        stage: "試標階段",
        line: "試標階段 · 第 2 回合",
        round: "R2",
        reach: () => {
          finishRound(task.id);
          return Promise.resolve();
        },
      },
      {
        stage: "正式標記中",
        line: "正式標記中",
        round: "R2",
        reach: () => startOfficialRun(page, task.id),
      },
      {
        stage: "已完成",
        line: "已完成",
        round: "R2",
        reach: () => {
          setTaskStatus(task.id, "completed");
          return Promise.resolve();
        },
      },
    ];

    for (const { stage, line, round, reach } of steps) {
      await reach();
      await openDetail(page, task.id, task.name);
      await expect(header(page).getByText(line, { exact: true })).toBeVisible();
      await expect(currentStep(page)).toHaveText(stage);
      expect((await metricValues(page))[0]).toBe(round);
    }
  });

  test("[03-03-S334] 窄螢幕的長名稱單行截斷 at 375", async ({ page }) => {
    // The longest name the backend accepts (100 characters): at 375 wide it cannot fit on one line.
    const longName = `${journeyTag()}${"很長的任務名稱".repeat(20)}`.slice(0, 100);
    const { task } = await signedInWith(
      page,
      ["project_leader"],
      "draft",
      {
        width: 375,
        height: 667,
      },
      longName,
    );

    await openDetail(page, task.id, task.name);

    const current = breadcrumb(page).locator("[aria-current='page']");
    await expect(current).toHaveText(task.name);
    await expect(current).toHaveAttribute("title", task.name);
    const lineHeight = await current.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).lineHeight),
    );
    expect((await boxOf(current)).height).toBeLessThan(lineHeight * 1.5);
    expect(await current.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
      true,
    );
    await expect(title(page)).toHaveText(task.name);
    await expectNoSideScroll(page);
  });

  test("[03-03-S350] 切換語言時麵包屑的任務名稱不變", async ({ page }) => {
    const { task } = await signedInWith(page, ["project_leader"]);
    await openDetail(page, task.id, task.name);
    const current = breadcrumb(page).locator("[aria-current='page']");
    await expect(current).toHaveText(task.name);

    await page.getByRole("banner").getByTestId("lang-toggle").click();

    // The navigation's label and the root link follow the language; the name does not.
    const english = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(english.getByRole("link", { name: "Task Management" })).toBeVisible();
    await expect(english.locator("[aria-current='page']")).toHaveText(task.name);
    await expect(title(page)).toHaveText(task.name);
  });
});

test.describe("the overview", () => {
  test("[03-03-S16][03-03-S65][03-03-S67] 概覽依序顯示六塊, with no second stage label and no badge", async ({
    page,
  }) => {
    const { task } = await signedInWith(page, ["project_leader"]);
    await openDetail(page, task.id, task.name);
    const card = overview(page);

    await expect(card.getByRole("heading", { level: 2, name: "任務狀態與執行控制" })).toBeVisible();
    const blocks = [
      page.getByTestId("overview-stage-stepper"),
      page.getByTestId("overview-decision"),
      page.getByTestId("overview-metrics"),
      card.getByRole("img", { name: "資料分配比例" }),
      nextStep(page),
      card.getByRole("heading", { level: 3, name: "試標回合歷程" }),
    ];
    const tops: number[] = [];
    for (const block of blocks) tops.push((await boxOf(block)).y);
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    // [03-03-S65] the indicator is an illustration; the header line is the authority.
    await expect(card.getByText("目前任務階段")).toHaveCount(0);
    await expect(page.getByTestId("overview-stage-stepper")).toHaveAttribute("aria-hidden", "true");
    // [03-03-S67] no status badge and no note on the execution control area.
    await expect(card.locator("[data-slot='badge']")).toHaveCount(0);
    await expect(card.getByText("已隔離")).toHaveCount(0);
    await expect(card.getByText(/已用 \d+ 個回合|正式池 \d+ 筆/)).toHaveCount(0);
  });

  test("[03-03-S17][03-03-S19] 概覽顯示四張數字卡, without 已完成試標回合", async ({ page }) => {
    const { task } = await signedInWith(page, ["project_leader"]);
    await openDetail(page, task.id, task.name);

    await expect(metrics(page)).toHaveCount(4);
    const labels = await metrics(page).evaluateAll((all) =>
      all.map((each) => each.firstElementChild?.firstElementChild?.textContent ?? ""),
    );
    expect(labels).toEqual(["目前回合", "最新 IAA", "已用試標", "正式標記池"]);
    await expect(overview(page).getByText("已完成試標回合")).toHaveCount(0);
  });

  test("[03-03-S22][03-03-S23] 概覽不含設定區塊與達標條件", async ({ page }) => {
    const { task } = await signedInWith(page, ["project_leader"], "waiting_iaa_confirmation");
    await openDetail(page, task.id, task.name);
    const card = overview(page);
    await expect(nextStep(page)).toBeVisible();

    for (const block of ["基本資料", "標記設定", "標記說明", "抽樣設定", "審核設定"]) {
      await expect(card.getByText(block, { exact: true })).toHaveCount(0);
    }
    for (const field of ["一致性指標", "目標門檻", "標準差門檻", "最少標記者"]) {
      await expect(card.getByText(field)).toHaveCount(0);
    }
  });

  test("[03-03-S56] 草稿任務的概覽: no round yet, and only the total in the sample pool", async ({
    page,
  }) => {
    const task = await leaderOfReadyTask(page, 20);
    await openDetail(page, task.id, task.name);
    const card = overview(page);

    expect(await metricValues(page)).toEqual(["—", "—", "0 / 100", "100"]);
    await expect(page.getByTestId("overview-split-summary")).toHaveText("總筆數 100 筆");
    await expect(page.getByTestId("sample-pool-legend-item")).toHaveText(["總筆數 100 筆"]);
    await expect(page.getByTestId("sample-pool-segment")).toHaveCount(1);
    await expect(
      card.getByText("尚未建立任何試標回合。先建立 R1 再開始追蹤一致性。"),
    ).toBeVisible();
    await expect(card.getByRole("table")).toHaveCount(0);
  });

  test("沒有資料集的草稿概覽: dashes, an empty track and no legend", async ({ page }) => {
    const { task } = await signedInWith(page, ["project_leader"]);
    await openDetail(page, task.id, task.name);

    expect(await metricValues(page)).toEqual(["—", "—", "—", "—"]);
    await expect(page.getByTestId("overview-split-summary")).toHaveText("總筆數 —");
    await expect(page.getByTestId("sample-pool-segment")).toHaveCount(0);
    await expect(page.getByTestId("sample-pool-legend-item")).toHaveCount(0);
  });

  test("[03-03-S18] 已用試標顯示成分數 (the total of a real dataset waits for #1199)", async ({
    page,
  }) => {
    const task = await leaderOfReadyTask(page, 20);
    await publishRound(page, task.id);

    await openDetail(page, task.id, task.name);

    expect(await metricValues(page)).toEqual(["R1", "—", "20 / 100", "80"]);
  });

  test("[03-03-S20][03-03-S68] 樣本池分配 of two rounds: three colours by share, three sums and a legend (the total of a real dataset waits for #1199)", async ({
    page,
  }) => {
    const task = await leaderOfReadyTask(page, 10);
    await publishTwoRounds(page, task);
    await openDetail(page, task.id, task.name);

    await expect(page.getByTestId("overview-split-summary")).toHaveText(
      "總筆數 100 筆 · 已用試標 20 筆 · 可進正式 80 筆",
    );
    await expect(page.getByTestId("sample-pool-legend-item")).toHaveText([
      "R1 10 筆",
      "R2 10 筆",
      "正式 80 筆",
    ]);
    const bar = overview(page).getByRole("img", { name: "資料分配比例" });
    await expect(bar).toBeVisible();
    // Read once the width transition is over.
    await expect
      .poll(() =>
        page.getByTestId("sample-pool-segment").evaluateAll((all) =>
          all.map((each) => {
            const whole = each.parentElement?.getBoundingClientRect().width ?? 0;
            return Math.round((each.getBoundingClientRect().width / whole) * 100);
          }),
        ),
      )
      .toEqual([10, 10, 80]);
    const colors = await page
      .getByTestId("sample-pool-segment")
      .evaluateAll((all) => all.map((each) => getComputedStyle(each).backgroundColor));
    expect(new Set(colors).size).toBe(3);
    const dots = await page
      .getByTestId("sample-pool-legend-item")
      .locator("[data-slot='color-dot']")
      .evaluateAll((all) => all.map((each) => getComputedStyle(each).backgroundColor));
    expect(dots).toEqual(colors);
  });

  test("[03-03-S21] 概覽顯示下一步該做什麼, from the draft to the official run", async ({
    page,
  }) => {
    const task = await leaderOfReadyTask(page, 20);
    await openDetail(page, task.id, task.name);
    const card = nextStep(page);

    await expect(card.getByRole("button")).toHaveText(["新增試標回合 R1"]);
    await expect(card.getByRole("button")).toBeEnabled();
    await expect(card.getByTestId("condition-group-title")).toHaveText(["這個動作需要", "提醒"]);
    await expect(card.getByRole("listitem")).toHaveText([
      "已滿足 正式標記池有剩餘 剩餘 80 筆",
      "已滿足 啟用中標記者 ≥ 2 目前 2 位",
      "已滿足 啟用中審核員 ≥ 1 目前 2 位",
      "提醒 IAA 提醒 第一回合結束後才會計算，不阻擋發布",
    ]);

    await publishRound(page, task.id);
    await page.reload();

    await expect(card.getByRole("heading", { level: 3 })).toHaveText("下一步：完成本回合");
    await expect(card.getByRole("button")).toHaveText(["新增試標回合 R2"]);
    await expect(card.getByRole("button")).toBeDisabled();
    await expect(card.getByTestId("condition-group-title")).toHaveText(["這個動作需要"]);
    await expect(card.getByTestId("condition-label")).toHaveText([
      "沒有未指派的作業",
      "標註全部送出",
      "審核單位全部定稿",
      "爭議都已仲裁",
      "最終例外池已處置",
    ]);

    finishRound(task.id);
    await page.reload();

    const heading = card.getByRole("heading", {
      level: 3,
      name: "下一步：開始正式標記，或再試標一回合",
    });
    await expect(heading).toBeVisible();
    await expect(
      card.getByText("依最新回合的結果，選擇開始正式標記，或再新增一個試標回合。"),
    ).toBeVisible();
    const buttons = card.getByRole("button");
    await expect(buttons).toHaveText(["開始正式標記", "新增試標回合 R2", "退回草稿"]);
    await expect(buttons.nth(0)).toHaveAttribute("data-variant", "cta");
    await expect(buttons.nth(2)).not.toHaveAttribute("data-variant", "cta");
    await expect(buttons.nth(0)).toBeEnabled();
    await expect(buttons.nth(1)).toBeEnabled();
    await expect(buttons.nth(2)).toBeEnabled();
    expect((await boxOf(buttons.nth(0))).x).toBeGreaterThan((await boxOf(heading)).x);
    await expect(card.getByTestId("condition-group-title")).toHaveText([
      "兩個動作都需要",
      "「開始正式標記」需要",
      "「新增試標回合 R2」需要",
      "提醒",
    ]);
    await expect(card.getByRole("listitem")).toHaveText([
      "已滿足 啟用中標記者 ≥ 2 目前 2 位",
      "已滿足 啟用中審核員 ≥ 1 目前 2 位",
      "已滿足 正式標記池有剩餘 剩餘 80 筆",
      "已滿足 抽樣後正式標記池仍有剩餘 剩餘 60 筆",
      "提醒 IAA 無法判定 R1 的 IAA 無法判定是否達標，可直接開始正式標記，或再試標一回合",
    ]);

    await startOfficialRun(page, task.id);
    await page.reload();

    await expect(card.getByRole("heading", { level: 3 })).toHaveText("下一步：完成正式標記");
    await expect(buttons).toHaveText(["標記完成"]);
    await expect(buttons).toBeDisabled();
    await expect(card.getByTestId("condition-group-title")).toHaveText(["這個動作需要"]);
    await expect(card.getByRole("listitem")).toHaveText([
      "未滿足 標註全部送出 尚有 80 筆標註未送出",
      "未滿足 審核單位全部定稿 尚無審核資料，所有審核單位須定稿後才能結案",
      "未滿足 爭議都已仲裁 尚無審核資料，爭議須仲裁完畢後才能結案",
      "已滿足 最終例外池已處置 已完成",
      "已滿足 品質指標就緒 已完成",
    ]);
  });

  test("[03-03-S57] 已完成任務的下一步卡片", async ({ page }) => {
    const { task } = await signedInWith(page, ["project_leader"], "completed");
    await openDetail(page, task.id, task.name);
    const card = nextStep(page);

    await expect(card).toHaveText("任務已完成，無待執行動作");
    await expect(card.getByRole("button")).toHaveCount(0);
  });

  test("[03-03-S04] 審核員的概覽是唯讀", async ({ page }) => {
    const { task } = await signedInWith(page, ["reviewer"]);
    await openDetail(page, task.id, task.name);

    const button = nextStep(page).getByRole("button", { name: "新增試標回合 R1（唯讀）" });
    await expect(button).toBeVisible();
    await expect(button).toBeDisabled();
  });

  test("[03-03-S64] 審核員的下一步卡片沒有條件清單, with 退回草稿 in place and disabled", async ({
    page,
  }) => {
    const { task } = await signedInWith(page, ["reviewer"], "waiting_iaa_confirmation");
    await openDetail(page, task.id, task.name);
    const card = nextStep(page);

    const buttons = card.getByRole("button");
    await expect(buttons).toHaveText([
      "開始正式標記（唯讀）",
      "新增試標回合 R1（唯讀）",
      "退回草稿（唯讀）",
    ]);
    for (const button of await buttons.all()) {
      await expect(button).toBeDisabled();
      await expect(button).toHaveAccessibleDescription("只有專案負責人能操作");
    }
    await expect(card.getByText("只有專案負責人能操作")).toBeVisible();
    await expect(card.getByRole("list")).toHaveCount(0);
  });
});

test.describe("the address", () => {
  test("[03-03-S27] 無效的分頁參數回到概覽", async ({ page }) => {
    const { task } = await signedInWith(page, ["project_leader"]);

    await page.goto(detailHref(task.id, "&tab=nope"));

    await expect(detailTab(page, "概覽")).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(detailUrl(task.id));
    await expect(page.getByText(PAGE_ERROR_TITLE)).toHaveCount(0);
    await expect(title(page)).toHaveText(task.name);
  });

  test("[03-03-S70] 預設值不出現在網址上 after entering from the task list", async ({ page }) => {
    const { task } = await signedInWith(page, ["project_leader"]);
    await openList(page);

    await rowOf(page, task.name).getByRole("link", { name: task.name }).click();

    await expect(title(page)).toHaveText(task.name);
    await expect(page).toHaveURL(detailUrl(task.id));
    expect(queryOf(page)).toEqual([`task_id=${task.id}`]);
  });

  test("[03-03-S25][03-03-S26][03-03-S71][03-03-S73] 網址上分頁的參數原樣保留 (the shell half: the work log reads them with #771 and #766)", async ({
    page,
    context,
  }) => {
    const { task } = await signedInWith(page, ["project_leader"]);
    const address = "&tab=work-log&wl_from=2026-12-01&wl_stage=official&wl_page=999";

    await page.goto(detailHref(task.id, address));

    await expect(detailTab(page, "工時紀錄")).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(detailUrl(task.id, address));
    await expect(page.getByText(PAGE_ERROR_TITLE)).toHaveCount(0);
    // [03-03-S26] the same address in another browser tab of the same account.
    const other = await context.newPage();
    await other.goto(detailHref(task.id, address));
    await expect(detailTab(other, "工時紀錄")).toHaveAttribute("aria-selected", "true");
    await expect(other).toHaveURL(detailUrl(task.id, address));
    await other.close();
  });

  test("[03-03-S28] 各分頁的參數彼此獨立 (the shell half: switching tabs keeps every tab's parameters; the tabs read them with #770)", async ({
    page,
  }) => {
    const { task } = await signedInWith(page, ["project_leader"]);
    await page.goto(detailHref(task.id, "&tab=annotation-progress&ap_sort=member&ar_page=2"));
    await expect(detailTab(page, "標記進度")).toHaveAttribute("aria-selected", "true");

    await selectTab(page, "標記結果");

    await expect(page).toHaveURL(
      detailUrl(task.id, "&tab=annotation-results&ap_sort=member&ar_page=2"),
    );
  });

  test("[03-03-S72][03-03-S333] 網址不承載標記內容 across the six tabs (the shell half: the tabs' own filters wait for #770 and #771)", async ({
    page,
  }) => {
    const { account, task } = await signedInWith(page, ["project_leader"]);
    await openDetail(page, task.id, task.name);

    for (const name of ALL_TABS) {
      await selectTab(page, name);
      const value = TAB_VALUES[name];
      expect(queryOf(page)).toEqual(
        value === null ? [`task_id=${task.id}`] : [`task_id=${task.id}`, `tab=${value}`],
      );
      expect(decodeURIComponent(page.url())).not.toContain(account.email);
      expect(decodeURIComponent(page.url())).not.toContain(account.name);
    }
  });

  test("[03-03-S335] 階段小標跟著選過的階段 (the chip rule: choosing the stage waits for #770)", async ({
    page,
  }) => {
    const { task } = await signedInWith(page, ["project_leader"]);

    await openDetail(page, task.id, task.name, "&tab=annotation-progress&ap_stage=official");

    const active = tabBar(page).getByRole("tab", { selected: true });
    await expect(active).toHaveAttribute("title", `正式 ${task.name}`);
    await expect(page).toHaveURL(detailUrl(task.id, "&tab=annotation-progress&ap_stage=official"));
    await openDetail(page, task.id, task.name);
    await expect(active).toHaveAttribute("title", `詳情 ${task.name}`);
  });

  test("階段在任何分頁下都保留, and a malformed stage is dropped", async ({ page }) => {
    const { task } = await signedInWith(page, ["project_leader"]);
    const active = tabBar(page).getByRole("tab", { selected: true });

    await openDetail(page, task.id, task.name, "&tab=work-log&ap_stage=r2");
    await selectTab(page, "概覽");

    await expect(page).toHaveURL(detailUrl(task.id, "&ap_stage=r2"));
    await expect(active).toHaveAttribute("title", `試標 R2 ${task.name}`);

    await page.goto(detailHref(task.id, "&ap_stage=r0"));
    await expect(page).toHaveURL(detailUrl(task.id));
    await expect(active).toHaveAttribute("title", `詳情 ${task.name}`);
    await page.goBack();
    await expect(page).not.toHaveURL(/ap_stage=r0/);
  });
});

test.describe("loading and widths", () => {
  test("[03-03-S48][03-03-S349] 載入中顯示骨架, then the task", async ({ page }) => {
    const { task } = await signedInWith(page, ["project_leader"]);
    const held = gate();
    await holdReads(page, task.id, held);

    await page.goto(detailHref(task.id));

    await expect(page.getByRole("status").filter({ hasText: "載入中" })).toHaveCount(1);
    await expect(page.locator("[data-slot='skeleton']").first()).toBeVisible();
    await expect(tabRow(page)).toHaveCount(0);
    await expect(page.getByText("尚無資料")).toHaveCount(0);
    await expect(page.getByText(task.name)).toHaveCount(0);
    await expect(breadcrumb(page)).toHaveText("任務管理");

    held.open();
    await expect(title(page)).toHaveText(task.name);
    await expect(page.getByRole("status").filter({ hasText: "載入中" })).toHaveCount(0);
  });

  test("[03-03-S51] 手機上六個分頁都切得到 at 375, the selected one scrolled into the row", async ({
    page,
  }) => {
    const width = 375;
    const { task } = await signedInWith(page, ["project_leader"], "draft", { width, height: 667 });

    await openDetail(page, task.id, task.name, "&tab=work-log");
    const row = await boxOf(tabRow(page));
    const workLog = await boxOf(detailTab(page, "工時紀錄"));
    expect(workLog.x).toBeGreaterThanOrEqual(row.x - 0.5);
    expect(workLog.x + workLog.width).toBeLessThanOrEqual(Math.min(row.x + row.width, width) + 0.5);

    for (const name of ALL_TABS) {
      await selectTab(page, name);
      await expect(panelOf(page, name)).toBeVisible();
      await expectNoSideScroll(page);
      await expectNoOverlap([title(page), breadcrumb(page), tabRow(page), panelOf(page, name)]);
    }
  });

  for (const viewport of [
    { width: 375, height: 667 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    test(`[03-03-S52] 三個寬度都完成得了核心操作 at ${String(viewport.width)} (the work log filters wait for #771)`, async ({
      page,
    }) => {
      const { task } = await signedInWith(page, ["project_leader"], "draft", viewport);

      await openDetail(page, task.id, task.name);
      await selectTab(page, "工時紀錄");
      await expect(panelOf(page, "工時紀錄")).toHaveText(NOT_AVAILABLE);
      await selectTab(page, "概覽");

      const button = nextStep(page).getByRole("button", { name: "新增試標回合 R1" });
      await button.scrollIntoViewIfNeeded();
      await expect(button).toBeVisible();
      await expect(button).toBeDisabled();
      await expect(button).toHaveAccessibleDescription(/這個任務還沒有資料集/);
      await expectNoSideScroll(page);
      await expectNoOverlap([title(page), breadcrumb(page), tabRow(page)]);
      expect(page.url()).toContain(DETAIL_PATH);
    });
  }
});
