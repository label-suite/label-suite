/**
 * The two texts of an item pair in New Task's label previews, in a real
 * browser (pair-segment-positions tasks 6.1, 6.2; spec task-label-config
 * 「項目對的原文分成上下兩塊」「項目對的圈選只落在一塊之內」「項目對的三元組可以跨段」
 * 「項目對的預標記依段落落位」). Drags use the real mouse, since only a browser
 * selects across elements. Waits are web-first assertions.
 */
import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { PAIR_TEXTS, pairUpload, type DatasetSpan } from "../shared/fixtures/pair-datasets.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { checkPairStack, markedRows } from "../shared/label-preview-styles.ts";
import { DESKTOP, PHONE, boxOf, expectNoSideScroll, member } from "../shared/task-list-page.ts";
import { action, nameField, openNew, roleOf, upload } from "../shared/task-new-page.ts";

test.describe.configure({ timeout: 120_000 });

/** Enters step two with an item pair and the 序列 types `types`; `spans` is an Output column. */
async function enterPair(
  page: Page,
  types: readonly string[],
  spans?: readonly DatasetSpan[],
): Promise<void> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("項目對標記旅程"));
  await openNew(page);
  await nameField(page).fill("項目對標記");
  await upload(page, pairUpload(spans));
  await page.getByRole("checkbox", { name: "序列", exact: true }).click();
  for (const type of types) await page.getByRole("checkbox", { name: type, exact: true }).click();
  await page.getByRole("radio", { name: "項目對" }).click();
  for (const column of Object.keys(PAIR_TEXTS)) await roleOf(page, column).selectOption("input");
  if (spans !== undefined) await roleOf(page, "spans").selectOption("output");
  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeFocused();
  await expect(page.getByText("正在從資料集帶入預設值…")).toHaveCount(0);
}

/** The selectable text at `index`, from 0. */
function textAt(page: Page, index: number): Locator {
  return page.getByTestId("preview-segment").nth(index).getByTestId("sequence-source-text");
}

/** The left edge of character `offset` of `locator`'s text, or its end, on the screen. */
async function pointOf(locator: Locator, offset: number): Promise<{ x: number; y: number }> {
  return locator.evaluate((element, at) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let left = at;
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const length = node.textContent?.length ?? 0;
      if (left <= length) {
        const range = document.createRange();
        const last = left === length;
        range.setStart(node, last ? left - 1 : left);
        range.setEnd(node, last ? left : left + 1);
        const box = range.getBoundingClientRect();
        return { x: last ? box.right : box.left, y: box.top + box.height / 2 };
      }
      left -= length;
    }
    throw new Error("the text is shorter than the offset");
  }, offset);
}

/** Drags the mouse from character `start` of `from` to character `end` of `to`. */
async function drag(from: Locator, start: number, to: Locator, end: number): Promise<void> {
  await from.scrollIntoViewIfNeeded();
  const first = await pointOf(from, start);
  const last = await pointOf(to, end);
  const { mouse } = from.page();
  await mouse.move(first.x, first.y);
  await mouse.down();
  await mouse.move(last.x, last.y, { steps: 8 });
  await mouse.up();
}

/** Selects characters [start, end) of the text at `index` with the mouse. */
async function select(page: Page, index: number, start: number, end: number): Promise<void> {
  await drag(textAt(page, index), start, textAt(page, index), end);
}

async function press(page: Page, name: string): Promise<void> {
  await page.locator("[data-preview]").getByRole("button", { name, exact: true }).click();
}

/** What the browser still has selected. */
function selected(page: Page): Promise<string> {
  return page.evaluate(() => window.getSelection()?.toString() ?? "");
}

test.describe("項目對的兩段各自標", () => {
  test("[03-02-S221] the two texts are stacked under their names, 8px apart, with no number", async ({
    page,
  }) => {
    await enterPair(page, ["序列標註"]);

    const preview = page.locator("[data-preview]");
    await expect(preview.getByText("原始文本", { exact: true })).toHaveCount(1);
    await expect(page.getByTestId("preview-item-name")).toHaveText(["premise", "hypothesis"]);
    await expect(textAt(page, 0)).toHaveText(PAIR_TEXTS.premise);
    await expect(textAt(page, 1)).toHaveText(PAIR_TEXTS.hypothesis);
    await checkPairStack(page);
    await expect(page.getByTestId("preview-segment")).toHaveText([
      `premise${PAIR_TEXTS.premise}`,
      `hypothesis${PAIR_TEXTS.hypothesis}`,
    ]);
  });

  test("[03-02-S215] a range of the second text is marked there and listed with its own offsets", async ({
    page,
  }) => {
    await enterPair(page, ["序列標註"]);

    await select(page, 1, 6, 8);
    await press(page, "LOC");

    await expect(textAt(page, 1).getByTestId("sequence-span")).toHaveText("台北");
    await expect(textAt(page, 0).getByTestId("sequence-span")).toHaveCount(0);
    await expect(markedRows(page)).toHaveText(["LOC台北hypothesis(6, 8)刪除"]);
  });

  test("[03-02-S216] a triple joins an entity of each text", async ({ page }) => {
    await enterPair(page, ["實體辨識", "關係識別"]);

    await select(page, 0, 0, 3);
    await press(page, "target");
    await press(page, "E1/Arg1");
    await press(page, "target");
    await select(page, 1, 4, 6);
    await press(page, "Relation");
    await select(page, 1, 6, 8);
    await press(page, "target");
    await press(page, "E2/Arg2");
    await expect(page.getByText("E1：王小明 premise (0,3)", { exact: true })).toBeVisible();
    await expect(page.getByText("目前選取：台北 hypothesis (6,8)", { exact: true })).toBeVisible();
    await press(page, "新增");

    await expect(page.getByTestId("relation-triple-end")).toHaveText([
      "王小明 premise (0,3)",
      "住在 hypothesis (4,6)",
      "台北 hypothesis (6,8)",
    ]);
  });

  test("[03-02-S222] a drag into the other text or onto its name leaves nothing behind", async ({
    page,
  }) => {
    await enterPair(page, ["序列標註"]);
    const name = page.getByTestId("preview-item-name").nth(1);

    for (const [target, offset] of [
      [textAt(page, 1), 3],
      [name, 4],
    ] as const) {
      await drag(textAt(page, 0), 2, target, offset);
      expect(await selected(page)).toBe("");
      await expect(page.getByTestId("sequence-span-pending")).toHaveCount(0);
      await expect(markedRows(page)).toHaveCount(0);
      await expect(page.locator("[data-preview]").getByRole("alert")).toHaveCount(0);
    }

    await select(page, 1, 0, 2);
    await expect(page.getByTestId("sequence-span-pending")).toHaveText("小明");
    await press(page, "PER");
    await expect(markedRows(page)).toHaveText(["PER小明hypothesis(0, 2)刪除"]);
  });
});

