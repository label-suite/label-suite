/**
 * What a project leader rules on himself and the pool below it, in the progress
 * tab of a task (leader-rulings task 9.1). A unit is his when a reviewer really
 * sent another answer and no arbiter may rule on it; nothing here is written into
 * the database but who annotates. Every answer is made up and says nothing about a
 * ground truth (Hard Rule 6). Waits are web-first assertions; there is no fixed sleep.
 */
import type { Locator, Page } from "@playwright/test";

import { CHOICES, type Choice } from "./annotation-arbitration.ts";
import { questions } from "./annotation-answering.ts";
import type { TestAccount } from "./accounts.ts";
import { expect } from "./fixtures/index.ts";
import { runHelper } from "./tasks.ts";
import { detailHref } from "./task-detail-page.ts";

/** Records with a sample id each, as the lists show it: med-2026-001 and on. */
export function named(
  count: number,
  question?: Readonly<Record<string, string>>,
): Record<string, unknown>[] {
  const id = (index: number) => `med-2026-${String(index + 1).padStart(3, "0")}`;
  return questions(count, (index) => ({ id: id(index) }), question);
}

/** Makes a member of the task its annotator too, with nothing to annotate yet. */
export function alsoAnnotates(taskId: string, { email }: TestAccount): void {
  runHelper(["add-members", "--task", taskId, "--member", `${email}:annotator`]);
}

/** The address of a task's progress tab. */
export function progressAddress(taskId: string, more = ""): string {
  return detailHref(taskId, `&tab=annotation-progress${more}`);
}

/** The block of what he rules on. */
export function rulingCard(page: Page): Locator {
  return page.getByTestId("leader-ruling-card");
}

/** The block of what was ruled 「兩者皆非」. */
export function poolCard(page: Page): Locator {
  return page.getByTestId("final-exception-card");
}

/** The rows of the pool. */
export function poolRows(page: Page): Locator {
  return poolCard(page).getByTestId("fep-row");
}

/** The way from a row of the pool to its exception, whatever the width. */
export function resolveLink(page: Page, row = 0): Locator {
  return poolRows(page).nth(row).getByTestId("fep-resolve-link").filter({ visible: true });
}

/** The unit that is open. */
export function openedUnit(page: Page): Locator {
  return rulingCard(page).getByTestId("leader-ruling-open");
}

/** The units that are one line each. */
export function closedUnits(page: Page): Locator {
  return rulingCard(page).getByTestId("leader-ruling-closed");
}

/** The line that opens and closes a unit. */
export function unitLine(page: Page, unitId: string): Locator {
  return rulingCard(page).locator(`[data-ruling-unit="${unitId}"]`);
}

/** The items of the open unit. */
export function rulingItems(page: Page): Locator {
  return openedUnit(page).getByTestId("ws-arbitration-item");
}

/** One of the three choices of an item of the open unit, from 0. */
export function rulingChoice(page: Page, index: number, choice: Choice): Locator {
  return rulingItems(page).nth(index).getByTestId(`ws-arbitration-choose-${CHOICES[choice]}`);
}

/** 「確認裁定」. */
export function confirmRuling(page: Page): Locator {
  return openedUnit(page).getByTestId("leader-ruling-confirm");
}

/** Expects this unit to be the open one, ready to be ruled on. */
export async function expectOpened(page: Page, unitId: string): Promise<void> {
  await expect(unitLine(page, unitId)).toHaveAttribute("aria-expanded", "true");
  await expect(rulingItems(page).first()).toBeVisible();
}

/** Opens the progress tab and waits until this unit is open. */
export async function openRulings(page: Page, taskId: string, unitId: string): Promise<void> {
  await page.goto(progressAddress(taskId));
  await expectOpened(page, unitId);
}

/** Chooses in the open unit, one choice for each item from the first, one press each. */
export async function chooseRulings(page: Page, choices: readonly Choice[]): Promise<void> {
  for (const [index, choice] of choices.entries()) {
    await rulingChoice(page, index, choice).click();
    await expect(rulingChoice(page, index, choice)).toHaveAttribute("aria-pressed", "true");
  }
}

/** On how many lines a text stands that `inside` holds in one piece. */
export async function linesOf(inside: Locator, text: string): Promise<number> {
  return inside.evaluate((element, wanted) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const from = (node.textContent ?? "").indexOf(wanted);
      if (from < 0) continue;
      const range = document.createRange();
      range.setStart(node, from);
      range.setEnd(node, from + wanted.length);
      return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size;
    }
    throw new Error(`"${wanted}" is not there`);
  }, text);
}

/** How much of the last line of text that is seen in a frame is seen: 1 when it is whole. */
export async function shareOfLastLine(frame: Locator): Promise<number> {
  return frame.evaluate((element) => {
    const edge = element.getBoundingClientRect().top + element.clientTop + element.clientHeight;
    const range = document.createRange();
    range.selectNodeContents(element);
    const seen = [...range.getClientRects()].filter(
      ({ top, height, width }) => top < edge && height > 0 && height < 40 && width > 0,
    );
    const last = seen.reduce((one, other) => (other.top > one.top ? other : one));
    return Math.min(1, (edge - last.top) / last.height);
  });
}
