/**
 * What the prototype's headings, dialogs and side sheets look like, and how a
 * journey measures it (prototype-headings-dialog design D5). The target values
 * live here alone; they are ui-design.md's §標題對照 and §對話框對照, which
 * jsdom cannot see and the prototype comparison script does not measure (the
 * mask, line height, width, shadow, gaps, the actions row, scrolling).
 *
 * The locators here do not depend on the interface language: a journey opens a
 * dialog in Chinese and switches the language with it open.
 */
import type { Locator, Page } from "@playwright/test";

import { expectStyleInBothThemes, type ExpectedStyle } from "./agreement-thresholds.ts";
import { expect } from "./fixtures/index.ts";
import { DESKTOP, PHONE, boxOf, expectNoSideScroll } from "./task-list-page.ts";

/** A serif title of the prototype: its size, weight and line height. */
function serif(size: string, weight: string, lineHeight: string): ExpectedStyle {
  return {
    "font-family": "var(--font-serif-display)",
    "font-size": size,
    "font-weight": weight,
    "line-height": lineHeight,
    color: "var(--color-ink)",
  };
}

/** A title the prototype keeps in sans-serif. */
function sans(size: string, weight: string): ExpectedStyle {
  return { "font-family": "var(--font-sans)", "font-size": size, "font-weight": weight };
}

/** Every heading's target, by what it titles. */
export const HEADING = {
  /** A card title at 700: the overview and member management. */
  card: serif("16px", "700", "22.4px"),
  /** A card title at 600: the dashboard, the profile and the task settings. */
  cardSemibold: serif("16px", "600", "22.4px"),
  /** 「角色權限矩陣」. */
  matrix: serif("18px", "600", "25.2px"),
  /** The h1 of a page. */
  page: serif("24px", "700", "31.2px"),
  /** The title of the sent card after an Email change. */
  sentMail: serif("24px", "700", "43.2px"),
  /** Sans-serif titles: a sub-heading, the round history, a blocked or failed screen. */
  subheading: sans("16px", "600"),
  rounds: sans("14px", "700"),
  notice: sans("16px", "700"),
} as const;

/** The dialogs' shared look. */
const PANEL: ExpectedStyle = {
  "padding-top": "32px",
  "padding-right": "32px",
  "padding-bottom": "32px",
  "padding-left": "32px",
  "border-top-left-radius": "16px",
  "border-top-width": "1px",
  "border-top-color": "var(--color-border)",
  "background-color": "var(--color-white)",
};
const DIALOG_TITLE: ExpectedStyle = {
  "font-family": "var(--font-serif-display)",
  "font-size": "20px",
  "font-weight": "700",
  "line-height": "26px",
};
const DESCRIPTION: ExpectedStyle = {
  "font-size": "14px",
  "font-weight": "400",
  "line-height": "25.2px",
  color: "var(--color-ink-muted)",
};
const CLOSE: ExpectedStyle = {
  width: "32px",
  height: "32px",
  "background-color": "transparent",
  "border-top-width": "1px",
  "border-top-color": "var(--color-border)",
  "border-top-left-radius": "var(--radius-md)",
  color: "var(--color-ink-muted)",
};

/**
 * Switches the interface language and waits for it. The click is dispatched in
 * the page, so it also works with a dialog open, whose mask covers the toggle:
 * the dialog stays open and is redrawn in the other language.
 */
export async function switchLanguage(page: Page, to: "zh-TW" | "en"): Promise<void> {
  await page
    .getByTestId("lang-toggle")
    .filter({ visible: true })
    .evaluate((button) => {
      if (button instanceof HTMLElement) button.click();
    });
  await expect(page.locator("html")).toHaveAttribute("lang", to);
}

/** Runs `check` at 1470 and 390 pixels, in Chinese and then in English at each. */
export async function inEachView(page: Page, check: () => Promise<void>): Promise<void> {
  for (const viewport of [DESKTOP, PHONE]) {
    await page.setViewportSize(viewport);
    await check();
    await switchLanguage(page, "en");
    await check();
    await switchLanguage(page, "zh-TW");
  }
}

/** Every heading of `headings`, `count` in all, has `style` in both themes. */
export async function expectHeadings(
  page: Page,
  headings: Locator,
  count: number,
  style: ExpectedStyle,
): Promise<void> {
  await expect(headings).toHaveCount(count);
  for (const heading of await headings.all()) await expectStyleInBothThemes(page, heading, style);
}

/** Every heading of `headings` stands on one line, whole, on a page without a sideways scrollbar. */
export async function expectOneLine(page: Page, headings: Locator): Promise<void> {
  for (const heading of await headings.all()) {
    const size = await heading.evaluate((element) => ({
      text: element.textContent,
      lines: Math.round(
        element.getBoundingClientRect().height /
          Number.parseFloat(getComputedStyle(element).lineHeight),
      ),
      cut: element.scrollWidth > element.clientWidth,
    }));
    expect(size, size.text).toEqual({ text: size.text, lines: 1, cut: false });
  }
  await expectNoSideScroll(page);
}

