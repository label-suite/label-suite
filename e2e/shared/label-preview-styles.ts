/**
 * The prototype's look of the label previews, measured in a real browser (spec
 * task-label-config 「預覽的作答 chip、已標記清單、原文塊與刪除鈕照原型呈現」). New
 * Task's second step and the task detail's label settings draw the same
 * previews, so both specs call the checks below and the target values live
 * only here. They are the targets, approved exceptions included, not "changed
 * from before".
 *
 * A 1.5px border (the delete button, a relation slot, a step or type button,
 * the answer box) is not checked: at device pixel ratio 1 it computes to 1px.
 * scripts/compare-prototype-impl.mjs measures it at ratio 2.
 */
import type { Locator, Page } from "@playwright/test";

import { expect } from "./fixtures/index.ts";
import { DESKTOP, PHONE, boxOf, expectNoSideScroll } from "./task-list-page.ts";

/** Computed values by CSS property; a colour is any CSS colour, `var(--token)` included. */
type Styles = Record<string, string>;

const CLEAR = "rgba(0, 0, 0, 0)";
const NONE = { "border-top-width": "0px", "background-color": CLEAR } satisfies Styles;

/** A plain answer chip. */
const CHIP = {
  "border-radius": "8px",
  "font-size": "12px",
  "font-weight": "700",
  padding: "4px 10px",
  "column-gap": "4px",
  "border-top-width": "2px",
  "border-top-style": "solid",
} satisfies Styles;
const CHIP_HEIGHT = 33.6;

/** A larger chip, the single label preview's. */
const LARGE_CHIP = {
  ...CHIP,
  "font-size": "14px",
  "font-weight": "600",
  padding: "8px 16px",
  "column-gap": "6px",
} satisfies Styles;
const LARGE_CHIP_HEIGHT = 45.2;

/** A 「無法判定」 chip. */
const BYPASS_CHIP = {
  ...CHIP,
  "font-size": "13px",
  "font-weight": "600",
  padding: "6px 14px",
  "column-gap": "6px",
  "border-top-style": "dashed",
} satisfies Styles;
const BYPASS_CHIP_HEIGHT = 39.4;

/** A row of the marked list. */
const ROW = {
  "border-radius": "8px",
  "font-size": "14px",
  padding: "4px 10px",
  "border-top-width": "0px",
  "background-color": "var(--color-slate-50)",
  color: "var(--color-ink)",
} satisfies Styles;
const ROW_HEIGHT = 35;

/** A row's type badge. */
const BADGE = {
  "border-radius": "4px",
  "font-size": "12px",
  "font-weight": "700",
  padding: "1px 6px",
  color: "var(--color-on-cta)",
} satisfies Styles;

/** A row's position. */
const POSITION = {
  "font-size": "12px",
  "font-weight": "400",
  color: "var(--color-ink-muted)",
} satisfies Styles;

/** 「刪除」 of the marked list and of a triple. */
const DELETE = {
  "border-radius": "4px",
  "font-size": "12px",
  "font-weight": "700",
  padding: "2px 6px",
  "border-top-style": "solid",
  "border-top-color": "var(--color-error)",
  "background-color": CLEAR,
  color: "var(--color-error)",
} satisfies Styles;
const DELETE_HEIGHT = 27;

/** The source text block of the four previews. */
const SOURCE = {
  "border-radius": "8px",
  "font-size": "14px",
  padding: "10px 12px",
  "border-top-width": "0px",
  "background-color": "var(--color-slate-50)",
  color: "var(--color-ink)",
} satisfies Styles;

/** The unified preview's white frame. */
const FRAME = {
  "border-radius": "8px",
  padding: "16px",
  "border-top-width": "1px",
  "border-top-style": "solid",
  "border-top-color": "var(--color-border)",
  "background-color": "var(--color-white)",
  opacity: "1",
} satisfies Styles;

/** The most contrast text needs below 18px (WCAG 2.2 AA). */
const AA = 4.5;

/** `color` as the page computes it now, in the current theme. */
async function computedColor(page: Page, color: string): Promise<string> {
  const value = await page.evaluate((each) => {
    const probe = document.createElement("span");
    probe.style.color = each;
    document.body.append(probe);
    const computed = probe.style.color === "" ? "" : getComputedStyle(probe).color;
    probe.remove();
    return computed;
  }, color);
  if (value === "") throw new Error(`not a colour: ${color}`);
  return value;
}

/** `font` as the page computes it now. */
async function computedFont(page: Page, font: string): Promise<string> {
  return page.evaluate((each) => {
    const probe = document.createElement("span");
    probe.style.fontFamily = each;
    document.body.append(probe);
    const computed = getComputedStyle(probe).fontFamily;
    probe.remove();
    return computed;
  }, font);
}

/** Waits until `locator` computes to `styles`; transitions may still be running. */
async function expectStyles(locator: Locator, styles: Styles): Promise<void> {
  for (const [property, value] of Object.entries(styles)) {
    const expected = !value.startsWith("var(")
      ? value
      : property === "font-family"
        ? await computedFont(locator.page(), value)
        : await computedColor(locator.page(), value);
    await expect(locator, property).toHaveCSS(property, expected);
  }
}

async function expectHeight(locator: Locator, height: number): Promise<void> {
  expect(Math.abs((await boxOf(locator)).height - height)).toBeLessThan(0.1);
}