test.describe("項目對的預標記", () => {
  test("[03-02-S218] only the one past its own text's end is left out, naming the text", async ({
    page,
  }) => {
    await enterPair(
      page,
      ["序列標註"],
      [
        { segment: 0, start: 6, end: 8, label: "LOC" },
        { segment: 0, start: 0, end: 3, label: "PER" },
      ],
    );

    await expect(page.getByTestId("sequence-span-prefill-error")).toHaveText([
      "「premise」的預標記 offset (6, 8) 超出文本範圍，已略過該筆。",
    ]);
    await expect(textAt(page, 0).getByTestId("sequence-span")).toHaveText("王小明");
    await expect(textAt(page, 1).getByTestId("sequence-span")).toHaveCount(0);
    await expect(action(page, "下一步")).toBeEnabled();
  });

  test("[03-02-S223] the ones that name no text are left out, the rest load", async ({ page }) => {
    await enterPair(
      page,
      ["序列標註"],
      [
        { start: 0, end: 2, label: "PER" },
        { segment: null, start: 2, end: 4, label: "PER" },
        { segment: 1, start: 6, end: 8, label: "LOC" },
      ],
    );

    await expect(page.getByTestId("sequence-span-prefill-error")).toHaveText([
      "預標記 offset (0, 2) 沒有記是哪一段文字，已略過該筆。",
      "預標記 offset (2, 4) 沒有記是哪一段文字，已略過該筆。",
    ]);
    await expect(textAt(page, 0).getByTestId("sequence-span")).toHaveCount(0);
    await expect(textAt(page, 1).getByTestId("sequence-span")).toHaveText("台北");
    await action(page, "下一步").click();
    await expect(page.getByRole("heading", { level: 2, name: "啟動設定" })).toBeFocused();
  });
});

/** On how many lines each place `word` appears in `locator`s is drawn. */
async function linesOf(locator: Locator, word: string): Promise<number[]> {
  return locator.evaluateAll((elements, text) => {
    const lines: number[] = [];
    for (const element of elements) {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const at = node.textContent?.indexOf(text) ?? -1;
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + text.length);
        lines.push(new Set(Array.from(range.getClientRects(), (box) => Math.round(box.top))).size);
      }
    }
    return lines;
  }, word);
}

test("窄螢幕的兩塊不破版: at 390 a normal name stays whole in the slots, a 100-letter one still fits", async ({
  page,
}) => {
  await enterPair(page, ["實體辨識", "關係識別"]);
  await page.setViewportSize(PHONE);
  await select(page, 1, 0, 8);
  await press(page, "target");
  await press(page, "E1/Arg1");
  await select(page, 1, 0, 8);
  await press(page, "Relation");
  await select(page, 1, 0, 8);
  await press(page, "E2/Arg2");

  const steps = page.getByText(/^(?:E1|Rel|E2|目前選取)：小明今天住在台北 /);
  await expect(steps).toHaveCount(4);
  expect(await linesOf(steps, "hypothesis")).toEqual([1, 1, 1, 1]);
  expect(await linesOf(steps, "(0,8)")).toEqual([1, 1, 1, 1]);
  await expectNoSideScroll(page);

  for (const field of ["項目一名稱", "項目二名稱"])
    await page.getByRole("textbox", { name: field }).fill("n".repeat(100));
  await expect(page.getByTestId("preview-item-name").first()).toHaveText("n".repeat(100));
  await press(page, "新增");
  await expect(page.getByTestId("relation-triple-row")).toHaveCount(1);
  await expectNoSideScroll(page);
  await checkPairStack(page);
  const frame = await boxOf(page.locator("[data-preview]"));
  for (const part of await page.locator("[data-preview] *:visible").all()) {
    const box = await part.boundingBox();
    if (box !== null) expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width + 0.5);
  }
});
