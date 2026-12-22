/**
 * The prototype's look of the label previews, measured in a real browser (spec
 * task-label-config 「預覽的作答 chip、已標記清單、原文塊與刪除鈕照原型呈現」). New
 * Task's second step and the task detail's label settings draw the same
 * previews, so both specs call the checks below and the target values live
 * only here. They are the targets, approved exceptions included, not "changed
 * from before".
 *
 * The delete button's 1.5px border is not checked: at device pixel ratio 1 it
 * computes to 1px. scripts/compare-prototype-impl.mjs measures it at ratio 2.
 */
import type { Locator, Page } from "@playwright/test";

import { expect } from "./fixtures/index.ts";
import { boxOf } from "./task-list-page.ts";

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

/** Waits until `locator` computes to `styles`; transitions may still be running. */
async function expectStyles(locator: Locator, styles: Styles): Promise<void> {
  for (const [property, value] of Object.entries(styles)) {
    const expected = value.startsWith("var(") ? await computedColor(locator.page(), value) : value;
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