/** WCAG contrast of two computed `rgb()` colours. */
function contrast(one: string, other: string): number {
  const [light = 0, dark = 0] = [one, other]
    .map((color) => {
      const parts = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color);
      if (parts === null) throw new Error(`not an opaque colour: ${color}`);
      const [r = 0, g = 0, b = 0] = parts.slice(1).map((part) => {
        const channel = Number(part) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    })
    .sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

/** The computed `property` of `locator`. */
async function styleOf(locator: Locator, property: string): Promise<string> {
  return locator.evaluate(
    (element, name) => getComputedStyle(element).getPropertyValue(name),
    property,
  );
}

/** The one preview block drawn. */
function block(page: Page): Locator {
  return page.locator("[data-preview]");
}

/** The source text block showing `text`, before anything in it is marked. */
function sourceBlock(page: Page, text: string): Locator {
  return block(page)
    .locator("p")
    .filter({ has: page.getByText(text, { exact: true }) });
}

/** The type chip, or 「無法判定」 tick, named `name`. */
function chip(page: Page, name: string): Locator {
  return block(page).getByRole("button", { name, exact: true });
}

/** The marked list's rows; triples are rows of their own. */
export function markedRows(page: Page): Locator {
  return block(page).locator("li:not([data-testid='relation-triple-row'])");
}

/** The parts of a marked row, left to right. */
function partsOf(row: Locator) {
  return {
    badge: row.locator("> span").nth(0),
    text: row.locator("> span").nth(1),
    position: row.locator("> span").nth(2),
    remove: row.getByRole("button", { name: "刪除", exact: true }),
  };
}

/** Drags over characters [start, end) of a preview's selectable `text`. */
export async function dragSelect(text: Locator, start: number, end: number): Promise<void> {
  await text.evaluate(
    (container, { from, to }) => {
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      const at = (offset: number): [Node, number] => {
        let left = offset;
        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
          const length = node.textContent?.length ?? 0;
          if (left <= length) return [node, left];
          left -= length;
        }
        return [container, container.childNodes.length];
      };
      const range = document.createRange();
      range.setStart(...at(from));
      walker.currentNode = container;
      range.setEnd(...at(to));
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      container.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    },
    { from: start, to: end },
  );
}

/** Marks characters [start, end) with the type `name`. */
export async function mark(page: Page, start: number, end: number, name: string): Promise<void> {
  await dragSelect(page.getByTestId("sequence-source-text"), start, end);
  await chip(page, name).click();
}

/** Checks 「刪除」 at rest, under the pointer and after it leaves. */
async function expectDeleteButton(button: Locator): Promise<void> {
  await expectStyles(button, DELETE);
  await expectHeight(button, DELETE_HEIGHT);
  await button.hover();
  await expectStyles(button, { ...DELETE, "background-color": "var(--color-error-bg)" });
  await button.page().mouse.move(0, 0);
  await expectStyles(button, DELETE);
}

/** Checks one marked row: its look, its height, and its parts in place. */
async function expectMarkedRow(row: Locator, color: string): Promise<void> {
  const { badge, text, position, remove } = partsOf(row);
  await expectStyles(row, ROW);
  await expectHeight(row, ROW_HEIGHT);
  await expectStyles(badge, { ...BADGE, "background-color": color });
  await expectStyles(position, POSITION);
  await expect(position).toHaveCSS("font-family", /monospace$/);

  const [rowBox, ...boxes] = await Promise.all([row, badge, text, position, remove].map(boxOf));
  const [badgeBox, textBox, positionBox, removeBox] = boxes;
  if (!rowBox || !badgeBox || !textBox || !positionBox || !removeBox) throw new Error("no box");
  expect(badgeBox.x + badgeBox.width).toBeLessThan(textBox.x);
  expect(textBox.x + textBox.width).toBeLessThan(positionBox.x);
  expect(positionBox.x + positionBox.width).toBeLessThan(removeBox.x);
  expect(removeBox.x + removeBox.width).toBeCloseTo(rowBox.x + rowBox.width - 10, 0);
}

/**
 * The sequence tagging preview of a text of two characters or more, with
 * nothing marked yet; `type` is one of its types and `color` that type's data
 * colour. Leaves two marks, [0, 1) and [1, 2).
 */
export async function checkSequencePreview(
  page: Page,
  { text, type, color }: { text: string; type: string; color: string },
): Promise<void> {
  await expectStyles(sourceBlock(page, text), SOURCE);
  await expectStyles(block(page), NONE);

  const plain = chip(page, type);
  await expectStyles(plain, {
    ...CHIP,
    "border-top-color": color,
    color,
    "background-color": CLEAR,
  });
  await expectHeight(plain, CHIP_HEIGHT);

  await mark(page, 0, 1, type);
  await mark(page, 1, 2, type);
  await expect(markedRows(page)).toHaveCount(2);
  const first = markedRows(page).nth(0);
  await expectMarkedRow(first, color);
  await expectDeleteButton(partsOf(first).remove);
  // The same number of digits lines up from row to row.
  const [one, two] = await Promise.all(
    [first, markedRows(page).nth(1)].map((row) => boxOf(partsOf(row).position)),
  );
  expect(two?.x).toBeCloseTo(one?.x ?? Number.NaN, 1);
  expect(two?.width).toBeCloseTo(one?.width ?? Number.NaN, 1);
}

/** The single label preview, nothing chosen; `label` is one of its options. */
export async function checkSingleLabelPreview(
  page: Page,
  { label, color }: { label: string; color: string },
): Promise<void> {
  const large = chip(page, label);
  await expectStyles(large, { ...LARGE_CHIP, "border-top-color": color, color });
  await expectHeight(large, LARGE_CHIP_HEIGHT);
  const dot = large.locator("> span");
  await expectStyles(dot, { width: "14px", height: "14px" });
  // Round: the radius is at least half the 14px side.
  expect(Number.parseFloat(await styleOf(dot, "border-radius"))).toBeGreaterThanOrEqual(7);

  const tick = page.getByTestId("bypass-toggle");
  await expectStyles(tick, {
    ...BYPASS_CHIP,
    "background-color": CLEAR,
    "border-top-color": "var(--color-ink-muted)",
    color: "var(--color-ink-muted)",
  });
  await expectHeight(tick, BYPASS_CHIP_HEIGHT);
  const box = tick.locator("> span");
  await expectStyles(box, { width: "14px", height: "14px", "border-radius": "4px" });
  await expect(box.locator("> *")).toHaveCount(0);
  await tick.click();

  await expect(tick).toHaveAttribute("aria-pressed", "true");
  await expectStyles(tick, {
    ...BYPASS_CHIP,
    "background-color": "var(--color-ink-muted)",
    color: "var(--color-on-cta)",
  });
  await expect(box.locator("> svg")).toHaveCSS("width", "10px");
  for (const hidden of [dot, box]) await expect(hidden).toHaveAttribute("aria-hidden", "true");
}

/** A preview other than the unified one: the subtle source text, no white frame. */
export async function checkUnframedSource(page: Page, text: string): Promise<void> {
  await expect(block(page)).toHaveCount(1);
  await expectStyles(sourceBlock(page, text), SOURCE);
  await expectStyles(block(page), NONE);
}

/**
 * The unified preview with nothing marked: the frame, the pressed chip, one
 * triple's 「刪除」 against the marked list's, and the frame staying whole when
 * 「無法判定」 fades what is in it. `type` is an entity type, `color` its colour.
 */
export async function checkUnifiedPreview(
  page: Page,
  { text, type, color }: { text: string; type: string; color: string },
): Promise<void> {
  const frame = block(page);
  await expectStyles(frame, FRAME);
  await expectStyles(sourceBlock(page, text), SOURCE);

  const plain = chip(page, type);
  const before = await boxOf(plain);
  await plain.click();
  await expect(plain).toHaveAttribute("aria-pressed", "true");
  await expectStyles(plain, {
    ...CHIP,
    "background-color": color,
    color: "var(--color-on-cta)",
  });
  const after = await boxOf(plain);
  expect([after.width, after.height]).toEqual([before.width, before.height]);
  await plain.click();
  await expect(plain).toHaveAttribute("aria-pressed", "false");

  await mark(page, 0, 1, type);
  await plain.click();
  const source = page.getByTestId("sequence-source-text");
  for (const step of ["E1/Arg1", "Relation", "E2/Arg2"]) {
    await dragSelect(source, 0, 1);
    await frame.getByRole("button", { name: step, exact: true }).click();
  }
  await frame.getByRole("button", { name: "新增", exact: true }).click();
  const triple = page.getByTestId("relation-triple-row");
  const remove = triple.getByRole("button", { name: "刪除", exact: true });
  const listed = partsOf(markedRows(page).first()).remove;
  await expectMarkedRow(markedRows(page).first(), color);
  await expectDeleteButton(listed);
  await expectDeleteButton(remove);
  for (const attribute of ["data-variant", "data-size"]) {
    await expect(remove).toHaveAttribute(attribute, (await listed.getAttribute(attribute)) ?? "");
  }
  const [rowBox, typeBox, removeBox] = await Promise.all(
    [triple, triple.getByRole("button", { name: "類型", exact: true }), remove].map(boxOf),
  );
  if (!rowBox || !typeBox || !removeBox) throw new Error("no box");
  expect(removeBox.x).toBeGreaterThan(typeBox.x + typeBox.width - 1);
  // 8px inside and the row's 1px border, both as they were.
  expect(removeBox.x + removeBox.width).toBeCloseTo(rowBox.x + rowBox.width - 9, 0);
  expect(removeBox.y + removeBox.height / 2).toBeCloseTo(typeBox.y + typeBox.height / 2, 0);

  const ticks = page.getByTestId("bypass-toggle");
  const [frameBox, titleBox, tickBox] = await Promise.all(
    [frame, frame.getByRole("heading", { name: "整合預覽" }), ticks.last()].map(boxOf),
  );
  if (!frameBox || !titleBox || !tickBox) throw new Error("no box");
  expect(titleBox.y).toBeGreaterThan(frameBox.y);
  expect(tickBox.y + tickBox.height).toBeLessThan(frameBox.y + frameBox.height);
  await ticks.first().click();
  await expect(frame.locator("[inert]").first()).toHaveCSS("opacity", "0.5");
  await expectStyles(frame, FRAME);
}

/**
 * The two texts of an item pair, whichever span preview draws them: each name
 * right above its own text, the first input column on top, equally wide on one
 * left edge, 8px between a name and its text and between the two, and both
 * texts in the one source block look.
 */
export async function checkPairStack(page: Page): Promise<void> {
  const names = page.getByTestId("preview-item-name");
  const texts = page.getByTestId("sequence-source-text");
  await expect(names).toHaveCount(2);
  await expect(texts).toHaveCount(2);
  for (const text of await texts.all()) await expectStyles(text, SOURCE);

  const [firstName, first, secondName, second] = await Promise.all(
    [names.nth(0), texts.nth(0), names.nth(1), texts.nth(1)].map(boxOf),
  );
  if (!firstName || !first || !secondName || !second) throw new Error("no box");
  expect(first.y - (firstName.y + firstName.height)).toBeCloseTo(8, 0);
  expect(secondName.y - (first.y + first.height)).toBeCloseTo(8, 0);
  expect(second.y - (secondName.y + secondName.height)).toBeCloseTo(8, 0);
  for (const box of [firstName, secondName, second]) expect(box.x).toBeCloseTo(first.x, 0);
  expect(second.width).toBeCloseTo(first.width, 0);
}

/** An item pair's unified preview: both texts inside the white frame, 16px from its edge. */
export async function checkPairFrame(page: Page): Promise<void> {
  await expectStyles(block(page), FRAME);
  await checkPairStack(page);
  const frame = await boxOf(block(page));
  for (const segment of await page.getByTestId("preview-segment").all()) {
    const box = await boxOf(segment);
    // The 1px border and the 16px inside.
    expect(box.x - frame.x).toBeCloseTo(17, 0);
    expect(frame.x + frame.width - (box.x + box.width)).toBeCloseTo(17, 0);
  }
}

/** The parts of a marked row of an item pair, in the order they are read. */
export function pairPartsOf(row: Locator) {
  return {
    badge: row.locator("> span").nth(0),
    text: row.locator("> span").nth(1),
    name: row.locator("> span").nth(2).locator("> span").nth(0),
    position: row.locator("> span").nth(2).locator("> span").nth(1),
    remove: row.getByRole("button", { name: "刪除", exact: true }),
  };
}

/** Whether `locator`'s text is cut with an ellipsis. */
export async function isCut(locator: Locator): Promise<boolean> {
  await expect(locator).toHaveCSS("text-overflow", "ellipsis");
  return locator.evaluate((element) => element.scrollWidth > element.clientWidth);
}

/** The styles that must not differ between the two pages, of a type chip and a marked row. */
const COMPARED = [
  "border-radius",
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "padding",
  "border-width",
  "border-style",
  "border-color",
  "background-color",
  "color",
  "height",
];

/** What the type chip `type` and the first marked row compute to. */
export async function measureSequencePreview(
  page: Page,
  type: string,
): Promise<Record<string, Styles>> {
  const row = markedRows(page).first();
  const { badge, position, remove } = partsOf(row);
  await page.mouse.move(0, 0);
  await expectStyles(remove, DELETE);
  const measured: Record<string, Styles> = {};
  for (const [name, locator] of Object.entries({
    chip: chip(page, type),
    row,
    badge,
    position,
    remove,
  })) {
    measured[name] = await locator.evaluate(
      (element, properties) =>
        Object.fromEntries(
          properties.map((each) => [each, getComputedStyle(element).getPropertyValue(each)]),
        ),
      COMPARED,
    );
  }
  return measured;
}

/**
 * In the current theme, at least one mark listed: 「刪除」 at rest and under the
 * pointer, and the position, read at WCAG AA on what is behind them.
 */
export async function checkMarkedRowContrast(page: Page): Promise<void> {
  const row = markedRows(page).first();
  const { position, remove } = partsOf(row);
  await page.mouse.move(0, 0);
  await expectStyles(row, ROW);
  await expectStyles(remove, DELETE);
  const behind = await styleOf(row, "background-color");
  expect(contrast(await styleOf(remove, "color"), behind)).toBeGreaterThanOrEqual(AA);
  expect(contrast(await styleOf(position, "color"), behind)).toBeGreaterThanOrEqual(AA);
  await expectDeleteButton(remove);
  await remove.hover();
  await expectStyles(remove, { "background-color": "var(--color-error-bg)" });
  expect(
    contrast(await styleOf(remove, "color"), await styleOf(remove, "background-color")),
  ).toBeGreaterThanOrEqual(AA);
}

/**
 * On a phone, with more marks than fit in the list and the first one long:
 * chips wrap whole, the long text ends in an ellipsis on one line with the rest
 * of its row in view, and the list scrolls inside its 160px.
 */
export async function checkNarrowSequencePreview(page: Page, types: string[]): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  const preview = await boxOf(block(page));
  const chips = await Promise.all(types.map((type) => boxOf(chip(page, type))));
  for (const box of chips) {
    expect(Math.abs(box.height - CHIP_HEIGHT)).toBeLessThan(0.1);
    expect(box.x + box.width).toBeLessThanOrEqual(preview.x + preview.width + 0.5);
  }
  expect(new Set(chips.map((box) => Math.round(box.y))).size).toBeGreaterThan(1);

  const row = markedRows(page).first();
  await expectHeight(row, ROW_HEIGHT);
  const { badge, text, position, remove } = partsOf(row);
  await expect(text).toHaveCSS("text-overflow", "ellipsis");
  expect(await text.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  const rowBox = await boxOf(row);
  for (const part of [badge, position, remove]) {
    const box = await boxOf(part);
    expect(box.x).toBeGreaterThanOrEqual(rowBox.x);
    expect(box.x + box.width).toBeLessThanOrEqual(rowBox.x + rowBox.width);
    expect(box.y).toBeGreaterThanOrEqual(rowBox.y);
    expect(box.y + box.height).toBeLessThanOrEqual(rowBox.y + rowBox.height);
  }

  const list = row.locator("xpath=..");
  await expectHeight(list, 160);
  expect(await list.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
}

/*
 * The titles, spacing, relation controls, content frames, sliders, free text
 * and remove buttons (issue #1177; spec task-label-config 「預覽的標題與間距照原型
 * 呈現」 「關係識別預覽的欄位、按鈕與三元組照原型呈現」 「預覽的內容框、維度與自由文字
 * 照原型呈現」 「標記設定的移除鈕滑過變紅」, task-creation 「檔案列的移除鈕滑過變紅」).
 * The values are ui-design.md's of the preview-remaining-styles change.
 */

const SANS = { "font-family": "var(--font-sans)" } satisfies Styles;

/** A title inside the preview. */
const TITLE = {
  ...SANS,
  "font-size": "14px",
  "font-weight": "700",
  "line-height": "25.2px",
  color: "var(--color-ink)",
} satisfies Styles;

/** 「標記設定」 and 「標記預覽」. */
const PANEL_TITLE = {
  ...SANS,
  "font-size": "13px",
  "font-weight": "600",
  "line-height": "23.4px",
  color: "var(--color-ink)",
} satisfies Styles;

/** One of the three slots, whatever its state. */
const SLOT = {
  "font-size": "12px",
  "font-weight": "600",
  "line-height": "21.6px",
  padding: "2px 8px",
} satisfies Styles;
/** 28.6px with the 1.5px borders of device pixel ratio 2; at ratio 1 each is 1px. */
const SLOT_HEIGHT = 27.6;
const SLOT_EMPTY = {
  ...SLOT,
  "background-color": CLEAR,
  color: "var(--color-ink-muted)",
  "border-top-color": "var(--color-border)",
} satisfies Styles;
const SLOT_CURRENT = { ...SLOT_EMPTY, "border-top-color": "var(--color-primary)" } satisfies Styles;
const SLOT_FILLED = {
  ...SLOT,
  "background-color": "var(--color-primary-soft-bg)",
  color: "var(--color-primary-strong)",
  "border-top-color": "var(--color-border)",
} satisfies Styles;

/** One of the five step buttons, whatever its state. */
const STEP = {
  "border-radius": "8px",
  "font-size": "13px",
  "font-weight": "600",
  padding: "4px 12px",
} satisfies Styles;
const STEP_HEIGHT = 34;
const STEP_ON = {
  ...STEP,
  "background-color": "var(--color-primary)",
  "border-top-color": "var(--color-primary)",
  color: "var(--color-on-cta)",
  opacity: "1",
} satisfies Styles;
const STEP_HOVER = {
  ...STEP_ON,
  "background-color": "var(--color-primary-strong)",
  "border-top-color": "var(--color-primary-strong)",
} satisfies Styles;
const STEP_OFF = {
  ...STEP,
  "background-color": CLEAR,
  "border-top-color": "var(--color-border)",
  color: "var(--color-ink-muted)",
  opacity: "0.6",
} satisfies Styles;

/** 「類型」 of a triple. */
const TYPE_BUTTON = {
  "border-radius": "4px",
  "font-size": "12px",
  "font-weight": "700",
  padding: "2px 6px",
  "background-color": CLEAR,
  "border-top-color": "var(--color-primary)",
  color: "var(--color-primary-strong)",
} satisfies Styles;

/** The relation of a triple; its border is the primary colour at 30%. */
const RELATION_BADGE = {
  "font-size": "12px",
  "font-weight": "700",
  padding: "1px 7px",
  "border-top-width": "1px",
  "background-color": "var(--color-primary-soft-bg)",
  color: "var(--color-primary-strong)",
} satisfies Styles;
const TYPE_BADGE = {
  "border-radius": "4px",
  "font-size": "12px",
  "font-weight": "700",
  padding: "1px 7px",
  "border-top-width": "1px",
  "border-top-color": "var(--color-success-border)",
  "background-color": "var(--color-success-bg)",
  color: "var(--color-success)",
} satisfies Styles;

/** The frame of the input, the background and a dialogue. */
const CONTENT_FRAME = {
  "border-radius": "8px",
  padding: "14px 16px",
  "border-top-width": "1px",
  "border-top-color": "var(--color-border)",
  "background-color": "var(--color-white)",
} satisfies Styles;
const CONTENT = {
  ...CONTENT_FRAME,
  "font-size": "14px",
  "font-weight": "400",
  "line-height": "22.4px",
  color: "var(--color-ink)",
} satisfies Styles;

/** A remove button without a border: types, dimensions, attachments, dataset files. */
const REMOVE = {
  "border-radius": "8px",
  "background-color": CLEAR,
  "border-top-color": CLEAR,
  color: "var(--color-ink-muted)",
} satisfies Styles;
const REMOVE_HOVER = {
  ...REMOVE,
  "background-color": "var(--color-error-bg)",
  color: "var(--color-error)",
} satisfies Styles;

/** A structure button of a label tree row. */
const TREE_BUTTON = {
  "background-color": "var(--color-white)",
  "border-top-color": "var(--color-border)",
  color: "var(--color-ink)",
} satisfies Styles;
const TREE_REMOVE_HOVER = {
  "background-color": "var(--color-error-bg)",
  "border-top-color": "var(--color-error)",
  color: "var(--color-error)",
} satisfies Styles;

const STEP_NAMES = ["E1/Arg1", "Relation", "E2/Arg2", "退回", "新增"] as const;
type StepName = (typeof STEP_NAMES)[number];

/**
 * Runs `check` at 1470 and 390 pixels, in the light theme and the dark one, and
 * leaves the page at 1470 in the light theme.
 */
async function inEachPreviewView(
  page: Page,
  check: (viewport: { width: number; height: number }) => Promise<void>,
): Promise<void> {
  for (const viewport of [DESKTOP, PHONE]) {
    await page.setViewportSize(viewport);
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
      await check(viewport);
      await expectNoSideScroll(page);
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize(DESKTOP);
}

/**
 * How far `title` is above its own content, and below whatever comes before
 * it in the preview block; null when it comes first.
 */
async function distancesOf(title: Locator): Promise<{ above: number | null; below: number }> {
  return title.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const next = element.nextElementSibling;
    if (next === null) throw new Error("the title has nothing under it");
    let from: Element | null = element;
    while (from !== null && from.previousElementSibling === null) {
      from = from.hasAttribute("data-preview") ? null : from.parentElement;
      if (from?.hasAttribute("data-preview") === true) from = null;
    }
    const before = from?.previousElementSibling ?? null;
    const round = (value: number) => Math.round(value * 10) / 10;
    return {
      above: before === null ? null : round(box.top - before.getBoundingClientRect().bottom),
      below: round(next.getBoundingClientRect().top - box.bottom),
    };
  });
}

/** Each title of the block: its look, and its distances as [above, below]. */
async function expectTitles(
  page: Page,
  titles: Readonly<Record<string, readonly [above: number | null, below: number]>>,
): Promise<void> {
  for (const [name, [above, below]] of Object.entries(titles)) {
    const title = block(page).getByRole("heading", { name, exact: true });
    await expectStyles(title, TITLE);
    await expect.poll(() => distancesOf(title), name).toEqual({ above, below });
  }
}

/** The output types whose preview has titles of its own, each with a mark or two when it lists them. */
const PREVIEW_TITLES = {
  sequence: { 原始文本: [null, 6], 標籤類型: [12, 6], 已標記清單: [12, 6] },
  entity: { 實體辨識: [null, 18], 實體類型: [12, 6], 已標記實體: [12, 6] },
  relation: { 關係識別: [null, 18], 關係類型: [12, 6], 已建立的三元組: [8, 8] },
  unified: {
    整合預覽: [null, 10],
    實體類型: [12, 6],
    已標記實體: [12, 6],
    關係類型: [12, 6],
    已建立的三元組: [8, 8],
  },
  freeText: { 請閱讀以下內容: [null, 6], 請輸入回答: [12, 6] },
  singleLabel: { 單一標籤: [null, 18] },
  multiLabel: { 多標籤: [null, 18] },
  dimension: { 單維度: [null, 18] },
  dimensions: { 多維度: [null, 18] },
} as const satisfies Record<string, Record<string, readonly [number | null, number]>>;

/** The previews that show the input through the shared 「原始文本」 block. */
const GENERIC: readonly PreviewKind[] = ["singleLabel", "multiLabel", "dimension", "dimensions"];

/** One preview of {@link PREVIEW_TITLES}. */
export type PreviewKind = keyof typeof PREVIEW_TITLES;

/**
 * Every title of the preview `kind` and its distances, the 「無法判定」 rows,
 * and the shared 「原始文本」 over it: 16px above one text, 8px above a pair's.
 */
export async function checkPreviewTitles(
  page: Page,
  kind: PreviewKind,
  { pair = false }: { pair?: boolean } = {},
): Promise<void> {
  await inEachPreviewView(page, async () => {
    await expectTitles(page, PREVIEW_TITLES[kind]);
    await checkBypassRows(page);
    if (!GENERIC.includes(kind)) return;
    const input = page.getByTestId("generation-input-preview");
    const title = input.getByRole("heading", { name: "原始文本", exact: true });
    await expectStyles(title, TITLE);
    expect((await distancesOf(title)).below).toBeCloseTo(pair ? 8 : 16, 0);
    if (!pair) return;
    for (const name of await input.getByTestId("preview-item-name").all()) {
      await expectStyles(name, { "font-size": "12px", color: "var(--color-ink-muted)" });
    }
  });
}

/** The preview panel under its title. */
function panel(page: Page): Locator {
  return page.locator("section[aria-labelledby='label-preview-title'] > div");
}

/**
 * The two panel titles alike, 6px above what follows; level with each other
 * side by side at 1470; the panel's padding, and 10px on each side of its rules.
 */
export async function checkPreviewPanel(page: Page, { note }: { note: boolean }): Promise<void> {
  const [settings, preview] = ["標記設定", "標記預覽"].map((name) =>
    page.getByRole("heading", { level: 3, name, exact: true }),
  );
  if (settings === undefined || preview === undefined) throw new Error("no titles");
  await inEachPreviewView(page, async (viewport) => {
    for (const title of [settings, preview]) {
      await expectStyles(title, PANEL_TITLE);
      await expect.poll(async () => (await distancesOf(title)).below).toBe(6);
    }
    const [left, right] = [await boxOf(settings), await boxOf(preview)];
    if (viewport === DESKTOP) expect(right.y).toBeCloseTo(left.y, 0);
    else expect(right.y).toBeGreaterThan(left.y + left.height);
    const siblings = preview.locator("xpath=following-sibling::*");
    await expect(siblings).toHaveCount(note ? 2 : 1);
    if (note) {
      const [line, frame] = [await boxOf(siblings.first()), await boxOf(panel(page))];
      expect(frame.y - (line.y + line.height)).toBeCloseTo(6, 0);
    }
    await expectStyles(panel(page), { padding: "12px 16px" });
    const gaps = await panel(page).evaluate((element) => {
      const children = Array.from(element.children, (child) => child.getBoundingClientRect());
      return children.slice(1).map((box, at) => Math.round(box.top - (children[at]?.bottom ?? 0)));
    });
    expect(new Set(gaps)).toEqual(new Set([10]));
  });
}

/** Every 「無法判定」 row: 12px under the preview, its chips 10px under the dashed rule and 8px apart. */
async function checkBypassRows(page: Page): Promise<void> {
  const rows = page.getByTestId("bypass-toggle").locator("xpath=..").filter({ visible: true });
  await expect(rows.first()).toBeVisible();
  for (const row of await rows.all()) {
    await expectStyles(row, {
      "border-top-width": "1px",
      "border-top-style": "dashed",
      "border-top-color": "var(--color-border)",
      "padding-top": "10px",
      "column-gap": "8px",
      "row-gap": "8px",
    });
    const above = await row.evaluate(
      (element) =>
        element.getBoundingClientRect().top -
        (element.previousElementSibling?.getBoundingClientRect().bottom ?? 0),
    );
    expect(above).toBeCloseTo(12, 0);
  }
}

/** The unified preview's two ticks: on one line or two, 8px apart, inside the frame. */
export async function checkUnifiedTicks(page: Page, sideBySide: boolean): Promise<void> {
  const ticks = page.getByTestId("bypass-toggle");
  await expect(ticks).toHaveCount(2);
  const [frame, first, second] = await Promise.all(
    [block(page), ticks.first(), ticks.last()].map(boxOf),
  );
  if (!frame || !first || !second) throw new Error("no box");
  if (sideBySide) {
    expect(second.y).toBeCloseTo(first.y, 0);
    expect(second.x - (first.x + first.width)).toBeCloseTo(8, 0);
  } else {
    expect(second.x).toBeCloseTo(first.x, 0);
    expect(second.y - (first.y + first.height)).toBeCloseTo(8, 0);
  }
  for (const box of [first, second]) {
    expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width - 17 + 0.5);
  }
}

