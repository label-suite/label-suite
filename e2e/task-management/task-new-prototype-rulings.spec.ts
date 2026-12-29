/**
 * What the maintainer decided to take over from the prototype on New Task
 * (#1515; specs task-creation and task-label-config of
 * task-management-ten-differences), measured in a real browser: marks of a type
 * the settings do not have, cards without a shadow, the width of a preview cell,
 * the button that adds a dimension and the one that keeps editing. The task
 * detail edits with the same parts, so three of them are measured there too.
 * Every record is made up. Real backend and Vite dev server.
 */
import type { Locator, Page } from "@playwright/test";

import { gate } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { datasetUpload, type UploadPayload } from "../shared/fixtures/task-new-datasets.ts";
import { markedRows, measureLook } from "../shared/label-preview-styles.ts";
import { inEachView, openDialog, switchLanguage } from "../shared/prototype-look.ts";
import {
  DESKTOP,
  PHONE,
  boxOf,
  expectNoSideScroll,
  member,
  openList,
  rowOf,
} from "../shared/task-list-page.ts";
import {
  NEW_PATH,
  action,
  nameField,
  openNew,
  reachLabelConfig,
  roleOf,
  toLabelConfig,
  upload,
  type Chips,
} from "../shared/task-new-page.ts";
import {
  DIMENSIONS_PREVIEW,
  SINGLE_OUTPUT,
  TREE_PREVIEW,
  createConfiguredTask,
  createDatasetTask,
  openSettings,
  startEdit,
} from "../shared/task-settings.ts";
import { closeTab } from "../shared/workspace-tabs.ts";

// Each part is measured in two widths, and in two themes or languages.
test.describe.configure({ timeout: 120_000 });

const THEMES = ["light", "dark"] as const;
const AA = 4.5;
const ADD_DIMENSION = /^(新增維度|Add dimension)$/;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("原型裁定負責人"));
});

/** Shows the page in a theme and waits until it is drawn. */
async function showTheme(page: Page, colorScheme: (typeof THEMES)[number]): Promise<void> {
  await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
}

/** `rows` as a dataset file. */
function jsonUpload(rows: readonly Record<string, unknown>[]): UploadPayload {
  return {
    name: "rulings.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(rows)),
  };
}