/** The open dialog or side sheet, and its shared parts. */
export function openDialog(page: Page) {
  const panel = page.locator("[data-slot='dialog-content']");
  return {
    panel,
    overlay: page.locator("[data-slot='dialog-overlay']"),
    header: panel.locator("[data-slot='dialog-header']"),
    title: panel.locator("[data-slot='dialog-title']"),
    description: panel.locator("[data-slot='dialog-description']"),
    footer: panel.locator("[data-slot='dialog-footer']"),
    buttons: panel.locator("[data-slot='dialog-footer'] button"),
    // The only button that is a direct child of the panel.
    close: panel.locator("> button"),
  };
}

/** How the open dialog differs from the shared look. */
export interface DialogLook {
  /** The panel's width at 1470. */
  width: number;
  /** The title is in the error colour (disabling and deleting an account). */
  danger?: boolean;
  /** The panel's width at 390; 358, which leaves 16px on each side, when omitted. */
  phoneWidth?: number;
  /** The dialog has no entry on a phone, so it is measured at 1470 alone. */
  desktopOnly?: boolean;
}

/** The panel is `width` wide and in the middle of the window. */
async function expectCentred(page: Page, width: number): Promise<void> {
  const { panel } = openDialog(page);
  await expect.poll(async () => (await boxOf(panel)).width).toBeCloseTo(width, 0);
  const box = await boxOf(panel);
  const window = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  expect(Math.abs(box.x + box.width / 2 - window.width / 2)).toBeLessThanOrEqual(1);
  expect(Math.abs(box.y + box.height / 2 - window.height / 2)).toBeLessThanOrEqual(1);
}

/**
 * Every button of the panel (the actions, the close button and any button in
 * the body, such as 「Load more」) is whole and inside the panel, on a panel
 * without a sideways scrollbar. A panel with no button at all fails.
 */
async function expectWholeButtons(page: Page): Promise<void> {
  const { panel } = openDialog(page);
  const frame = await boxOf(panel);
  expect(await panel.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  const every = await panel.getByRole("button").all();
  expect(every.length, "the panel has no button to measure").toBeGreaterThan(0);
  for (const button of every) {
    expect(await button.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
    const box = await boxOf(button);
    expect(box.x).toBeGreaterThanOrEqual(frame.x + 32);
    expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width - 32);
  }
}

/**
 * The open dialog's width and title at 1470 and 390, and its actions at 390 in
 * both languages. Leaves the page at 1470, in Chinese, with the dialog open.
 */
export async function expectDialog(page: Page, look: DialogLook): Promise<void> {
  const { title } = openDialog(page);
  await expectCentred(page, look.width);
  await expectStyleInBothThemes(page, title, {
    ...DIALOG_TITLE,
    color: look.danger === true ? "var(--color-error)" : "var(--color-ink)",
  });
  if (look.desktopOnly === true) return;

  await page.setViewportSize(PHONE);
  await expectCentred(page, look.phoneWidth ?? PHONE.width - 32);
  await expectWholeButtons(page);
  await expectNoSideScroll(page);
  await switchLanguage(page, "en");
  await expectWholeButtons(page);
  await expectNoSideScroll(page);
  await switchLanguage(page, "zh-TW");
  await page.setViewportSize(DESKTOP);
}

/**
 * `panel`'s shadow is --shadow-xl in both themes. Tailwind writes its empty
 * ring layers before the shadow, so those are left out of the comparison.
 */
async function expectPanelShadow(page: Page, panel: Locator): Promise<void> {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
    const [have, want] = await panel.evaluate((element) => {
      const probe = document.createElement("div");
      probe.style.boxShadow = "var(--shadow-xl)";
      document.body.append(probe);
      const wanted = getComputedStyle(probe).boxShadow;
      probe.remove();
      const drawn = getComputedStyle(element).boxShadow;
      return [drawn.replaceAll("rgba(0, 0, 0, 0) 0px 0px 0px 0px, ", ""), wanted];
    });
    expect(have, colorScheme).toBe(want);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

/** The open dialog's panel and mask, and its description when it has one, in both themes. */
export async function expectDialogSurface(page: Page): Promise<void> {
  const { panel, overlay, title, description } = openDialog(page);
  await expectStyleInBothThemes(page, panel, PANEL);
  await expectPanelShadow(page, panel);
  await expectStyleInBothThemes(page, overlay, {
    "background-color": "rgba(0, 0, 0, 0.5)",
    "backdrop-filter": "blur(4px)",
  });
  const window = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  expect(await boxOf(overlay)).toEqual({ x: 0, y: 0, ...window });
  if ((await description.count()) === 0) return;
  await expectStyleInBothThemes(page, description, DESCRIPTION);
  const [above, below] = [await boxOf(title), await boxOf(description)];
  expect(below.y - (above.y + above.height)).toBeCloseTo(8, 0);
}

/**
 * The two actions stand side by side on the right, 8px apart, cancel first in
 * sight and in Tab order.
 */
export async function expectActionsOnTheRight(page: Page): Promise<void> {
  const { panel, buttons } = openDialog(page);
  await expect(buttons).toHaveCount(2);
  const [cancel, confirm] = [buttons.first(), buttons.last()];
  const [frame, left, right] = [await boxOf(panel), await boxOf(cancel), await boxOf(confirm)];
  expect(Math.abs(left.y - right.y)).toBeLessThanOrEqual(1);
  expect(right.x - (left.x + left.width)).toBeCloseTo(8, 0);
  // 32px of padding and the 1px border.
  expect(Math.abs(frame.x + frame.width - 33 - (right.x + right.width))).toBeLessThanOrEqual(1);
  await cancel.focus();
  await page.keyboard.press("Tab");
  await expect(confirm).toBeFocused();
}

/** A line above the actions, 24px from the content above it and from the buttons below it. */
export async function expectDividedActions(page: Page): Promise<void> {
  const { footer } = openDialog(page);
  await expectStyleInBothThemes(page, footer, {
    "border-top-width": "1px",
    "border-top-style": "solid",
    "border-top-color": "var(--color-border)",
    "padding-top": "24px",
  });
  const above = await footer.evaluate((element) => {
    const content = element.previousElementSibling?.getBoundingClientRect().bottom ?? 0;
    return element.getBoundingClientRect().top - content;
  });
  expect(above).toBeCloseTo(24, 0);
}

/**
 * The close button `close` of `panel`: 32px, clear, `inset` pixels from the
 * panel's inner top and right edges, a light ground under the pointer.
 */
export async function expectCloseButton(
  page: Page,
  panel: Locator,
  close: Locator,
  inset: number,
): Promise<void> {
  await expect(close).toHaveCount(1);
  await page.mouse.move(1, 1);
  await expectStyleInBothThemes(page, close, CLOSE);
  // A panel that slides in has stopped moving once its right edge is still.
  const gaps = async () => {
    const [frame, box] = [await boxOf(panel), await boxOf(close)];
    const border = await panel.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        top: Number.parseFloat(style.borderTopWidth),
        right: Number.parseFloat(style.borderRightWidth),
      };
    });
    return [
      Math.round(box.y - frame.y - border.top),
      Math.round(frame.x + frame.width - border.right - (box.x + box.width)),
    ];
  };
  await expect.poll(gaps).toEqual([inset, inset]);
  await close.hover();
  await expectStyleInBothThemes(page, close, {
    ...CLOSE,
    "background-color": "var(--color-slate-50)",
    color: "var(--color-ink)",
  });
  await page.mouse.move(1, 1);
}