/** The step button named `name`. */
function step(page: Page, name: StepName): Locator {
  return block(page).getByRole("button", { name, exact: true });
}

/** The three slots, E1 to E2. */
function slots(page: Page): Locator[] {
  return [/^E1：/, /^Rel：/, /^E2：/].map((name) => block(page).getByText(name));
}

/** Moves the pointer onto a disabled `locator`, which gets no pointer events, so `hover()` would wait forever. */
async function pointAt(locator: Locator): Promise<void> {
  await locator.scrollIntoViewIfNeeded();
  const box = await boxOf(locator);
  await locator.page().mouse.move(box.x + box.width / 2, box.y + box.height / 2);
}

/**
 * `boxes` left to right, `gap` pixels apart, each whole on its line: a line
 * that is full puts the next one at the start of another.
 */
function expectRow(
  boxes: { x: number; y: number; width: number; height: number }[],
  gap: number,
  oneLine: boolean,
): void {
  let lines = 1;
  boxes.slice(1).forEach((box, at) => {
    const before = boxes[at];
    if (before === undefined) return;
    if (Math.abs(box.y - before.y) < 1) {
      expect(box.x - (before.x + before.width)).toBeCloseTo(gap, 0);
    } else {
      lines += 1;
      expect(box.x).toBeCloseTo(boxes[0]?.x ?? Number.NaN, 0);
      expect(box.y - (before.y + before.height)).toBeCloseTo(gap, 0);
    }
  });
  if (oneLine) expect(lines).toBe(1);
}

