/**
 * Marking the turns of a dialogue with a real mouse and keyboard, against the
 * real back end (dialogue-answering task 10.3; spec 04-02 §對話串資料的整合預覽).
 * A finger is the browser's emulation; no journey here ran on a real phone.
 * Waits are web-first assertions, or for a row that stands still after a jump.
 */
import { devices, type Browser, type Locator, type Page } from "@playwright/test";

import { OUTPUTS, readItem } from "../shared/annotation-answering.ts";
import {
  LONG_TALK,
  THREAD,
  dialogueTask,
  openTalk,
  turnRow,
  turnText,
  type DialogueTask,
} from "../shared/annotation-dialogue.ts";
import type { TestAccount } from "../shared/accounts.ts";
import { DESKTOP, PHONE, signedInPerson } from "../shared/annotation-list-page.ts";
import {
  SAVED_AT,
  actionRow,
  annotationCard,
  answerBlock,
  dialogueMarkRows,
  dragBetween,
  dragOver,
  pressIn,
  progressText,
  saveButton,
  saveState,
  selectedText,
  selectionTray,
  standStill,
  touchInto,
  touchOver,
  viewButton,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { member } from "../shared/task-list-page.ts";

const SEQUENCE = "序列標註";
const ENTITY = "實體辨識";
const CROSSES = {
  "zh-TW": "無法跨發言標記，請在同一則發言內選取",
  en: "Cannot mark across turns — select within a single turn",
};

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("對話串負責人"));
});

/** Turns with a speaker and a text only: their numbers are their places. */
const UNNUMBERED = { ...THREAD, turnId: null, replyTo: null };

/** An annotator with a dialogue open. */
interface Open {
  page: Page;
  taskId: string;
  itemId: string;
  person: TestAccount;
}

/** Makes the task and opens the dialogue that says `words` as its annotator. */
async function openDialogue(
  browser: Browser,
  leaderPage: Page,
  task: Pick<DialogueTask, "outputs"> & Partial<DialogueTask>,
  words = "第3則",
): Promise<Open> {
  const { task: made, team } = await dialogueTask(leaderPage, { talks: [LONG_TALK], ...task });
  const person = team.annotators[0]!;
  const { page } = await signedInPerson(browser, person);
  return { page, taskId: made.id, itemId: await openTalk(page, made.id, words), person };
}

/** The one block of the card, in either language. */
const onlyBlock = (page: Page) => annotationCard(page).getByRole("region").first();

/** Brings a text to the middle, so that the turn below it is in sight too, and waits for it to rest. */
async function toMiddle(text: Locator): Promise<void> {
  await text.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
  });
  await standStill(text);
}

/** The part of an element that shows, which has to be all of it, over the row that saves. */
async function expectOverActionRow(page: Page, element: Locator): Promise<void> {
  await expect(element).toBeInViewport({ ratio: 1 });
  const [box, row] = [await element.boundingBox(), await actionRow(page).boundingBox()];
  if (box === null || row === null) throw new Error("something is not drawn");
  expect(row.y - (box.y + box.height), "the room over the action row").toBeGreaterThanOrEqual(0);
}

/** The turn with the focus and the cursor, from 1; null when it is in none. */
function turnWithCursor(page: Page): Promise<number | null> {
  return page.evaluate(() => {
    const text = document.activeElement;
    const { segment } = text instanceof HTMLElement ? text.dataset : {};
    if (segment === undefined || text?.querySelector("[data-side]") == null) return null;
    return Number(segment) + 1;
  });
}