/** The colour of an element's text as painted, and its WCAG contrast on what is painted behind it. */
function painted(part: Locator): Promise<{ color: string; contrast: number }> {
  return part.evaluate((element) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d")!;
    const pixel = () => [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
    const paint = (color: string) => {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    };
    const grounds: string[] = [];
    for (let each: Element | null = element; each !== null; each = each.parentElement) {
      grounds.unshift(getComputedStyle(each).backgroundColor);
    }
    grounds.forEach(paint);
    const behind = pixel();
    const color = getComputedStyle(element).color;
    paint(color);
    const luminance = (channels: number[]) => {
      const [red, green, blue] = channels.map((channel) => {
        const share = channel / 255;
        return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
    };
    const [low, high] = [luminance(behind), luminance(pixel())].sort((a, b) => a - b);
    return { color, contrast: (high! + 0.05) / (low! + 0.05) };
  });
}

test("類型不在設定裡；後來加了那個類型: one readable grey in both themes, no type added, and the type's own colour once it is there", async ({
  page,
}) => {
  const text = "病人胸口疼痛三天，診斷為心絞痛";
  const span = (part: string, label: string) => {
    const start = text.indexOf(part);
    return { start, end: start + part.length, text: part, label };
  };
  const spans = [span("胸口", "BODY"), span("疼痛", "SYMP"), span("心絞痛", "DISE")];
  await openNew(page);
  await nameField(page).fill("不在設定裡的類型");
  await upload(page, jsonUpload([1, 2, 3].map((id) => ({ id, text, spans }))));
  await page.getByRole("checkbox", { name: "序列", exact: true }).click();
  await page.getByRole("checkbox", { name: "實體辨識", exact: true }).click();
  await page.getByRole("radio", { name: "單一項目" }).click();
  await roleOf(page, "text").selectOption("input");
  await roleOf(page, "spans").selectOption("output");
  await toLabelConfig(page);

  const marks = page.getByTestId("sequence-span");
  const names = markedRows(page).locator("> span:first-child");
  await expect(marks).toHaveText(["胸口", "疼痛", "心絞痛"]);
  await expect(names).toHaveText(["BODY", "SYMP", "DISE"]);
  for (const theme of THEMES) {
    await showTheme(page, theme);
    const colors = new Set<string>();
    for (const each of await marks.all()) {
      const { color, contrast } = await painted(each);
      expect(contrast, `${theme}, in the text`).toBeGreaterThanOrEqual(AA);
      colors.add(color);
    }
    for (const each of await names.all()) {
      expect((await painted(each)).contrast, `${theme}, in the list`).toBeGreaterThanOrEqual(AA);
      colors.add(await each.evaluate((element) => getComputedStyle(element).backgroundColor));
    }
    expect([...colors], `${theme}, one grey`).toHaveLength(1);
  }
  await showTheme(page, "light");
  for (const type of ["BODY", "SYMP", "DISE"]) {
    await expect(page.getByRole("button", { name: type, exact: true })).toHaveCount(0);
  }
  await expect(page.getByRole("textbox", { name: /^實體類型 / })).toHaveCount(3);

  const { color: grey } = await painted(marks.nth(1));
  await page.getByRole("button", { name: "新增實體類型" }).click();
  await page.getByRole("textbox", { name: "實體類型 4" }).fill("BODY");

  await expect.poll(async () => (await painted(marks.nth(0))).color).not.toBe(grey);
  expect((await painted(marks.nth(1))).color).toBe(grey);
  expect((await painted(marks.nth(2))).color).toBe(grey);
});

/** The card has its frame and no shadow, in both themes. */
async function expectFlatCard(page: Page, card: Locator): Promise<void> {
  for (const theme of THEMES) {
    await showTheme(page, theme);
    await expect(card).toHaveCSS("border-top-width", "1px");
    await expect(card).toHaveCSS("border-top-style", "solid");
    // Tailwind writes "no shadow" as layers of no size and no colour.
    await expect(card).toHaveCSS(
      "box-shadow",
      /^(none|rgba\(0, 0, 0, 0\) 0px 0px 0px 0px(, rgba\(0, 0, 0, 0\) 0px 0px 0px 0px)*)$/,
    );
  }
  await showTheme(page, "light");
}

test("每一步的卡片都沒有陰影: the skeleton and the five steps", async ({ page }) => {
  const options = gate();
  await page.route("**/api/v1/task-creation-options", async (route) => {
    await options.opened;
    await route.continue();
  });
  const cardOf = (name: string) =>
    page
      .locator("[data-slot=card]")
      .filter({ has: page.getByRole("heading", { level: 2, name, exact: true }) })
      .first();
  await page.goto(NEW_PATH);
  await expectFlatCard(page, page.getByTestId("task-new-skeleton").locator("[data-slot=card]"));
  options.open();

  await expectFlatCard(page, cardOf("基本資料"));
  await nameField(page).fill("沒有陰影");
  await upload(page, datasetUpload("array"));
  await page.getByRole("checkbox", { name: "分類" }).click();
  await page.getByRole("radio", { name: "單一標籤" }).click();
  await page.getByRole("radio", { name: "單一項目" }).click();
  await action(page, "下一步").click();
  await expectFlatCard(page, cardOf("欄位分類"));
  await action(page, "上一步").click();
  await toLabelConfig(page);
  await expectFlatCard(page, cardOf("標記設定檔"));
  await action(page, "下一步").click();
  await expectFlatCard(page, cardOf("啟動設定"));
  await action(page, "下一步").click();
  await expectFlatCard(page, cardOf("標記說明"));
});

const LONG = "這次手術非常成功，主治醫師技術精湛，術後恢復也很順利，非常感謝整個團隊的照顧。";
/** Records with a text a cell of 320px holds, and more long ones than a wide window has room for. */
const WIDE = [1, 2, 3].map((id) => ({
  text: "這次手術非常成功，術後恢復也順利。",
  long: LONG,
  longer: LONG,
  longest: LONG,
  note: LONG,
  id,
}));

/** The first record's cells: the short text whole, the long one cut at 320px, the last within reach. */
async function expectCells(page: Page): Promise<void> {
  const table = page.getByTestId("field-preview-table");
  const cells = table.getByRole("row").nth(1).getByRole("cell");
  await expect(cells.first()).toBeVisible();
  const isCut = (cell: Locator) =>
    cell.evaluate((element) => element.scrollWidth > element.clientWidth);
  const [short, long] = [cells.nth(0), cells.nth(1)];
  // Wider than the 240px a cell had before, so the old width would cut it.
  expect((await boxOf(short)).width).toBeGreaterThan(240);
  expect(await isCut(short), "the short text is whole").toBe(false);
  expect(Math.round((await boxOf(long)).width)).toBe(320);
  expect(await isCut(long), "the long text is cut").toBe(true);
  await expect(long).toHaveCSS("text-overflow", "ellipsis");
  const last = cells.last();
  await expect(async () => {
    await last.scrollIntoViewIfNeeded();
    const [frame, box] = [await boxOf(table.locator("xpath=..")), await boxOf(last)];
    expect(box.x).toBeGreaterThanOrEqual(frame.x - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width + 1);
  }).toPass({ timeout: 5_000 });
  await expectNoSideScroll(page);
}

test("欄位預覽放得下一句話: up to 320px, and only the table scrolls", async ({ page }) => {
  await openNew(page);
  await upload(page, jsonUpload(WIDE));

  await inEachView(page, () => expectCells(page));
});

/** The button is as wide as the cards above it, its icon and its words at the left. */
async function expectAddButton(page: Page): Promise<void> {
  const card = page.getByTestId("regression-dimension-settings-card").first();
  const add = page.getByRole("button", { name: ADD_DIMENSION });
  await expect(add).toBeVisible();
  // A new window width moves the page a moment later, maybe between two measurements.
  await expect(async () => {
    const [above, box] = [await boxOf(card), await boxOf(add)];
    expect(Math.abs(box.x - above.x)).toBeLessThan(1);
    expect(Math.abs(box.width - above.width)).toBeLessThan(1);
    const icon = await boxOf(add.locator("svg"));
    expect(icon.x - box.x).toBeLessThan(16);
  }).toPass({ timeout: 5_000 });
  await expectNoSideScroll(page);
}

const DIMENSIONS: Chips = [["回歸", "radio", "多維度"]];

test("新增維度和卡片同寬: as wide as the cards at both widths", async ({ page }) => {
  await openNew(page);
  await reachLabelConfig(page, DIMENSIONS, datasetUpload("array"));

  await inEachView(page, () => expectAddButton(page));
});

test("離開確認的繼續編輯: looks like the cancel button of the delete dialog, keeps the focus and the text", async ({
  page,
}) => {
  const task = await createConfiguredTask(page, SINGLE_OUTPUT);
  await openList(page);
  await rowOf(page, task.name).getByRole("button", { name: /^刪除/ }).click();
  const { panel, buttons } = openDialog(page);
  await expect(buttons.first()).toHaveText("取消");
  const { cancel } = await measureLook({ cancel: buttons.first() });
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);

  await openNew(page);
  await nameField(page).fill("還沒寫完");
  const field = page.getByRole("textbox", { name: /^(任務名稱|Task name)$/ });
  const expectKeep = async () => {
    const [keep, leave] = [buttons.first(), buttons.last()];
    await expect(keep).toHaveText(/^(繼續編輯|Keep editing)$/);
    await expect(keep).toBeFocused();
    expect((await measureLook({ keep })).keep).toEqual(cancel);
    const [left, right] = [await boxOf(keep), await boxOf(leave)];
    expect(Math.abs(left.y - right.y)).toBeLessThan(1);
    expect(left.x + left.width).toBeLessThanOrEqual(right.x);
    await keep.click();
    await expect(panel).toHaveCount(0);
    await expect(field).toHaveValue("還沒寫完");
  };
  await inEachView(page, async () => {
    await page.getByRole("button", { name: /^(取消|Cancel)$/ }).click();
    await expectKeep();
  });
  await page.setViewportSize(DESKTOP);
  await closeTab(page, "新增任務");
  await expectKeep();
});

test("任務詳情的編輯設定相同: the help of the label options, the width of a cell and of the add button", async ({
  page,
}) => {
  const tree = await createConfiguredTask(page, TREE_PREVIEW);
  await openSettings(page, tree, "標記設定");
  await startEdit(page, "標記設定");
  const help = page.getByRole("button", { name: "說明：標籤選項", exact: true });
  await help.hover();
  await expect(page.getByRole("tooltip")).toHaveText(
    "所有層級皆可選 — 父、子標籤可分別勾選，系統會保留其分類位置。",
  );

  const dimensions = await createConfiguredTask(page, DIMENSIONS_PREVIEW);
  await openSettings(page, dimensions, "標記設定");
  await startEdit(page, "標記設定");
  for (const size of [DESKTOP, PHONE]) {
    await page.setViewportSize(size);
    await expectAddButton(page);
  }

  await page.setViewportSize(DESKTOP);
  const wide = await createDatasetTask(
    page,
    {
      ...SINGLE_OUTPUT,
      datasetRecordCount: WIDE.length,
      samplingValue: WIDE.length - 1,
      fieldRoles: {
        text: "input",
        long: "evidence",
        longer: "unused",
        longest: "unused",
        note: "unused",
        id: "unused",
      },
    },
    WIDE,
  );
  await openSettings(page, wide);
  await startEdit(page, "基本資料");
  await expectCells(page);
  await switchLanguage(page, "en");
  await expectCells(page);
});