/** The slots by state and the steps by whether they may be pressed, in every view. */
async function checkSlotsAndSteps(
  page: Page,
  filled: number,
  enabled: readonly StepName[],
): Promise<void> {
  await inEachPreviewView(page, async (viewport) => {
    await page.mouse.move(0, 0);
    for (const [at, slot] of slots(page).entries()) {
      const state = at < filled ? SLOT_FILLED : at === filled ? SLOT_CURRENT : SLOT_EMPTY;
      await expectStyles(slot, state);
      await expectHeight(slot, SLOT_HEIGHT);
      // A pill: the radius is more than half the height.
      expect(Number.parseFloat(await styleOf(slot, "border-radius"))).toBeGreaterThan(
        SLOT_HEIGHT / 2,
      );
    }
    for (const name of STEP_NAMES) {
      const on = enabled.includes(name);
      const button = step(page, name);
      await expect(button).toBeEnabled({ enabled: on });
      await expectStyles(button, on ? STEP_ON : STEP_OFF);
      await expectHeight(button, STEP_HEIGHT);
      if (on) await button.hover();
      else await pointAt(button);
      await expectStyles(button, on ? STEP_HOVER : STEP_OFF);
      await page.mouse.move(0, 0);
      await expectStyles(button, on ? STEP_ON : STEP_OFF);
    }
    const wide = viewport === DESKTOP;
    expectRow(await Promise.all(slots(page).map(boxOf)), 6, false);
    const steps = await Promise.all(STEP_NAMES.map((name) => boxOf(step(page, name))));
    expectRow(steps, 8, wide);
    if (!wide) expect(new Set(steps.map((box) => Math.round(box.y))).size).toBeGreaterThan(1);
  });
}