test("[04-02-S123] 對話串內的座標: the turn and the place in it, stored and drawn again there", async ({
  browser,
  page: leader,
}) => {
  const { page, taskId, itemId } = await openDialogue(browser, leader, {
    outputs: [OUTPUTS.entity],
  });
  const block = answerBlock(page, ENTITY);
  await dragOver(turnText(block, 3), 4, 7);
  await pressIn(block, "ORG");
  // The ninth and the tenth turn have the same number.
  await dragOver(turnText(block, 10), 9, 11);
  await expect(dialogueMarkRows(block)).toHaveText([
    "ORG台積電(#3: 4, 7)刪除",
    "ORG台北(#9: 9, 11)刪除",
  ]);
  await saveButton(page).click();
  await expect(saveState(page)).toHaveText(SAVED_AT);

  const { answer } = await readItem(page, taskId, itemId);
  expect(JSON.stringify(answer)).toContain('"utterance":3');
  await page.reload();
  await expect(dialogueMarkRows(block)).toHaveCount(2);
  await expect(turnText(block, 3).getByTestId("sequence-span")).toHaveText("台積電");
  await expect(turnText(block, 10).getByTestId("sequence-span")).toHaveText("台北");
  await expect(block.getByTestId("sequence-span")).toHaveCount(2);
});

for (const language of ["zh-TW", "en"] as const) {
  test(`[04-02-S124] 跨發言反白被拒, ${language}: said in sight over the action row, and nothing is added`, async ({
    browser,
    page: leader,
  }) => {
    const { page } = await openDialogue(browser, leader, { outputs: [OUTPUTS.entity] });
    if (language === "en") await switchLanguage(page, language);
    const block = onlyBlock(page);
    for (const size of [DESKTOP, PHONE]) {
      await page.setViewportSize(size);
      await toMiddle(turnText(block, 12));
      const scrolled = await page.evaluate(() => window.scrollY);
      await dragBetween(turnText(block, 12), 2, turnText(block, 13), 3);
      await expect(selectionTray(block).getByRole("alert")).toHaveText(CROSSES[language]);
      await expectOverActionRow(page, selectionTray(block));
      expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
      await expect(dialogueMarkRows(block)).toHaveCount(0);
    }

    await page.setViewportSize(DESKTOP);
    await dragOver(turnText(block, 12), 0, 2);
    await expect(block.getByRole("alert")).toHaveCount(0);
    // Let go on the row that saves, which is no part of the dialogue.
    await toMiddle(turnText(block, 12));
    await dragBetween(turnText(block, 12), 2, saveState(page), 2);
    await expect(selectionTray(block).getByRole("alert")).toHaveText(CROSSES[language]);
    expect(await selectedText(page)).toBe("");
    await dragOver(turnText(block, 12), 0, 2);
    await expect(block.getByRole("alert")).toHaveCount(0);

    await turnRow(block, 13).getByTestId("dialogue-speaker").dblclick();
    await expect(selectionTray(block).getByRole("alert")).toHaveText(CROSSES[language]);
    await expect(dialogueMarkRows(block)).toHaveCount(0);
  });
}

test("捲到最後一則再圈選: after a jump the press falls on the characters it aims at", async ({
  browser,
  page: leader,
}) => {
  const talk = Array.from({ length: 400 }, (_, index) => ({
    who: "Lin",
    say: `第${String(index + 1)}則：${"台積電在台北開會。".repeat(index % 7 === 0 ? 20 : 1)}`,
  }));
  const { page } = await openDialogue(browser, leader, {
    outputs: [OUTPUTS.entity],
    talks: [talk],
    thread: UNNUMBERED,
  });
  const block = answerBlock(page, ENTITY);
  await pressIn(block, "ORG");
  await dragOver(turnText(block, 399), 6, 9);
  await dragOver(turnText(block, 1), 4, 7);
  await dragOver(turnText(block, 200), 6, 9);
  await expect(dialogueMarkRows(block)).toHaveText([
    "ORG台積電(#399: 6, 9)刪除",
    "ORG台積電(#1: 4, 7)刪除",
    "ORG台積電(#200: 6, 9)刪除",
  ]);
  await toMiddle(turnText(block, 399));
  await dragBetween(turnText(block, 399), 2, turnText(block, 400), 3);
  await expectOverActionRow(page, selectionTray(block));
});

