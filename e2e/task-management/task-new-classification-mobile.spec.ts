/**
 * 「欄位分類」 on a phone, on a tablet with the sidebar open, with the keyboard
 * only and in the dark theme (dataset-classify tasks 11.3; spec
 * dataset-classification 「窄螢幕與鍵盤也完成得了欄位分類」; ui-design
 * §版面與控制項對照). Every value is made up.
 */
import type { Locator, Page } from "@playwright/test";

import { lowContrast } from "../shared/contrast.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { recordsUpload, type UploadPayload } from "../shared/fixtures/task-new-datasets.ts";
import {
  PHONE,
  boxOf,
  expectNoOverlap,
  expectNoSideScroll,
  mainNav,
  member,
  toast,
} from "../shared/task-list-page.ts";
import {
  action,
  attachEvidence,
  banner,
  classification,
  classificationFile,
  kindOf,
  openNew,
  reachClassification,
  reviewOf,
  steps,
} from "../shared/task-new-page.ts";

test.describe.configure({ timeout: 120_000 });

const WINDOW = { width: 1440, height: 900 };
const TABLET = { width: 768, height: 1024 };
/** A column name of 80 letters without a space. */
const LONG_COLUMN = "annotationreference".repeat(5).slice(0, 80);
const PDF = Buffer.from("%PDF-1.4\n% synthetic review record\n");

/** `name` with `id`, `text`, `gold_label` and the long column. */
function dataset(name: string): UploadPayload {
  return recordsUpload(5, { gold_label: "pos", [LONG_COLUMN]: "編造的內容" }, name);
}

async function arrive(page: Page, viewport: typeof PHONE): Promise<void> {
  await page.setViewportSize(viewport);
  await signIn(page, member("窄螢幕分類旅程"));
  await openNew(page);
}

/** The row of `column`. */
function rowOf(page: Page, column: string): Locator {
  return page
    .getByTestId("classification-row")
    .filter({ has: page.getByRole("combobox", { name: `${column} 的分類`, exact: true }) });
}

/** Each column is one block: its name, first value, role and a select as wide as the block. */
async function expectBlocks(page: Page, columns: readonly string[]): Promise<void> {
  for (const column of columns) {
    const row = rowOf(page, column);
    const cells = [row.getByRole("rowheader"), ...(await row.getByRole("cell").all())];
    const boxes = await Promise.all(cells.map(boxOf));
    expect(boxes).toHaveLength(4);
    for (const [index, box] of boxes.slice(1).entries()) {
      const above = boxes[index];
      expect(box.y).toBeGreaterThanOrEqual((above?.y ?? 0) + (above?.height ?? 0));
    }
    await expect(row.getByRole("rowheader")).toContainText(column);
    await expect(row.getByText("第一筆", { exact: true })).toBeVisible();
    await expect(row.getByText("用途", { exact: true })).toBeVisible();
    const block = await boxOf(row);
    const select = await boxOf(kindOf(page, column));
    // The block's own padding is all that is left beside the select.
    expect(block.width - select.width).toBeLessThanOrEqual(40);
    expect(select.x + select.width).toBeLessThanOrEqual(block.x + block.width);
  }
}

/** The table's header is only for screen readers: a single hidden pixel. */
async function expectNoHeader(page: Page): Promise<void> {
  const header = classification(page).getByRole("rowgroup").first();
  await expect(header.getByRole("columnheader")).toHaveCount(4);
  expect((await boxOf(header)).height).toBeLessThanOrEqual(1);
}

test("[03-02-S255] 手機完成得了欄位分類: two files at 390, on to the created task, and no side scroll", async ({
  page,
}) => {
  await arrive(page, PHONE);
  await reachClassification(page, "手機的任務", dataset("a.json"), dataset("b.json"));

  await expect(steps(page).locator("li[data-state]")).toHaveCount(5);
  await expectNoSideScroll(page);
  await expectBlocks(page, ["id", "text", "gold_label", LONG_COLUMN]);
  await expectNoHeader(page);
  const first = await boxOf(classificationFile(page, "a.json"));
  const second = await boxOf(classificationFile(page, "b.json"));
  expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
  expect(second.width).toBeCloseTo(first.width, 0);
  expect(first.width).toBeCloseTo((await boxOf(classification(page))).width, 0);
  await expect(banner(page)).toBeVisible();

  for (const file of ["a.json", "b.json"]) {
    await classificationFile(page, file).click();
    await kindOf(page, "id").selectOption({ label: "可公開" });
    await kindOf(page, "text").selectOption({ label: "可公開" });
    await kindOf(page, "gold_label").selectOption({ label: "受保護：標準答案" });
    await kindOf(page, LONG_COLUMN).selectOption({ label: "受保護：個資或其他" });
    const form = reviewOf(page, file);
    await form.getByRole("radio", { name: "有，相關欄位都已標成受保護" }).check();
    await form.getByRole("textbox", { name: "審查依據" }).fill("編造的資料，逐筆看過。");
    await attachEvidence(page, `${"long-document-name-".repeat(5)}.pdf`, PDF);
    await expectNoSideScroll(page);
  }
  await expect(classificationFile(page, "b.json")).toContainText("4 欄都已分類・審查完成");
  await expect(banner(page)).toHaveText("");

  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeFocused();
  await expectNoSideScroll(page);
  await action(page, "下一步").click();
  await page.getByRole("spinbutton", { name: "每回合抽樣筆數" }).fill("2");
  await expectNoSideScroll(page);
  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "標記說明" })).toBeVisible();
  await expectNoSideScroll(page);
  await action(page, "建立任務").click();
  await expect(toast(page)).toContainText("任務建立成功");
});