/** The help, and the line shown while there is no triple. */
export async function checkEmptyTriples(page: Page): Promise<void> {
  await inEachPreviewView(page, async () => {
    await expectStyles(block(page).getByText(/^在上方文字中反白選取後/), {
      "font-size": "12px",
      "line-height": "21.6px",
      color: "var(--color-ink-muted)",
    });
    await expectStyles(block(page).getByText("（尚無三元組，請從上方新增）"), {
      "font-size": "13px",
      padding: "8px",
      color: "var(--color-ink-muted)",
    });
  });
}

/** The three slots and the five steps before anything is filled in. */
export async function checkRelationStart(page: Page): Promise<void> {
  await checkSlotsAndSteps(page, 0, ["E1/Arg1"]);
}

/**
 * The same with E1 filled from characters [start, end) of `text`, which must
 * be an entity; 「退回」 may then be pressed and looks like the others.
 */
export async function checkRelationWithE1(
  page: Page,
  text: Locator,
  start: number,
  end: number,
): Promise<void> {
  await dragSelect(text, start, end);
  await step(page, "E1/Arg1").click();
  await expect(slots(page)[0] ?? block(page)).not.toHaveText("E1：—");
  await checkSlotsAndSteps(page, 1, ["Relation", "退回"]);
}

/** Two marked entities, [0, 1) and [1, 2), and two triples between them, the first with the type `type`. */
export async function buildTriples(page: Page, entity: string, type: string): Promise<void> {
  const source = page.getByTestId("sequence-source-text");
  for (const [start, end] of [
    [0, 1],
    [1, 2],
  ] as const) {
    await dragSelect(source, start, end);
    await chip(page, entity).click();
    await chip(page, entity).click();
  }
  await expect(markedRows(page)).toHaveCount(2);
  for (let count = 1; count <= 2; count += 1) {
    for (const [name, start, end] of [
      ["E1/Arg1", 0, 1],
      ["Relation", 0, 1],
      ["E2/Arg2", 1, 2],
    ] as const) {
      await dragSelect(source, start, end);
      await step(page, name).click();
    }
    await step(page, "新增").click();
    await expect(page.getByTestId("relation-triple-row")).toHaveCount(count);
  }
  const first = page.getByTestId("relation-triple-row").first();
  await first.getByRole("button", { name: "類型", exact: true }).click();
  await page.getByRole("dialog", { name: "類型" }).getByRole("button", { name: type }).click();
  await page.keyboard.press("Escape");
  await expect(first).toContainText(`類型：${type}`);
}

