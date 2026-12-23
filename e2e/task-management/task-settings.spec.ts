/**
 * The settings tab in view, in a real browser against the real backend and
 * Vite dev server (task-settings-edit tasks 6.2; design D16, D17): the section
 * navigation, the address, the basics and the label settings in view, and no
 * member controls. Every journey creates its own project leader and a draft
 * task through the real createTask API (shared/task-settings.ts) and signs in
 * through the real sign-in page.
 *
 * The dataset row shows the total of the dataset the task was created with, and
 * 「—」 only for a draft from before tasks had one. Waits are web-first
 * assertions or expect.poll.
 */
import { randomUUID } from "node:crypto";

import type { Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import {
  detailHref,
  detailTab,
  detailUrl,
  nextStep,
  openDetail,
  selectTab,
} from "../shared/task-detail-page.ts";
import { DESKTOP, boxOf, expectNoSideScroll, member } from "../shared/task-list-page.ts";
import {
  SECTIONS,
  SECTION_VALUES,
  REQUIRED_AND_OPTIONAL,
  SINGLE_OUTPUT,
  TWO_OUTPUTS,
  chooseSection,
  apiOrigin,
  createConfiguredTask,
  csrfOf,
  openSettings,
  rowOf,
  rowsOf,
  sectionCard,
  sectionItem,
  sectionNav,
  settingsPanel,
  startEdit,
  storeConfigFileName,
  type SectionName,
  type TaskPayload,
} from "../shared/task-settings.ts";
import { createOldDraft, journeyTag, type TestTask } from "../shared/tasks.ts";

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

/** A project leader of a new draft task made from `payload`, signed in at `viewport`. */
async function leaderWith(
  page: Page,
  payload: TaskPayload = SINGLE_OUTPUT,
  viewport = DESKTOP,
): Promise<TestTask> {
  await page.setViewportSize(viewport);
  await signIn(page, member("設定分頁旅程"));
  return createConfiguredTask(page, payload);
}

/** The `section` value of the current address, or null. */
function sectionOf(page: Page): string | null {
  return new URL(page.url()).searchParams.get("section");
}

test.describe("the section navigation", () => {
  test("[03-03-S78] 設定分頁列出五個區塊: in order, only 基本資料 on the right", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await openSettings(page, task);

    await expect(sectionNav(page).getByRole("tab")).toHaveText([...SECTIONS]);
    await expect(sectionItem(page, "基本資料")).toHaveAttribute("aria-selected", "true");
    await expect(sectionCard(page)).toHaveCount(1);
    await expect(sectionCard(page).getByRole("heading", { level: 2 })).toHaveText("基本資料");
  });

  test("[03-03-S79] 一次只顯示一個區塊: each click shows one card and writes section; a reload stays", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await openSettings(page, task);

    for (const section of SECTIONS.slice(1)) {
      await chooseSection(page, section);
      await expect(sectionCard(page)).toHaveCount(1);
      await expect(page).toHaveURL(
        detailUrl(task.id, `&tab=settings&section=${SECTION_VALUES[section] ?? ""}`),
      );
    }
    await chooseSection(page, "抽樣設定");
    await page.reload();

    await expect(sectionCard(page, "抽樣設定")).toBeVisible();
    await expect(sectionCard(page)).toHaveCount(1);
    expect(sectionOf(page)).toBe("sampling");
  });

  test("[03-03-S80] 切換區塊會播報: 「已切換到標記設定」, focus on the navigation", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await openSettings(page, task);

    await chooseSection(page, "標記設定");

    await expect(
      settingsPanel(page).getByRole("status").filter({ hasText: "已切換到標記設定" }),
    ).toHaveCount(1);
    await expect(sectionItem(page, "標記設定")).toBeFocused();
  });

  test("[03-03-S81] 導覽可以用鍵盤: an arrow, End and Home switch, focus stays on the navigation", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await openSettings(page, task);
    await sectionItem(page, "基本資料").focus();

    const steps: [string, SectionName][] = [
      ["ArrowDown", "標記設定"],
      ["End", "審核設定"],
      ["Home", "基本資料"],
    ];
    for (const [key, section] of steps) {
      await page.keyboard.press(key);
      await expect(sectionItem(page, section)).toHaveAttribute("aria-selected", "true");
      await expect(sectionCard(page, section)).toBeVisible();
      await expect(sectionItem(page, section)).toBeFocused();
    }
  });

  test("[03-03-S82] 不認得的區塊名稱退回基本資料: the address loses it, Back never returns to it", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await page.goto(detailHref(task.id, "&tab=settings&section=nope"));

    await expect(sectionCard(page, "基本資料")).toBeVisible();
    await expect(page).toHaveURL(detailUrl(task.id, "&tab=settings"));
    await page.goBack();
    await expect(page).not.toHaveURL(/section=nope/);
  });

  test("[03-03-S83] 離開設定分頁就不帶區塊: from 審核設定 to 工時紀錄", async ({ page }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "審核設定");

    await selectTab(page, "工時紀錄");

    await expect(page).toHaveURL(detailUrl(task.id, "&tab=work-log"));
  });

  test("[03-03-S84] 窄螢幕的導覽改到上方 at 375; beside the card at 768 and 1440; no side scroll at any", async ({
    page,
  }) => {
    const task = await leaderWith(page, SINGLE_OUTPUT, { width: 375, height: 812 });
    await openSettings(page, task);

    const nav = await boxOf(sectionNav(page));
    const card = await boxOf(sectionCard(page));
    expect(nav.y + nav.height).toBeLessThanOrEqual(card.y + 0.5);
    await expect(sectionNav(page)).toHaveAttribute("aria-orientation", "horizontal");
    await expect
      .poll(() => sectionNav(page).evaluate((el) => el.scrollWidth > el.clientWidth))
      .toBe(true);
    await expectNoSideScroll(page);

    for (const width of [768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(sectionNav(page)).toHaveAttribute("aria-orientation", "vertical");
      const beside = await boxOf(sectionNav(page));
      const right = await boxOf(sectionCard(page));
      expect(
        beside.x + beside.width,
        `the navigation is left of the card at ${String(width)}`,
      ).toBeLessThanOrEqual(right.x + 0.5);
      await expectNoSideScroll(page);
    }
    await expect(detailTab(page, "設定")).toHaveAttribute("aria-selected", "true");
  });
});

