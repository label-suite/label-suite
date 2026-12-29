/**
 * How the dataset screens are laid out (dataset-classify tasks 13.2; ui-design
 * §版面與控制項對照), measured in a real browser at 1440, 768 and 390 pixels. New
 * Task's second step is compared with the approved picture, the task detail
 * with the prototype and its supplement; what only a person can judge is in
 * the change's acceptance report. Waits are web-first assertions.
 */
import type { Locator, Page } from "@playwright/test";

import { gate } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import {
  addFiles,
  datasetFile,
  editDataset,
  importedFile,
  messages,
  saveDataset,
} from "../shared/task-dataset.ts";
import { nextStep, openDetail } from "../shared/task-detail-page.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { boxOf, expectNoSideScroll, member } from "../shared/task-list-page.ts";
import {
  action,
  classification,
  completeClassification,
  fillStepOne,
  fileInput,
  kindOf,
  openNew,
  steps,
} from "../shared/task-new-page.ts";
import {
  SINGLE_OUTPUT,
  cardButton,
  createDatasetTask,
  settingsApi,
} from "../shared/task-settings.ts";
import { createOldDraft, journeyTag, type TestTask } from "../shared/tasks.ts";
import { addTeam } from "../shared/trial-rounds.ts";

test.describe.configure({ timeout: 120_000 });

const DESKTOP = { width: 1440, height: 900 };
const TABLET = { width: 768, height: 1024 };
const PHONE = { width: 390, height: 844 };
const ORDINARY = "feedback_2026-12-20.json";
const LONG = `${"很長的檔名".repeat(12)}.json`;

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