/** The first triple's badges and buttons, in every view; two rows are 6px apart. */
export async function checkTripleRow(page: Page): Promise<void> {
  const rows = page.getByTestId("relation-triple-row");
  const row = rows.first();
  const relation = row.getByTestId("relation-triple-end").nth(1);
  const badge = row.getByText(/^類型：/);
  const type = row.getByRole("button", { name: "類型", exact: true });
  const remove = row.getByRole("button", { name: "刪除", exact: true });
  await inEachPreviewView(page, async (viewport) => {
    await page.mouse.move(0, 0);
    await expectStyles(relation, RELATION_BADGE);
    await expectHeight(relation, 25.6);
    expect(await styleOf(relation, "border-top-color")).toMatch(/(?:\/ |, )0\.3\)$/);
    await expectStyles(badge, TYPE_BADGE);
    await expectStyles(type, TYPE_BUTTON);
    await expectHeight(type, DELETE_HEIGHT);
    await expectStyles(remove, DELETE);
    await type.hover();
    await expectStyles(type, {
      ...TYPE_BUTTON,
      "background-color": "var(--color-primary-soft-bg)",
    });
    await page.mouse.move(0, 0);

    const [rowBox, typeBox, removeBox] = await Promise.all([row, type, remove].map(boxOf));
    if (!rowBox || !typeBox || !removeBox) throw new Error("no box");
    expect(removeBox.x - (typeBox.x + typeBox.width)).toBeCloseTo(10, 0);
    expect(removeBox.y).toBeCloseTo(typeBox.y, 0);
    // 8px inside and the row's 1px border.
    expect(rowBox.x + rowBox.width - 9 - (removeBox.x + removeBox.width)).toBeCloseTo(0, 0);
    if (viewport === DESKTOP) {
      expect(rowBox.height).toBeCloseTo(37, 0);
      expect(typeBox.y + typeBox.height / 2).toBeCloseTo(rowBox.y + rowBox.height / 2, 0);
      const [last, tag] = [
        await boxOf(row.getByTestId("relation-triple-end").last()),
        await boxOf(badge),
      ];
      expect(tag.x - (last.x + last.width)).toBeCloseTo(8, 0);
    }
    if ((await rows.count()) > 1) {
      const second = await boxOf(rows.nth(1));
      expect(second.y - (rowBox.y + rowBox.height)).toBeCloseTo(6, 0);
    }
  });
}