test.describe("the basics in view", () => {
  test("[03-03-S94] 必填星號在檢視狀態也要有: 任務名稱, 任務類型 and 資料集 only", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await openSettings(page, task);

    const card = sectionCard(page, "基本資料");
    for (const label of ["任務名稱", "任務類型", "資料集"]) {
      await expect(rowOf(card, label).getByText("*", { exact: true })).toBeVisible();
      await expect(rowOf(card, label).getByTestId("settings-row-label")).toContainText("必填");
    }
    for (const label of ["建立者", "建立時間", "最近更新時間"]) {
      await expect(rowOf(card, label).getByText("*", { exact: true })).toHaveCount(0);
    }
  });

  test("基本資料的檢視只顯示筆數: the dataset's own total and no file name", async ({ page }) => {
    const task = await leaderWith(page);
    await openSettings(page, task);

    const card = sectionCard(page, "基本資料");
    const rows = await rowsOf(card);
    expect(rows.map((row) => row.label.replace(/\*必填$/, ""))).toEqual([
      "任務名稱",
      "任務類型",
      "資料集",
      "建立者",
      "建立時間",
      "最近更新時間",
    ]);
    await expect(rowOf(card, "資料集").getByTestId("settings-row-value")).toHaveText("100 筆");
    await expect(card).not.toContainText(/\.(json|jsonl|csv|xlsx)\b/);
  });

  test("舊草稿準備得出來: a draft without a dataset shows a dash, and why it cannot be published", async ({
    page,
  }) => {
    const leader = member("舊草稿旅程");
    const task = createOldDraft(leader, `舊草稿 ${journeyTag()}`);
    await page.setViewportSize(DESKTOP);
    await signIn(page, leader);
    await openSettings(page, task);

    await expect(
      rowOf(sectionCard(page, "基本資料"), "資料集").getByTestId("settings-row-value"),
    ).toHaveText("—");

    await openDetail(page, task.id, task.name);
    await expect(page.getByTestId("overview-split-summary")).toHaveText("總筆數 —");
    const publish = nextStep(page).getByRole("button", { name: "新增試標回合 R1" });
    await expect(publish).toBeDisabled();
    await expect(publish).toHaveAccessibleDescription(/這個任務還沒有資料集/);

    // It is the only kind left: a creation without a dataset is refused.
    const refused = await page.context().request.post(`${await apiOrigin(page)}/api/v1/tasks`, {
      headers: { "X-CSRF-Token": await csrfOf(page), "Idempotency-Key": randomUUID() },
      multipart: { payload: JSON.stringify({ ...SINGLE_OUTPUT, name: task.name }) },
    });
    expect(refused.status()).toBe(400);
    expect(await refused.json()).toMatchObject({
      code: "TASK_CREATE_INVALID",
      errors: [{ field: "payload.dataset", code: "incomplete_dataset" }],
    });
  });
});