test("768，側欄展開: a block per column, the step names apart, the review stacked, no side scroll", async ({
  page,
}) => {
  await arrive(page, TABLET);
  await reachClassification(page, "平板的任務", dataset("a.json"), dataset("b.json"));

  // The sidebar is open: its links show their names beside the page.
  const link = mainNav(page).getByRole("link", { name: "任務管理" });
  await expect(link.getByText("任務管理")).toBeVisible();
  const nav = await boxOf(link);
  expect(nav.x + nav.width).toBeLessThanOrEqual((await boxOf(classification(page))).x);

  await expectBlocks(page, ["id", "text", "gold_label", LONG_COLUMN]);
  await expectNoHeader(page);
  await expectNoOverlap(
    ["基本資料", "欄位分類", "標記設定檔", "啟動設定", "標記說明"].map((name) =>
      steps(page).getByText(name, { exact: true }),
    ),
  );
  const form = reviewOf(page, "a.json");
  const outcome = await boxOf(form.getByRole("radio").last());
  const basis = await boxOf(form.getByRole("textbox", { name: "審查依據" }));
  const choose = await boxOf(form.getByRole("button", { name: /選擇檔案/ }));
  expect(basis.y).toBeGreaterThan(outcome.y);
  expect(choose.y).toBeGreaterThan(basis.y + basis.height);
  await expectNoSideScroll(page);
});

/** Presses Tab until `target` has the focus. */
async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let press = 0; press < 40; press += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
}

/**
 * Chooses `value` in the focused select with the keyboard. An arrow key changes
 * a closed select at once on Linux and Windows and opens its list on macOS,
 * where Enter then takes the option the arrows reached.
 */
async function arrowTo(page: Page, select: Locator, value: string): Promise<void> {
  const presses = await select.evaluate((element, wanted) => {
    const open = Array.from((element as HTMLSelectElement).options).filter(
      (option) => !option.disabled,
    );
    return open.findIndex((option) => option.value === wanted) + 1;
  }, value);
  await page.keyboard.press("ArrowDown");
  const listOpened = (await select.inputValue()) === "";
  for (let press = listOpened ? 0 : 1; press < presses; press += 1) {
    await page.keyboard.press("ArrowDown");
  }
  if (listOpened) await page.keyboard.press("Enter");
  await expect(select).toHaveValue(value);
}

test("只用鍵盤完成: Tab, the arrow keys, Enter and Space classify, review and go on", async ({
  page,
}) => {
  await arrive(page, WINDOW);
  await reachClassification(page, "鍵盤的任務", dataset("a.json"));
  await expect(kindOf(page, "id")).toHaveAccessibleDescription(
    "還沒有分類，請選擇可公開或受保護。",
  );
  await expect(kindOf(page, "id")).toHaveAttribute("aria-invalid", "true");

  // The order of ui-design §鍵盤、焦點與播報: the files, the actions, the rows, the review.
  await tabTo(page, classificationFile(page, "a.json"));
  await page.keyboard.press("Enter");
  await expect(classificationFile(page, "a.json")).toBeFocused();
  await tabTo(page, kindOf(page, "id"));
  await arrowTo(page, kindOf(page, "id"), "public");
  await expect(kindOf(page, "id")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(kindOf(page, "text")).toBeFocused();
  await arrowTo(page, kindOf(page, "text"), "public");
  await page.keyboard.press("Tab");
  await expect(kindOf(page, "gold_label")).toBeFocused();
  await arrowTo(page, kindOf(page, "gold_label"), "answer");
  await page.keyboard.press("Tab");
  await expect(kindOf(page, LONG_COLUMN)).toBeFocused();
  await arrowTo(page, kindOf(page, LONG_COLUMN), "other");

  const form = reviewOf(page, "a.json");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");
  await expect(form.getByRole("radio", { name: "有，相關欄位都已標成受保護" })).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(form.getByRole("textbox", { name: "審查依據" })).toBeFocused();
  await page.keyboard.insertText("編造的資料，逐筆看過。");
  await page.keyboard.press("Tab");
  await expect(form.getByRole("button", { name: /選擇檔案/ })).toBeFocused();
  const choosing = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await (await choosing).setFiles({ name: "a.pdf", mimeType: "application/pdf", buffer: PDF });
  await expect(form.getByText("a.pdf")).toBeVisible();

  await tabTo(page, action(page, "下一步"));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeFocused();
});

for (const viewport of [WINDOW, PHONE]) {
  test(`深色 ${String(viewport.width)}: open, half done and done, no text under WCAG AA contrast`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("label-suite-theme", "dark");
    });
    await arrive(page, viewport);
    await reachClassification(page, "深色的任務", dataset("a.json"), dataset("b.json"));
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect.poll(() => lowContrast(page)).toEqual([]);

    await kindOf(page, "gold_label").selectOption({ label: "受保護：標準答案" });
    await expect.poll(() => lowContrast(page)).toEqual([]);

    await page.getByRole("button", { name: "其餘都標成「個資或其他」" }).click();
    await kindOf(page, "id").selectOption({ label: "可公開" });
    await kindOf(page, "text").selectOption({ label: "可公開" });
    const form = reviewOf(page, "a.json");
    await form.getByRole("radio", { name: "有，相關欄位都已標成受保護" }).check();
    await form.getByRole("textbox", { name: "審查依據" }).fill("編造的資料，逐筆看過。");
    await attachEvidence(page, "a.pdf", PDF);
    await expect(classificationFile(page, "a.json")).toContainText("審查完成");
    await expect.poll(() => lowContrast(page)).toEqual([]);
  });
}
