/**
 * The reviewer's list of rows (reviewer-list-rows tasks 8.1, 8.2): opening it,
 * its rows and what a row holds, and how its texts are broken into lines; and the
 * card above it (reviewer-list-summary tasks 8.1, 8.2). The
 * units are made by annotation-review.ts. Waits are web-first assertions or
 * expect.poll; there is no fixed sleep.
 */
import type { Locator, Page } from "@playwright/test";

import type { ReviewWorkspaceUnitData } from "../../frontend/src/api/generated/label-suite.schemas.ts";

import { listAddress } from "./annotation-list-page.ts";
import type { Language } from "./annotation-review.ts";
import { expect } from "./fixtures/index.ts";

/** What the list says in each language. */
export const LIST_WORDS = {
  "zh-TW": {
    loading: "載入中",
    none: "（無）",
    hidden: "送出後顯示",
    reason: "先送出自己的標記，才能審核這一筆",
    pages: "分頁",
    total: "共 1 筆",
  },
  en: {
    loading: "Loading",
    none: "(none)",
    hidden: "Shown after you submit",
    reason: "Submit your own annotation before reviewing this item",
    pages: "Pagination",
    total: "Total 1",
  },
} as const satisfies Record<Language, Record<string, string>>;

/** The nine cells of a row, from the left. */
export const CELL = {
  id: 0,
  annotator: 1,
  state: 2,
  completedAt: 3,
  summary: 4,
  result: 5,
  distribution: 6,
  activity: 7,
  action: 8,
} as const;

/** The rows of the list, one for each review unit. */
export function reviewRows(page: Page): Locator {
  return page.getByTestId("ws-sample-item");
}

/** The rows of one item, by the platform's number of it; the rows are in the order of the units. */
export function rowOf(
  page: Page,
  units: readonly ReviewWorkspaceUnitData[],
  unitId: string,
): Locator {
  const index = units.findIndex((unit) => unit.unitId === unitId);
  if (index < 0) throw new Error("he has no such unit");
  return reviewRows(page).nth(index);
}

/** One cell of a row. */
export function cellOf(row: Locator, name: keyof typeof CELL): Locator {
  return row.getByRole("cell").nth(CELL[name]);
}

/** The button of a row. */
export function actionOf(row: Locator): Locator {
  return row.getByTestId("list-review-action");
}

/** Opens a reviewer's list and waits for its first row. */
export async function openReviewList(page: Page, taskId: string, more = ""): Promise<void> {
  await page.goto(listAddress({ taskId, role: "reviewer", more }));
  await expect(reviewRows(page).first()).toBeVisible();
}

/** The line that says how far the reviews of the whole task are. */
export function reviewSummary(page: Page): Locator {
  return page.getByTestId("list-review-summary");
}

/** 「快速審核」, in either language. */
export function quickReview(page: Page): Locator {
  return page.getByRole("button", { name: /^(快速審核|Quick Review)$/ });
}

/** The row of the samples nobody has submitted yet. */
export function unsentNote(page: Page): Locator {
  return page.getByTestId("list-not-submitted-note");
}

/** The ways to those samples. */
export function unsentEntries(page: Page): Locator {
  return page.getByTestId("list-not-submitted-entry");
}

/** 「顯示更多」. */
export function moreEntries(page: Page): Locator {
  return page.getByTestId("list-not-submitted-more");
}

/** Opens a reviewer's list and waits for its card; it may have no row. */
export async function openReviewCard(page: Page, taskId: string, more = ""): Promise<void> {
  await page.goto(listAddress({ taskId, role: "reviewer", more }));
  await expect(reviewSummary(page)).toBeVisible();
}

/** The words of an element as they are broken into lines on the screen, blanks taken off. */
export function linesOf(part: Locator): Promise<string[]> {
  return part.evaluate((element) => {
    const lines: { top: number; bottom: number; text: string }[] = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (node.parentElement?.closest(".sr-only") !== null) continue;
      const text = node.textContent ?? "";
      let at = 0;
      for (const character of text) {
        const range = document.createRange();
        range.setStart(node, at);
        at += character.length;
        range.setEnd(node, at);
        const box = range.getBoundingClientRect();
        if (box.width === 0) continue;
        const middle = (box.top + box.bottom) / 2;
        const line = lines.find(({ top, bottom }) => middle > top && middle < bottom);
        if (line === undefined) lines.push({ top: box.top, bottom: box.bottom, text: character });
        else line.text += character;
      }
    }
    return lines.sort((a, b) => a.top - b.top).map(({ text }) => text.trim());
  });
}