/** A content frame, 14px 16px inside; `plain` is false for a dialogue, whose rows keep their look. */
export async function checkContent(
  page: Page,
  content: Locator,
  { plain = true }: { plain?: boolean } = {},
): Promise<void> {
  await inEachPreviewView(page, () => expectStyles(content, plain ? CONTENT : CONTENT_FRAME));
}

/** The background reference: titled alike, and 10px above the next part without a rule. */
export async function checkEvidence(page: Page): Promise<void> {
  const evidence = page.getByTestId("generation-evidence-preview");
  await inEachPreviewView(page, async () => {
    await expectStyles(evidence.getByRole("heading", { level: 4 }), TITLE);
    await expectStyles(evidence.locator("p").first(), CONTENT);
    const next = await evidence.evaluate((element) => {
      const sibling = element.nextElementSibling;
      if (sibling === null) throw new Error("nothing under the background");
      return {
        rule: sibling.getAttribute("data-slot") === "separator",
        gap: Math.round(
          sibling.getBoundingClientRect().top - element.getBoundingClientRect().bottom,
        ),
      };
    });
    expect(next).toEqual({ rule: false, gap: 10 });
  });
}

/**
 * The x of the middle of a range input's thumb on the screen, read from its
 * pixels: no DOM property tells it. Six pixels above the middle of the track
 * only the thumb is painted, in the dimension's colour.
 */
async function thumbCentre(slider: Locator): Promise<number> {
  // Clear of the bottom bar that lies over the page on a phone.
  await slider.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
  });
  const box = await boxOf(slider);
  const png = (await slider.screenshot()).toString("base64");
  const centre = await slider.evaluate(async (element, data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    if (context === null) throw new Error("no canvas");
    context.drawImage(image, 0, 0);
    const probe = document.createElement("canvas").getContext("2d");
    if (probe === null) throw new Error("no canvas");
    probe.fillStyle = getComputedStyle(element).accentColor;
    probe.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0] = probe.getImageData(0, 0, 1, 1).data;
    const y = Math.round(image.height / 2) - 6;
    const row = context.getImageData(0, y, image.width, 1).data;
    const painted: number[] = [];
    for (let x = 0; x < image.width; x += 1) {
      const at = x * 4;
      const off =
        Math.abs((row[at] ?? 0) - r) +
        Math.abs((row[at + 1] ?? 0) - g) +
        Math.abs((row[at + 2] ?? 0) - b);
      if (off < 90) painted.push(x);
    }
    const [first] = painted;
    const last = painted.at(-1);
    if (first === undefined || last === undefined) throw new Error("no thumb found");
    return ((first + last + 1) / 2) * (element.getBoundingClientRect().width / image.width);
  }, png);
  return box.x + centre;
}

/** One dimension named `name` with `bounds`: its name, dot, bound, value, thumb and number box. */
export async function checkDimension(
  page: Page,
  name: string,
  bounds: { min: number; max: number },
): Promise<void> {
  const slider = block(page).getByRole("slider", { name, exact: true });
  const box = block(page).getByRole("spinbutton", { name: `${name} 數值輸入` });
  const title = block(page).getByText(name, { exact: true });
  const dot = title.locator("[data-slot='color-dot']");
  const row = slider.locator("xpath=../..");
  const bound = row.locator("> span").first();
  const value = row.locator("output");
  await inEachPreviewView(page, async () => {
    await expectStyles(title, {
      "font-size": "13px",
      "font-weight": "600",
      "line-height": "23.4px",
      "column-gap": "7px",
      "text-transform": "none",
      color: "var(--color-ink)",
    });
    await expectStyles(dot, { width: "9px", height: "9px", "border-top-width": "0px" });
    expect(Number.parseFloat(await styleOf(dot, "border-radius"))).toBeGreaterThanOrEqual(4.5);
    const [titleBox, rowBox] = [await boxOf(title), await boxOf(row)];
    expect(rowBox.y - (titleBox.y + titleBox.height)).toBeCloseTo(6, 0);

    await expectStyles(bound, {
      "min-width": "24px",
      "text-align": "center",
      "line-height": "21.6px",
      color: "var(--color-ink-muted)",
    });
    await expectStyles(value, {
      "font-size": "12px",
      "font-weight": "700",
      padding: "2px 7px",
      "min-width": "30px",
      "border-top-width": "1px",
      "background-color": "var(--color-white)",
    });
    await expectHeight(value, 22.8);
    expect(
      await value.evaluate((element) => {
        const arrow = getComputedStyle(element, "::after");
        return [arrow.content !== "none", arrow.width, arrow.height];
      }),
    ).toEqual([true, "6px", "6px"]);
    await expectStyles(box, {
      width: "68px",
      height: "38px",
      "border-radius": "4px",
      "font-size": "13px",
      "font-weight": "600",
      "text-align": "center",
      padding: "6px 8px",
      "background-color": "var(--color-white)",
    });

    for (const at of [bounds.min, (bounds.min + bounds.max) / 2, bounds.max]) {
      await box.fill(String(at));
      await expect(value).toHaveText(String(at));
      const [valueBox, sliderBox, boundBox, boxBox] = await Promise.all(
        [value, slider, bound, box].map(boxOf),
      );
      if (!valueBox || !sliderBox || !boundBox || !boxBox) throw new Error("no box");
      expect(
        Math.abs(valueBox.x + valueBox.width / 2 - (await thumbCentre(slider))),
        `the value over the thumb at ${String(at)}`,
      ).toBeLessThan(1);
      expect(sliderBox.y - (valueBox.y + valueBox.height)).toBeCloseTo(9, 0);
      for (const other of [boundBox, boxBox]) {
        expect(
          Math.abs(other.y + other.height - (sliderBox.y + sliderBox.height)),
        ).toBeLessThanOrEqual(1);
      }
    }
  });
}