test("[04-02-S442] 只有序列標註的對話串照樣標: the same place in another turn, and the two refusals", async ({
  browser,
  page: leader,
}) => {
  const { page } = await openDialogue(browser, leader, { outputs: [OUTPUTS.sequence] });
  const block = answerBlock(page, SEQUENCE);
  await dragOver(turnText(block, 2), 0, 2);
  await pressIn(block, "ORG");
  await expect(dialogueMarkRows(block)).toHaveText(["ORG@王(#2: 0, 2)刪除"]);

  await test.step("(2) crosses the mark", async () => {
    await dragOver(turnText(block, 2), 1, 3);
    await expect(selectionTray(block).getByRole("alert")).toHaveText(
      "新圈選的範圍與既有標記相交：ORG「@王」，請重新圈選",
    );
    await expect(dialogueMarkRows(block)).toHaveCount(1);
  });
  await test.step("(3) leaves the turn", async () => {
    await dragBetween(turnText(block, 2), 4, turnText(block, 3), 2);
    await expect(block.getByRole("alert")).toHaveText([CROSSES["zh-TW"]]);
    await expect(dialogueMarkRows(block)).toHaveCount(1);
  });
  await test.step("(1) the same place in the third turn", async () => {
    await dragOver(turnText(block, 3), 0, 2);
    await pressIn(block, "ORG");
    await expect(dialogueMarkRows(block)).toHaveText([
      "ORG@王(#2: 0, 2)刪除",
      "ORG第3(#3: 0, 2)刪除",
    ]);
  });
});

test("[04-02-S452] 對話串用鍵盤走: up and down cross the turns, Shift does not, Tab leaves them all", async ({
  browser,
  page: leader,
}) => {
  const { page } = await openDialogue(browser, leader, { outputs: [OUTPUTS.sequence] });
  const block = answerBlock(page, SEQUENCE);
  const { keyboard } = page;
  /** On the last line of the second turn, which has two. */
  const toLastLine = async () => {
    await turnText(block, 2).focus();
    await keyboard.press("Home");
    await keyboard.press("ArrowUp");
    await turnText(block, 2).focus();
    while ((await turnWithCursor(page)) !== 2) await keyboard.press("ArrowDown");
    await keyboard.press("ArrowDown");
    expect(await turnWithCursor(page)).toBe(2);
  };
  await test.step("(1) down on the last line", async () => {
    await toLastLine();
    await keyboard.press("ArrowDown");
    await expect.poll(() => turnWithCursor(page)).toBe(3);
  });
  await test.step("(2) up on the first line", async () => {
    await keyboard.press("ArrowUp");
    await keyboard.press("ArrowUp");
    expect(await turnWithCursor(page)).toBe(2);
    await keyboard.press("ArrowUp");
    await expect.poll(() => turnWithCursor(page)).toBe(1);
  });
  await test.step("(3) with Shift", async () => {
    await toLastLine();
    await keyboard.press("Shift+ArrowDown");
    await keyboard.press("Shift+ArrowDown");
    expect(await turnWithCursor(page)).toBe(2);
    await expect(block.getByRole("alert")).toHaveCount(0);
    const waiting = turnText(block, 2).getByTestId("sequence-span-pending");
    expect((await waiting.allTextContents()).join("")).toMatch(/到高雄$/);
  });
  await test.step("(4) Tab", async () => {
    await toLastLine();
    await keyboard.press("Tab");
    expect(await turnWithCursor(page)).toBeNull();
    await expect(block.getByRole("button", { name: "PER", exact: true })).toBeFocused();
  });
  await test.step("the cursor stays in sight over what is said, all the way down", async () => {
    await turnText(block, 3).focus();
    for (let place = 4; place <= 25; place += 1) await keyboard.press("ArrowDown");
    await expect.poll(() => turnWithCursor(page)).toBe(25);
    const cursor = await turnText(block, 25).locator("[data-side]").boundingBox();
    const tray = await selectionTray(block).boundingBox();
    expect(cursor!.y + cursor!.height).toBeLessThanOrEqual(tray!.y);
  });
});