/** The open side sheet and its shared parts. */
export function openSheet(page: Page) {
  const panel = page.locator("[data-slot='sheet-content']");
  return {
    panel,
    overlay: page.locator("[data-slot='sheet-overlay']"),
    header: panel.locator("[data-slot='sheet-header']"),
    title: panel.locator("[data-slot='sheet-title']"),
    close: panel.locator("> button"),
  };
}

/** The sheet's mask is black at 30% and does not blur, in both themes. */
export async function expectSheetMask(page: Page): Promise<void> {
  const { overlay } = openSheet(page);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
    // The browser may answer in rgba() or oklab(): compare the numbers, black and its opacity.
    const mask = await overlay.evaluate((element) => {
      const style = getComputedStyle(element);
      return { colour: style.backgroundColor, blur: style.backdropFilter };
    });
    const [first, second, third, opacity] = (mask.colour.match(/[\d.]+/g) ?? []).map(Number);
    expect([first, second, third], mask.colour).toEqual([0, 0, 0]);
    expect(opacity, mask.colour).toBeCloseTo(0.3, 2);
    expect(mask.blur).toBe("none");
  }
  await page.emulateMedia({ colorScheme: "light" });
}

/** The sheet's title, close button and header, in both themes. */
export async function expectSheetLook(page: Page): Promise<void> {
  const { panel, header, title, close } = openSheet(page);
  await expectStyleInBothThemes(page, title, {
    ...DIALOG_TITLE,
    "line-height": "28px",
    color: "var(--color-ink)",
  });
  await expectStyleInBothThemes(page, header, { "padding-right": "64px" });
  await expectCloseButton(page, panel, close, 24);
  // Read in one frame: the panel may still be sliding in.
  const [titleEnd, buttonStart] = await panel.evaluate((element) => [
    element.querySelector("[data-slot='sheet-title']")?.getBoundingClientRect().right ?? Infinity,
    element.querySelector(":scope > button")?.getBoundingClientRect().left ?? 0,
  ]);
  expect(titleEnd).toBeLessThanOrEqual(buttonStart ?? 0);
}
