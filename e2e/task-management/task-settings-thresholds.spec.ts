/**
 * Filling in the target thresholds of the sampling settings, in a real browser
 * against the real backend and Vite dev server (iaa-metric-registry tasks 6.3, 7.5;
 * design D9). Every journey signs in its own project leader and creates a
 * draft task with the output types it needs through the real createTask API
 * (shared/agreement-thresholds.ts). S128 needs another registry and S127 has
 * no screen, so neither is here. The error's look is checked as computed style
 * in both themes, because the prototype comparison script cannot type. Waits
 * are web-first assertions or expect.poll; there is no fixed sleep.
 */
import type { Locator, Page } from "@playwright/test";

import {
  countSamplingWrites,
  expectStyleInBothThemes,
  taskWithOutputs,
  type OutputKey,
} from "../shared/agreement-thresholds.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import {
  DESKTOP,
  PHONE,
  boxOf,
  expectNoSideScroll,
  member,
  toast,
} from "../shared/task-list-page.ts";
import {
  cardButton,
  chooseSection,
  createConfiguredTask,
  impactDialog,
  openSettings,
  readSettings,
  rowOf,
  rowsOf,
  sectionCard,
  startEdit,
} from "../shared/task-settings.ts";
import type { TestTask } from "../shared/tasks.ts";

const SAVED = "抽樣設定已更新";
const RESET_TAG = "已重設為預設值";
const ENTITY_METRIC = "Pairwise Entity-level F1（strict）";
const SEQUENCE_METRIC = "Krippendorff 單位化 u-α";

/** A project leader of a new draft task with `outputTypes`, on its sampling settings. */
async function leaderOn(page: Page, ...outputTypes: OutputKey[]): Promise<TestTask> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("目標門檻旅程"));
  const task = await createConfiguredTask(page, taskWithOutputs(...outputTypes));
  await openSettings(page, task, "抽樣設定");
  return task;
}

/** The group of the output type named `type` in the editor. */
function group(page: Page, type: string): Locator {
  return sectionCard(page).getByRole("group", { name: `${type}—IAA 指標（自動選定）` });
}

/** The target threshold field of the output type named `type`. */
function threshold(page: Page, type: string): Locator {
  return sectionCard(page).getByRole("textbox", { name: `目標門檻 - ${type}`, exact: true });
}

/** The value cell of the view's row for the output type named `type`. */
function metricOf(page: Page, type: string): Locator {
  return rowOf(sectionCard(page), type).getByTestId("settings-row-value");
}

/** Presses 「儲存」 and waits for this save's answer, the notice and the view. */
async function save(page: Page): Promise<void> {
  const answer = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" && response.url().endsWith("/task-sampling"),
  );
  await cardButton(page, "儲存").click();
  expect((await answer).status()).toBe(200);
  await expect(toast(page).filter({ hasText: SAVED })).toHaveCount(1);
  await expect(cardButton(page, "儲存")).toHaveCount(0);
}

/** The stored target thresholds of `taskId`, by output type. */
async function targetsOf(page: Page, taskId: string): Promise<Record<string, number | null>> {
  const sampling = (await readSettings(page, taskId)).sampling as {
    agreementThresholds: { outputType: string; targetThreshold: number | null }[];
  };
  return Object.fromEntries(
    sampling.agreementThresholds.map((item) => [item.outputType, item.targetThreshold]),
  );
}