test.describe("the label settings in view", () => {
  test("[03-03-S102] 標記設定固定兩列加動態列: 設定檔, 標記類型, then one row per output type", async ({
    page,
  }) => {
    const task = await leaderWith(page, TWO_OUTPUTS);
    await openSettings(page, task, "標記設定");

    const rows = await rowsOf(sectionCard(page, "標記設定"));
    expect(rows.map((row) => row.label.replace(/\*必填$/, ""))).toEqual([
      "設定檔",
      "標記類型",
      "多標籤",
      "自由文字",
    ]);
    expect(rows[1]?.value).toBe("多標籤、自由文字");
  });

  test("[03-03-S342] 必填星號只在含必填欄位的輸出類型那一列: 單一標籤 has it, 關係識別 does not", async ({
    page,
  }) => {
    const task = await leaderWith(page, REQUIRED_AND_OPTIONAL);
    await openSettings(page, task, "標記設定");

    const card = sectionCard(page, "標記設定");
    await expect(rowOf(card, "單一標籤").getByText("*", { exact: true })).toBeVisible();
    await expect(rowOf(card, "單一標籤").getByTestId("settings-row-label")).toContainText("必填");
    // The star is red: its computed colour is the error token's, resolved at runtime.
    const errorColor = await page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.color = "var(--color-error)";
      document.body.append(probe);
      const resolved = getComputedStyle(probe).color;
      probe.remove();
      return resolved;
    });
    const plainColor = await rowOf(card, "關係識別")
      .getByTestId("settings-row-label")
      .evaluate((el) => getComputedStyle(el).color);
    expect(errorColor).not.toBe(plainColor);
    await expect(rowOf(card, "單一標籤").getByText("*", { exact: true })).toHaveCSS(
      "color",
      errorColor,
    );
    await expect(rowOf(card, "關係識別").getByTestId("settings-row-label")).toBeVisible();
    await expect(rowOf(card, "關係識別").getByText("*", { exact: true })).toHaveCount(0);
    await expect(rowOf(card, "關係識別").getByTestId("settings-row-label")).not.toContainText(
      "必填",
    );
  });

  test("[03-03-S103] 標籤是「設定檔」: not 設定檔版本, the stored file name", async ({ page }) => {
    const task = await leaderWith(page);
    await storeConfigFileName(page, task.id, "labels.yaml");
    await openSettings(page, task, "標記設定");

    const card = sectionCard(page, "標記設定");
    const first = card.getByTestId("settings-row").first();
    await expect(first.getByTestId("settings-row-label")).toHaveText("設定檔");
    await expect(first.getByTestId("settings-row-value")).toHaveText("labels.yaml");
    await expect(card.getByText("設定檔版本")).toHaveCount(0);
  });

  test("[03-03-S104] 沒上傳設定檔時那一列是空的: —, read as 沒有上傳設定檔, no version", async ({
    page,
  }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "標記設定");

    const value = rowOf(sectionCard(page, "標記設定"), "設定檔").getByTestId("settings-row-value");
    await expect(value).toHaveText("—沒有上傳設定檔");
    await expect(value.locator("[aria-hidden='true']")).toHaveText("—");
    await expect(value).not.toContainText(/v\d|版本/);
  });

  test("[03-03-S105] 階層標籤用縮排清單: one row per node, deeper each level, 悲傷 named by its path", async ({
    page,
  }) => {
    const task = await leaderWith(page, TWO_OUTPUTS);
    await openSettings(page, task, "標記設定");

    const tree = rowOf(sectionCard(page, "標記設定"), "多標籤").getByRole("group", {
      name: "標籤選項",
    });
    const nodes = ["情緒", "情緒 › 負向", "情緒 › 負向 › 悲傷"].map((path) =>
      tree.getByRole("listitem", { name: path, exact: true }),
    );
    for (const node of nodes) await expect(node).toHaveCount(1);
    const starts = await Promise.all(
      ["情緒", "負向", "悲傷"].map(
        async (name) => (await boxOf(tree.getByText(name, { exact: true }))).x,
      ),
    );
    expect(starts[0]).toBeLessThan(starts[1] ?? 0);
    expect(starts[1]).toBeLessThan(starts[2] ?? 0);
    const summary = rowOf(sectionCard(page, "標記設定"), "多標籤").getByTestId(
      "settings-row-value",
    );
    await expect(summary.getByText("悲傷")).toHaveCount(1);
  });

  test("[03-03-S106] 階層清單是純唯讀: no control in it, a click and a key change nothing", async ({
    page,
  }) => {
    const task = await leaderWith(page, TWO_OUTPUTS);
    await openSettings(page, task, "標記設定");

    const tree = rowOf(sectionCard(page, "標記設定"), "多標籤").getByRole("group", {
      name: "標籤選項",
    });
    const before = await tree.innerHTML();
    await expect(tree.locator("button, input, select, textarea, [tabindex], details")).toHaveCount(
      0,
    );
    await tree.getByText("負向", { exact: true }).click();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Space");
    expect(await tree.innerHTML()).toBe(before);
  });

  test("[03-03-S107] 平的標籤清單不變: 退款，物流", async ({ page }) => {
    const task = await leaderWith(page);
    await openSettings(page, task, "標記設定");

    await expect(
      rowOf(sectionCard(page, "標記設定"), "單一標籤").getByTestId("settings-row-value"),
    ).toContainText("退款，物流");
  });
});

test("[03-03-S146] 設定分頁不動成員: no member control in five sections or in either editor", async ({
  page,
}) => {
  const task = await leaderWith(page);
  await openSettings(page, task);
  const memberControl = settingsPanel(page)
    .getByRole("button")
    .or(settingsPanel(page).getByRole("link"))
    .filter({ hasText: /成員|加入|邀請/ });

  await expect(memberControl).toHaveCount(0);
  for (const section of SECTIONS.slice(1)) {
    await chooseSection(page, section);
    await expect(memberControl).toHaveCount(0);
  }
  for (const section of ["基本資料", "標記設定"] as const) {
    await chooseSection(page, section);
    await startEdit(page, section);
    await expect(memberControl).toHaveCount(0);
    await expect(
      settingsPanel(page).getByRole("option", { name: /專案負責人|審核員|標記員/ }),
    ).toHaveCount(0);
    await settingsPanel(page).getByRole("button", { name: "取消", exact: true }).click();
  }
});