/** Free text's answer box, and its count 13px under it on the right. */
export async function checkAnswerBox(page: Page): Promise<void> {
  const answer = page.getByTestId("generation-answer-input");
  const count = page.getByTestId("free-text-response-area").locator("> span");
  await inEachPreviewView(page, async () => {
    await expectStyles(answer, {
      padding: "10px 12px",
      "font-size": "14px",
      "background-color": "var(--color-white)",
      color: "var(--color-ink)",
    });
    await expectStyles(count, { "line-height": "21.6px", color: "var(--color-ink-muted)" });
    const [box, text] = [await boxOf(answer), await boxOf(count)];
    expect(text.y - (box.y + box.height)).toBeCloseTo(13, 0);
    expect(text.x + text.width).toBeCloseTo(box.x + box.width, 0);
  });
}

/** The 3px focus ring of `button`, reached with the keyboard. */
async function expectFocusRing(button: Locator): Promise<void> {
  await button.focus();
  await button.page().keyboard.press("Shift+Tab");
  await button.page().keyboard.press("Tab");
  await expect(button).toBeFocused();
  await expect(button).toHaveCSS("box-shadow", /0px 0px 0px 3px/);
}

/**
 * A remove button without a border: grey, red under the pointer and grey again,
 * `size` as it always was, whole inside `row` at its right end.
 */
export async function checkRemoveButton(
  button: Locator,
  size: { width: number; height: number },
  row?: Locator,
): Promise<void> {
  const page = button.page();
  await inEachPreviewView(page, async () => {
    await page.mouse.move(0, 0);
    await expectStyles(button, REMOVE);
    const box = await boxOf(button);
    expect([box.width, box.height]).toEqual([size.width, size.height]);
    if (row !== undefined) {
      const frame = await boxOf(row);
      expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width);
      expect(frame.x + frame.width - (box.x + box.width)).toBeLessThan(24);
    }
    await button.hover();
    await expectStyles(button, REMOVE_HOVER);
    await page.mouse.move(0, 0);
    await expectStyles(button, REMOVE);
  });
  await expectFocusRing(button);
}

/** 「預覽資料集」 beside a remove button: as grey at rest, primary under the pointer. */
export async function checkPreviewDatasetButton(button: Locator): Promise<void> {
  const page = button.page();
  await inEachPreviewView(page, async () => {
    await page.mouse.move(0, 0);
    await expectStyles(button, REMOVE);
    await button.hover();
    await expectStyles(button, {
      "background-color": "var(--color-primary-soft-bg)",
      color: "var(--color-primary-strong)",
    });
    await page.mouse.move(0, 0);
  });
}

/** The five structure buttons of the first label tree row: only 「刪除」 turns red. */
export async function checkTreeButtons(page: Page): Promise<void> {
  const row = page.getByTestId("taxonomy-treeitem").first();
  const buttons = [/^新增子標籤至 /, /^在後方新增同層標籤 /, /^上移 /, /^下移 /, /^刪除 /].map(
    (name) => row.getByRole("button", { name }).first(),
  );
  await inEachPreviewView(page, async (viewport) => {
    const side = viewport === PHONE ? 36 : 28;
    await row.getByTestId("taxonomy-node-name-input").first().focus();
    for (const [at, button] of buttons.entries()) {
      // The size changes at 480px with the button's own transition.
      await expect
        .poll(async () => {
          const box = await boxOf(button);
          return [Math.round(box.width), Math.round(box.height)];
        })
        .toEqual([side, side]);
      if (await button.isDisabled()) continue;
      await page.mouse.move(0, 0);
      await expectStyles(button, TREE_BUTTON);
      await button.hover();
      await expectStyles(
        button,
        at === buttons.length - 1
          ? TREE_REMOVE_HOVER
          : {
              ...TREE_BUTTON,
              "border-top-color": "var(--color-primary)",
              color: "var(--color-primary-strong)",
            },
      );
    }
    await page.mouse.move(0, 0);
  });
}

/** What `locators` compute to, for comparing the two pages. */
export async function measureLook(
  locators: Readonly<Record<string, Locator>>,
): Promise<Record<string, Styles>> {
  const measured: Record<string, Styles> = {};
  for (const [name, locator] of Object.entries(locators)) {
    measured[name] = await locator.evaluate(
      (element, properties) =>
        Object.fromEntries(
          properties.map((each) => [each, getComputedStyle(element).getPropertyValue(each)]),
        ),
      COMPARED,
    );
  }
  return measured;
}

/** The unified preview's title, a small title, the slots and the steps, by name. */
export function relationParts(page: Page): Record<string, Locator> {
  const [e1, rel, e2] = slots(page);
  if (e1 === undefined || rel === undefined || e2 === undefined) throw new Error("no slots");
  return {
    title: block(page).getByRole("heading", { level: 4 }),
    small: block(page).getByRole("heading", { name: "關係類型", exact: true }),
    e1,
    rel,
    e2,
    ...Object.fromEntries(STEP_NAMES.map((name) => [name, step(page, name)])),
  };
}

/** The first dimension's name, value, slider and number box, by name. */
export function sliderParts(page: Page): Record<string, Locator> {
  const slider = block(page).getByRole("slider").first();
  return {
    name: block(page).locator("[data-slot='color-dot']").first().locator("xpath=.."),
    value: block(page).locator("output").first(),
    slider,
    box: block(page).getByRole("spinbutton").first(),
  };
}