test("[03-03-S125] 指標不給選", async ({ page }) => {
  await leaderOn(page, "entity_recognition", "sequence_tagging");
  await startEdit(page, "抽樣設定");

  await expect(group(page, "實體辨識").getByText(ENTITY_METRIC)).toBeVisible();
  await expect(group(page, "序列標註").getByText(SEQUENCE_METRIC)).toBeVisible();
  for (const role of ["combobox", "listbox", "radio", "button"] as const) {
    await expect(group(page, "實體辨識").getByRole(role)).toHaveCount(0);
    await expect(group(page, "序列標註").getByRole(role)).toHaveCount(0);
  }
  await page.getByRole("textbox", { name: "最少標記者數" }).focus();
  await page.keyboard.press("Tab");
  await expect(threshold(page, "實體辨識")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(sectionCard(page).getByRole("switch")).toBeFocused();
});

test("[03-03-S126] 只有登錄過門檻的才有輸入框", async ({ page }) => {
  await leaderOn(page, "entity_recognition", "sequence_tagging");
  await startEdit(page, "抽樣設定");

  await expect(threshold(page, "實體辨識")).toHaveValue("");
  await expect(threshold(page, "實體辨識")).toHaveAttribute("placeholder", "0.80");
  await expect(group(page, "序列標註")).toHaveText(
    `序列標註—IAA 指標（自動選定）${SEQUENCE_METRIC}`,
  );
  await expect(group(page, "序列標註").getByRole("textbox")).toHaveCount(0);
});

test("[03-03-S151] 輸出類型全都還沒校準", async ({ page }) => {
  await leaderOn(page, "sequence_tagging");
  await expect(metricOf(page, "序列標註")).toHaveText(SEQUENCE_METRIC);
  await expect(sectionCard(page)).not.toContainText("門檻");

  await startEdit(page, "抽樣設定");

  await expect(group(page, "序列標註").getByText(SEQUENCE_METRIC)).toBeVisible();
  await expect(sectionCard(page).getByRole("group")).toHaveCount(1);
  await expect(sectionCard(page).getByRole("textbox")).toHaveCount(2);
  await expect(sectionCard(page)).not.toContainText("門檻");
});

test("自由文字沒有自動指標：檢視與編輯都寫由審核員評估，沒有輸入框", async ({ page }) => {
  await leaderOn(page, "free_text");
  await expect(metricOf(page, "自由文字")).toHaveText("不適用—由審核員評估");

  await startEdit(page, "抽樣設定");

  await expect(group(page, "自由文字").getByText("不適用—由審核員評估")).toBeVisible();
  await expect(group(page, "自由文字").getByRole("textbox")).toHaveCount(0);
});

test("[03-03-S148] 門檻填到 0 到 1 以外會被擋", async ({ page }) => {
  const task = await leaderOn(page, "entity_recognition", "relation_identification");
  const writes = countSamplingWrites(page, task.id);
  await startEdit(page, "抽樣設定");

  await threshold(page, "實體辨識").fill("1.5");
  await threshold(page, "關係識別").fill("-0.5");
  await cardButton(page, "儲存").click();

  await expect(threshold(page, "實體辨識")).toBeFocused();
  await expect(threshold(page, "實體辨識")).toHaveAccessibleDescription(
    "實體辨識：目標門檻要介於 0 到 1。",
  );
  await expect(threshold(page, "關係識別")).toHaveAccessibleDescription(
    "關係識別：目標門檻要介於 0 到 1。",
  );
  await expect(threshold(page, "關係識別")).toHaveValue("-0.5");
  expect(writes()).toBe(0);

  await threshold(page, "實體辨識").fill("0.9");
  await expect(threshold(page, "實體辨識")).not.toHaveAccessibleDescription(/目標門檻/);
  await threshold(page, "關係識別").fill(".6");
  await save(page);
  expect(await targetsOf(page, task.id)).toEqual({
    entity_recognition: 0.9,
    relation_identification: 0.6,
  });
});

test("[03-03-S91] 一次儲存是全有或全無: a valid sample count with a target threshold of 1.5 stores nothing", async ({
  page,
}) => {
  const task = await leaderOn(page, "entity_recognition");
  const before = await readSettings(page, task.id);
  const writes = countSamplingWrites(page, task.id);
  await startEdit(page, "抽樣設定");

  await page.getByRole("textbox", { name: "每回合抽樣筆數" }).fill("20");
  await threshold(page, "實體辨識").fill("1.5");
  await cardButton(page, "儲存").click();

  await expect(page.getByTestId("threshold-error")).toHaveText("實體辨識：目標門檻要介於 0 到 1。");
  await expect(cardButton(page, "儲存")).toBeVisible();
  expect(writes()).toBe(0);
  const after = await readSettings(page, task.id);
  expect(after.revision).toBe(before.revision);
  expect(after.sampling).toEqual(before.sampling);
});

test("[03-03-S359] 填的值照存：檢視取兩位小數，再編輯看到完整的值，清空就回到預設門檻", async ({
  page,
}) => {
  const task = await leaderOn(page, "entity_recognition", "relation_identification");
  await startEdit(page, "抽樣設定");
  await threshold(page, "實體辨識").fill("0.755");
  await save(page);

  await expect(metricOf(page, "實體辨識")).toHaveText(`${ENTITY_METRIC}（目標門檻 0.76）`);
  await startEdit(page, "抽樣設定");
  await expect(threshold(page, "實體辨識")).toHaveValue("0.755");
  // Changing only the sample count sends the stored threshold back unchanged.
  await page.getByRole("textbox", { name: "每回合抽樣筆數" }).fill("15");
  await save(page);
  expect((await targetsOf(page, task.id)).entity_recognition).toBe(0.755);

  await startEdit(page, "抽樣設定");
  await threshold(page, "實體辨識").fill("");
  await expect(threshold(page, "實體辨識")).toHaveAttribute("placeholder", "0.80");
  await save(page);
  await expect(metricOf(page, "實體辨識")).toHaveText(`${ENTITY_METRIC}（目標門檻 0.80）`);
  expect((await targetsOf(page, task.id)).entity_recognition).toBeNull();
});

test("[03-03-S353] 桌面一行兩組並與第一列切齊，手機一行一組，都不能左右捲", async ({ page }) => {
  await leaderOn(page, "entity_recognition", "relation_identification", "multi_dimension");
  expect((await rowsOf(sectionCard(page))).map((row) => row.label.replace("*必填", ""))).toEqual([
    "每回合抽樣筆數",
    "實體辨識",
    "關係識別",
    "多維度",
    "最少標記者數",
    "資料隔離狀態",
    "隔離異動",
  ]);
  await startEdit(page, "抽樣設定");
  const count = page.getByRole("textbox", { name: "每回合抽樣筆數" });
  const min = page.getByRole("textbox", { name: "最少標記者數" });
  const boxes = async () => ({
    count: await boxOf(count),
    min: await boxOf(min),
    entity: await boxOf(threshold(page, "實體辨識")),
    relation: await boxOf(threshold(page, "關係識別")),
    dimension: await boxOf(threshold(page, "多維度")),
    toggle: await boxOf(sectionCard(page).getByRole("switch")),
  });

  const wide = await boxes();
  expect(wide.min.y).toBeCloseTo(wide.count.y, 0);
  expect(wide.relation.y).toBeCloseTo(wide.entity.y, 0);
  for (const [upper, lower] of [
    [wide.count, wide.entity],
    [wide.min, wide.relation],
    [wide.count, wide.dimension],
  ] as const) {
    expect(lower.x).toBeCloseTo(upper.x, 0);
    expect(lower.width).toBeCloseTo(upper.width, 0);
    expect(lower.y).toBeGreaterThan(upper.y + upper.height);
  }
  expect(wide.dimension.y).toBeGreaterThan(wide.entity.y + wide.entity.height);
  expect(wide.toggle.y).toBeGreaterThan(wide.dimension.y + wide.dimension.height);
  await expectNoSideScroll(page);

  await page.setViewportSize(PHONE);
  await expect.poll(async () => (await boxes()).relation.x).toBeLessThan(PHONE.width / 2);
  const narrow = await boxes();
  const column = [narrow.count, narrow.min, narrow.entity, narrow.relation, narrow.dimension];
  column.forEach((box, index) => {
    expect(box.x).toBeCloseTo(narrow.count.x, 0);
    expect(box.width).toBeCloseTo(narrow.count.width, 0);
    const above = column[index - 1];
    if (above !== undefined) expect(box.y).toBeGreaterThan(above.y + above.height);
  });
  expect(narrow.toggle.y).toBeGreaterThan(narrow.dimension.y + narrow.dimension.height);
  await expectNoSideScroll(page);
});

test("門檻錯誤的樣式照設計 token，亮色與深色都是", async ({ page }) => {
  await leaderOn(page, "entity_recognition", "relation_identification");
  await startEdit(page, "抽樣設定");
  await threshold(page, "實體辨識").fill("1.5");
  await threshold(page, "關係識別").fill("2");
  await cardButton(page, "儲存").click();
  const errors = page.getByTestId("threshold-error");
  await expect(errors).toHaveCount(2);

  // The focused first field shows the shared focus ring, so the second shows the plain error look.
  await expectStyleInBothThemes(page, threshold(page, "關係識別"), {
    "border-top-width": "1px",
    "border-top-color": "var(--color-error)",
    "border-top-left-radius": "var(--radius-md)",
    "font-size": "var(--text-caption)",
    "background-color": "var(--color-white)",
    color: "var(--color-ink)",
  });
  await expectStyleInBothThemes(page, errors.first(), {
    "font-size": "var(--text-label)",
    "font-weight": "400",
    color: "var(--color-error)",
    "padding-left": "0px",
  });
  const field = await boxOf(threshold(page, "實體辨識"));
  const message = await boxOf(errors.first());
  // --space-sm; the prototype's 12px has no nearer token (P7).
  expect(message.y - (field.y + field.height)).toBeCloseTo(8, 0);
});

/** Adds the category 生成 and its output type in the basics and presses 「儲存」. */
async function addFreeText(page: Page): Promise<void> {
  await chooseSection(page, "基本資料");
  await startEdit(page, "基本資料");
  const basics = sectionCard(page);
  await basics.getByRole("checkbox", { name: "生成", exact: true }).click();
  await basics.getByRole("checkbox", { name: "自由文字", exact: true }).click();
  await cardButton(page, "儲存").click();
}

test("[03-03-S358] 改任務類型後門檻清回預設：先列在影響確認，再標「已重設為預設值」到下一次儲存抽樣設定", async ({
  page,
}) => {
  const task = await leaderOn(page, "entity_recognition", "relation_identification");
  await startEdit(page, "抽樣設定");
  await threshold(page, "實體辨識").fill("0.9");
  await threshold(page, "關係識別").fill("0.6");
  await save(page);

  await addFreeText(page);
  const dialog = impactDialog(page, "儲存會重設抽樣設定");
  await expect(dialog.getByRole("button", { name: "取消" })).toBeFocused();
  const rows = dialog.getByRole("row");
  await expect(rows.filter({ hasText: "目標門檻" })).toHaveText([
    "實體辨識 目標門檻0.900.80",
    "關係識別 目標門檻0.600.75",
  ]);
  const cell = rows.last().getByRole("cell").first();
  for (const viewport of [DESKTOP, PHONE]) {
    await page.setViewportSize(viewport);
    await expectStyleInBothThemes(page, dialog.getByRole("columnheader").first(), {
      "font-size": "var(--text-label)",
      "font-weight": "600",
      // The prototype's --color-text-soft is retired (P2), its 6px and 12px have no token (P4).
      color: "var(--color-ink-muted)",
      "background-color": "transparent",
      "padding-left": "0px",
      "padding-right": "var(--space-sm)",
      "padding-top": "var(--space-sm)",
      "border-bottom-width": "1px",
      "border-bottom-color": "var(--color-border)",
    });
    await expectStyleInBothThemes(page, dialog.locator("thead"), {
      "background-color": "transparent",
    });
    await expectStyleInBothThemes(page, cell, {
      "font-size": "var(--text-meta)",
      "font-weight": "400",
      color: "var(--color-ink)",
      "padding-left": "0px",
      "padding-right": "var(--space-sm)",
      "padding-top": "var(--space-sm)",
      "border-bottom-width": "1px",
      "border-bottom-color": "var(--color-border-muted)",
    });
    const region = dialog.getByRole("region");
    expect(await region.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
    const [name, current] = await Promise.all([
      boxOf(cell),
      boxOf(rows.last().getByRole("cell").nth(1)),
    ]);
    expect(name.width).toBeGreaterThan(current.width);
    // One line of 13px text and its padding: the setting's name does not wrap.
    expect(name.height).toBeLessThan(45);
  }
  await page.setViewportSize(DESKTOP);
  await dialog.getByRole("button", { name: "儲存並重設" }).click();
  await expect(toast(page).filter({ hasText: "基本資料已更新" })).toHaveCount(1);
  expect(await targetsOf(page, task.id)).toEqual({
    entity_recognition: null,
    relation_identification: null,
    free_text: null,
  });

  await chooseSection(page, "抽樣設定");
  await page.reload();
  await expect(metricOf(page, "實體辨識")).toHaveText(
    `${ENTITY_METRIC}（目標門檻 0.80）${RESET_TAG}`,
  );
  await expect(metricOf(page, "關係識別")).toContainText(`（目標門檻 0.75）${RESET_TAG}`);
  await expect(metricOf(page, "自由文字")).toHaveText("不適用—由審核員評估");
  const tagStyle = {
    // The sample count's tag is already a pill with 2px 8px (P5).
    "border-top-width": "1px",
    "border-top-color": "var(--color-warning-border)",
    "font-size": "var(--text-label)",
    "font-weight": "500",
    "background-color": "var(--color-warning-bg)",
    color: "var(--color-warning)",
    "padding-left": "8px",
  };
  const viewTag = metricOf(page, "實體辨識").getByTestId("sampling-reset-tag");
  for (const viewport of [DESKTOP, PHONE]) {
    await page.setViewportSize(viewport);
    await expectStyleInBothThemes(page, viewTag, tagStyle);
    await expectNoSideScroll(page);
  }

  await startEdit(page, "抽樣設定");
  const editTag = group(page, "實體辨識").getByTestId("sampling-reset-tag");
  for (const viewport of [PHONE, DESKTOP]) {
    await page.setViewportSize(viewport);
    await expectStyleInBothThemes(page, editTag, tagStyle);
    const [field, tag] = [await boxOf(threshold(page, "實體辨識")), await boxOf(editTag)];
    expect(tag.y).toBeGreaterThanOrEqual(field.y + field.height);
    expect(tag.x).toBeCloseTo(field.x, 0);
    expect(tag.width).toBeLessThan(field.width / 2);
  }
  await expect(group(page, "關係識別").getByTestId("sampling-reset-tag")).toHaveText(RESET_TAG);
  await expect(group(page, "自由文字").getByTestId("sampling-reset-tag")).toHaveCount(0);
  await save(page);
  await expect(page.getByTestId("sampling-reset-tag")).toHaveCount(0);
});

test("[03-03-S357] 等於預設或剛取消勾選的門檻被清掉時不列出也不標示", async ({ page }) => {
  const task = await leaderOn(
    page,
    "entity_recognition",
    "relation_identification",
    "multi_dimension",
  );
  await startEdit(page, "抽樣設定");
  await threshold(page, "實體辨識").fill("0.8");
  await threshold(page, "關係識別").fill("0.6");
  await threshold(page, "多維度").fill("0.5");
  await save(page);

  await chooseSection(page, "基本資料");
  await startEdit(page, "基本資料");
  // Its output type goes with the category: 回歸 offers a choice of one.
  await sectionCard(page).getByRole("checkbox", { name: "回歸", exact: true }).click();
  await cardButton(page, "儲存").click();
  const dialog = impactDialog(page, "儲存會重設抽樣設定");
  await expect(dialog.getByRole("row").filter({ hasText: "目標門檻" })).toHaveText([
    "關係識別 目標門檻0.600.75",
  ]);
  await dialog.getByRole("button", { name: "儲存並重設" }).click();
  await expect(toast(page).filter({ hasText: "基本資料已更新" })).toHaveCount(1);

  expect((await targetsOf(page, task.id)).entity_recognition).toBeNull();
  await chooseSection(page, "抽樣設定");
  await expect(metricOf(page, "實體辨識")).toHaveText(`${ENTITY_METRIC}（目標門檻 0.80）`);
  await expect(metricOf(page, "關係識別")).toContainText(RESET_TAG);
});

/** The three choices of the task type, each changed alone in the basics editor. */
const TYPE_CHANGES: {
  name: string;
  samplingValue: number;
  change: (page: Page) => Promise<void>;
}[] = [
  {
    name: "只改大分類",
    // 生成 suggests 18% of the 100 records, more than 序列's 15%.
    samplingValue: 18,
    change: async (page) => {
      await sectionCard(page).getByRole("checkbox", { name: "生成", exact: true }).click();
    },
  },
  {
    name: "只改輸入類型",
    samplingValue: 15,
    change: async (page) => {
      await sectionCard(page).getByRole("radio", { name: "項目對", exact: true }).click();
      // An item pair needs two input columns.
      await sectionCard(page)
        .getByRole("combobox", { name: "角色：channel" })
        .selectOption("input");
    },
  },
  {
    name: "只改輸出類型",
    samplingValue: 15,
    change: async (page) => {
      await sectionCard(page).getByRole("checkbox", { name: "序列標註", exact: true }).click();
    },
  },
];

test("[03-03-S356] 改任務類型的任何一組都會重設抽樣筆數與目標門檻", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("目標門檻旅程"));
  for (const { name, samplingValue, change } of TYPE_CHANGES) {
    await test.step(name, async () => {
      const task = await createConfiguredTask(
        page,
        taskWithOutputs("entity_recognition", "relation_identification"),
      );
      await openSettings(page, task, "抽樣設定");
      await startEdit(page, "抽樣設定");
      await page.getByRole("textbox", { name: "每回合抽樣筆數" }).fill("40");
      await threshold(page, "實體辨識").fill("0.9");
      await threshold(page, "關係識別").fill("0.6");
      await save(page);

      await chooseSection(page, "基本資料");
      await startEdit(page, "基本資料");
      await change(page);
      await cardButton(page, "儲存").click();
      await impactDialog(page, "儲存會重設抽樣設定")
        .getByRole("button", { name: "儲存並重設" })
        .click();
      await expect(toast(page).filter({ hasText: "基本資料已更新" })).toHaveCount(1);

      const { sampling } = (await readSettings(page, task.id)) as {
        sampling: { samplingValue: number };
      };
      expect(sampling.samplingValue).toBe(samplingValue);
      expect(await targetsOf(page, task.id)).toMatchObject({
        entity_recognition: null,
        relation_identification: null,
      });
    });
  }
});