test("[04-02-S463] 連點三下選整則發言: exactly one entity, all of the second turn", async ({
  browser,
  page: leader,
}) => {
  const { page } = await openDialogue(browser, leader, { outputs: [OUTPUTS.entity] });
  const block = answerBlock(page, ENTITY);
  await pressIn(block, "ORG");
  for (const place of [2, 4]) {
    await standStill(turnText(block, place));
    await turnText(block, place).click({ clickCount: 3, position: { x: 60, y: 14 } });
    await expect(dialogueMarkRows(block)).toHaveCount(1);
    const { length } = Array.from(LONG_TALK[place - 1]!.say!);
    await expect(dialogueMarkRows(block)).toContainText(
      `(#${String(place)}: 0, ${String(length)})`,
    );
    await expect(block.getByRole("alert")).toHaveCount(0);
    await pressIn(block, "刪除");
  }
});

test("只用鍵盤標完: two marks in two turns, over one without a text", async ({
  browser,
  page: leader,
}) => {
  const talk = ["甲說的話", "乙說的話", "台積電開會", "", "在台北開會"].map((say, index) => ({
    say,
    who: `第${String(index + 1)}人`,
  }));
  const { page } = await openDialogue(
    browser,
    leader,
    { outputs: [OUTPUTS.sequence], talks: [talk], thread: UNNUMBERED },
    "甲說的話",
  );
  const block = answerBlock(page, SEQUENCE);
  const { keyboard } = page;
  const press = async (key: string, times: number) => {
    for (let at = 0; at < times; at += 1) await keyboard.press(key);
  };
  await viewButton(block, "plain").focus();
  await keyboard.press("Tab");
  expect(await turnWithCursor(page)).toBe(1);
  await press("ArrowDown", 2);
  await expect.poll(() => turnWithCursor(page)).toBe(3);
  await keyboard.press("Home");
  await press("Shift+ArrowRight", 3);
  await keyboard.press("Enter");
  await press("Tab", 2);
  await expect(block.getByRole("button", { name: "ORG", exact: true })).toBeFocused();
  await keyboard.press("Enter");
  await expect(dialogueMarkRows(block)).toHaveText(["ORG台積電(#3: 0, 3)刪除"]);

  await press("Shift+Tab", 2);
  expect(await turnWithCursor(page)).toBe(3);
  await keyboard.press("ArrowDown");
  await expect.poll(() => turnWithCursor(page)).toBe(5);
  await keyboard.press("Home");
  await keyboard.press("ArrowRight");
  await press("Shift+ArrowRight", 2);
  await keyboard.press("Enter");
  await press("Tab", 3);
  await keyboard.press("Enter");
  await expect(dialogueMarkRows(block)).toHaveText([
    "ORG台積電(#3: 0, 3)刪除",
    "LOC台北(#5: 1, 3)刪除",
  ]);
});

test("手指調整到另一則: the same sentence, and the mark just made keeps its range", async ({
  browser,
  page: leader,
}) => {
  const { taskId, person } = await openDialogue(browser, leader, { outputs: [OUTPUTS.entity] });
  const context = await browser.newContext({ ...devices["Pixel 7"], locale: "zh-TW" });
  const hand = await context.newPage();
  await signIn(hand, person);
  await openTalk(hand, taskId, "第3則");
  const block = answerBlock(hand, ENTITY);
  await block.getByRole("button", { name: "ORG", exact: true }).tap();
  await standStill(turnText(block, 3));
  await touchOver(turnText(block, 3), 4, 7);
  await expect(dialogueMarkRows(block)).toHaveText(["ORG台積電(#3: 4, 7)刪除"]);
  await touchInto(turnText(block, 4), 3);
  await expect(selectionTray(block).getByRole("alert")).toHaveText(CROSSES["zh-TW"]);
  await expectOverActionRow(hand, selectionTray(block));
  await progressText(hand).tap();
  await expect(dialogueMarkRows(block)).toHaveText(["ORG台積電(#3: 4, 7)刪除"]);
  await expect(turnText(block, 3).getByTestId("sequence-span")).toHaveText("台積電");
});