/** The computed colour of a design token. */
async function token(page: Page, name: string): Promise<string> {
  return page.evaluate((value) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${value})`;
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, name);
}

/** `lower` starts at or under the end of `upper`, once the page has settled after a resize. */
async function expectBelow(lower: Locator, upper: Locator): Promise<void> {
  await expect(async () => {
    const [a, b] = [await boxOf(upper), await boxOf(lower)];
    expect(b.y).toBeGreaterThanOrEqual(a.y + a.height - 0.5);
  }).toPass({ timeout: 5_000 });
}

/** A leader at 1440 with a draft whose one imported file has a long name. */
async function leader(page: Page): Promise<TestTask> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("資料集版面旅程"));
  return createDatasetTask(page, SINGLE_OUTPUT, messages(100, "原本"), {}, LONG);
}

test("資料集與欄位預覽（編輯）: the area above the rows, the imported row neutral, names whole at 768 and on a phone", async ({
  page,
}) => {
  const task = await leader(page);
  await editDataset(page, task);
  await addFiles(page, datasetFile(ORDINARY, messages(20, "新")));
  const zone = page.getByTestId("dataset-drop-zone");
  const imported = importedFile(page, LONG);
  const added = page.getByTestId("dataset-file-row");
  const source = page.getByTestId("record-source-bar");
  const table = page.getByTestId("field-preview-table");

  for (const viewport of [DESKTOP, TABLET, PHONE]) {
    await page.setViewportSize(viewport);
    await expectBelow(imported, zone);
    await expectBelow(added, imported);
    await expectBelow(table, source);
    await expectBelow(page.getByTestId("list-title-preview"), table);
    await expectBelow(classification(page), page.getByTestId("list-title-preview"));
    await expectNoSideScroll(page);
    const name = imported.getByTitle(LONG, { exact: true });
    const [nameBox, sizeBox, removeBox, rowBox] = [
      await boxOf(name),
      await boxOf(imported.getByText(/已匯入/).first()),
      await boxOf(imported.getByRole("button")),
      await boxOf(imported),
    ];
    expect(removeBox.x + removeBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width);
    if (viewport !== DESKTOP) {
      // Beside the size a name would keep one letter at 768 (ui-design W16).
      const ordinary = added.getByText(ORDINARY, { exact: true });
      expect(await ordinary.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(sizeBox.y).toBeGreaterThanOrEqual(nameBox.y + nameBox.height - 0.5);
      expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    } else {
      expect(sizeBox.x).toBeGreaterThanOrEqual(nameBox.x + nameBox.width - 0.5);
      expect(sizeBox.x + sizeBox.width).toBeLessThanOrEqual(removeBox.x);
      expect(await name.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    }
  }
  await expect(imported.getByRole("button")).toHaveCount(1);
  await expect(added.getByRole("button", { name: "預覽資料集" })).toBeVisible();
  await expect(imported).toHaveCSS("border-top-color", await token(page, "--color-border"));
  await expect(imported).toHaveCSS("background-color", await token(page, "--color-slate-50"));
});

test("欄位分類（任務詳情）: no apply button for one file, a table on a desktop and a block per column below 640px", async ({
  page,
}) => {
  const task = await leader(page);
  await editDataset(page, task);
  await fileInput(page).setInputFiles([datasetFile("new.json", messages(20, "新"))]);
  const area = classification(page);
  const head = area.getByRole("columnheader", { name: "用途", exact: true });
  await expect(area.getByRole("button", { name: "把這份分類套用到其他檔案" })).toHaveCount(0);

  const cell = kindOf(page, "message");
  const name = area.getByRole("row").nth(1).getByText("message", { exact: true });
  expect((await boxOf(head)).height).toBeGreaterThan(10);
  expect((await boxOf(cell)).x).toBeGreaterThan((await boxOf(name)).x + 200);
  await expect(cell).toHaveCSS("border-top-color", await token(page, "--color-error"));
  await expectBelow(page.getByRole("group", { name: /^任務類型/ }), area);

  for (const viewport of [TABLET, PHONE]) {
    await page.setViewportSize(viewport);
    await expectBelow(cell, name);
    expect((await boxOf(cell)).width).toBeGreaterThan((await boxOf(area)).width * 0.8);
    await expectNoSideScroll(page);
  }
});

test("等待說明: at the right under the title row on a desktop, at the left on a phone, never over a button", async ({
  page,
}) => {
  const task = await leader(page);
  const held = gate();
  await page.route(
    (url) => url.pathname === settingsApi(task.id, "task-dataset"),
    async (route) => {
      if (route.request().method() === "PUT") await held.opened;
      await route.fallback();
    },
  );
  await editDataset(page, task);
  await addFiles(page, datasetFile("new.json", messages(20, "新")));
  await saveDataset(page);

  const note = page.getByText(/^正在上傳並匯入資料集/);
  await expect(note).toBeVisible();
  for (const [viewport, align] of [
    [DESKTOP, "right"],
    [PHONE, "left"],
  ] as const) {
    await page.setViewportSize(viewport);
    await expect(note).toHaveCSS("text-align", align);
    await expectBelow(note, cardButton(page, "儲存中…"));
    await expectNoSideScroll(page);
  }
  held.open();
  await expect(cardButton(page, "儲存中…")).toHaveCount(0);
});

test("舊草稿: the note between the label and the upload area, which turns red without a file", async ({
  page,
}) => {
  const owner = member("舊草稿版面旅程");
  const task = createOldDraft(owner, `舊草稿 ${journeyTag()}`);
  await page.setViewportSize(DESKTOP);
  await signIn(page, owner);
  await editDataset(page, task);
  const note = page.getByRole("note").filter({ hasText: "這個任務還沒有資料集" });
  const zone = page.getByTestId("dataset-drop-zone");

  for (const viewport of [DESKTOP, TABLET, PHONE]) {
    await page.setViewportSize(viewport);
    await expectBelow(note, page.getByTestId("dataset-label"));
    await expectBelow(zone, note);
    await expectNoSideScroll(page);
  }
  await expect(page.getByTestId("field-preview-table")).toHaveCount(0);
  await cardButton(page, "儲存").click();
  await expect(zone).toHaveCSS("border-top-color", await token(page, "--color-error"));
});

test("發布被擋: the red note under the button and over the conditions, whole at three widths and in the dark", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("發布被擋版面旅程"));
  const records = Array.from({ length: 100 }, (_, index) => ({
    message: `第 ${String(index + 1)} 則`,
    channel: "chat",
    gold: index < 60 ? "" : "refund",
    split: index < 60 ? "test" : "train",
  }));
  const task = await createDatasetTask(
    page,
    { ...SINGLE_OUTPUT, fieldRoles: { message: "input", channel: "evidence" }, samplingValue: 10 },
    records,
    { answer: "gold", split: "split" },
  );
  await addTeam(page, task.id);
  await openDetail(page, task.id, task.name);
  const publish = nextStep(page).getByRole("button", { name: "新增試標回合 R1" });
  await publish.click();
  const note = nextStep(page).getByTestId("missing-answer-alert");
  const condition = nextStep(page).getByTestId("condition-status").first();

  for (const viewport of [DESKTOP, TABLET, PHONE]) {
    await page.setViewportSize(viewport);
    await expectBelow(note, publish);
    await expectBelow(condition, note);
    await expectNoSideScroll(page);
  }
  // The whole width inside the card: as wide as the note, which spans it.
  await expect(async () => {
    const [button, full] = [await boxOf(publish), await boxOf(note)];
    expect(Math.abs(button.width - full.width)).toBeLessThanOrEqual(1);
  }).toPass({ timeout: 5_000 });
  await expect(note).toHaveCSS("background-color", await token(page, "--color-error-bg"));
  await page.setViewportSize(DESKTOP);
  await page.getByRole("banner").getByRole("button", { name: "切換為深色模式" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(note).toHaveCSS("background-color", await token(page, "--color-error-bg"));
});

test("第二步: five steps in a row, the files side by side on a desktop and stacked on a phone", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("欄位分類版面旅程"));
  await openNew(page);
  // 「text」 is a name the page takes for the input by itself.
  const texts = (tag: string) =>
    Array.from({ length: 20 }, (_, index) => ({ text: `${tag} ${String(index)}` }));
  await fillStepOne(page, datasetFile("one.json", texts("一")));
  await fileInput(page).setInputFiles([datasetFile("two.json", texts("二"))]);
  await expect(page.locator("[data-testid='dataset-file-row'][data-status='ready']")).toHaveCount(
    2,
  );
  await action(page, "下一步").click();
  const [first, second] = [0, 1].map((n) => page.getByTestId("classification-file").nth(n));
  if (first === undefined || second === undefined) throw new Error("two files expected");
  await expect(second).toBeVisible();

  const items = steps(page).getByRole("listitem");
  await expect(items).toHaveCount(5);
  for (const viewport of [DESKTOP, TABLET, PHONE]) {
    await page.setViewportSize(viewport);
    // A new window width moves the page a moment later, maybe between two measurements.
    await expect(async () => {
      const tops = new Set<number>();
      for (const item of await items.all()) tops.add(Math.round((await boxOf(item)).y));
      expect(tops.size).toBe(1);
      await expectNoSideScroll(page);
      const [a, b] = [await boxOf(first), await boxOf(second)];
      if (viewport === PHONE) {
        expect(b.y).toBeGreaterThanOrEqual(a.y + a.height);
        expect(a.width).toBeCloseTo(b.width, 0);
      } else expect(b.y).toBeCloseTo(a.y, 0);
    }).toPass({ timeout: 5_000 });
  }
  await expect(first).toHaveCSS("border-top-color", await token(page, "--color-primary"));
  await expect(action(page, "下一步")).toBeDisabled();
});

test("進度指示（英文）: beside the open sidebar the names wrap, whole and in one row, and no step scrolls sideways", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("英文進度指示旅程"));
  await openNew(page);
  await fillStepOne(
    page,
    datasetFile(
      "one.json",
      Array.from({ length: 20 }, (_, index) => ({ text: `第 ${String(index)} 句` })),
    ),
  );
  const list = page.locator("ol").filter({ has: page.locator("li[aria-current='step']") });
  const items = list.locator("li:not([aria-hidden])");

  for (let step = 0; step < 5; step += 1) {
    if (step === 2) await completeClassification(page);
    if (step > 0) await action(page, "下一步").click();
    await expect(items.nth(step)).toHaveAttribute("aria-current", "step");
    await switchLanguage(page, "en");
    for (const width of [768, 800]) {
      await page.setViewportSize({ width, height: 1024 });
      await expect(async () => {
        const [scroll, client] = await page.evaluate(() => [
          document.documentElement.scrollWidth,
          document.documentElement.clientWidth,
        ]);
        expect(scroll, `step ${String(step + 1)} at ${String(width)}`).toBe(client);
      }).toPass({ timeout: 5_000 });
      const whole = await items.evaluateAll((each) =>
        each.every((item) => item.scrollWidth <= item.clientWidth),
      );
      expect(whole).toBe(true);
      const tops = await items.evaluateAll((each) =>
        each.map((item) => Math.round(item.getBoundingClientRect().top)),
      );
      expect(new Set(tops).size).toBe(1);
    }
    await switchLanguage(page, "zh-TW");
  }
});
