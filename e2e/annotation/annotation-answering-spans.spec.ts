/**
 * Marking a text with a mouse, the keyboard and a finger in the workspace
 * (annotation-answering 10.3, design D9; spec 04-02 §序列標註, §實體辨識,
 * §項目對任務的位置), in a real browser against the real back end. A finger is
 * the browser's emulation; the same steps run in WebKit by hand, not in CI.
 */
import { devices, type Browser, type Locator, type Page } from "@playwright/test";

import {
  OUTPUTS,
  PAIR,
  SENTENCE,
  answeringTask,
  questions,
  type AnsweringTask,
} from "../shared/annotation-answering.ts";
import { DESKTOP, PHONE, signedInPerson } from "../shared/annotation-list-page.ts";
import {
  annotationCard,
  answerBlock,
  dragBetween,
  dragOver,
  keyOver,
  markRows,
  markedText,
  pressIn,
  progressText,
  readOwnItems,
  selectedText,
  touchOver,
  workspaceAddress,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { member } from "../shared/task-list-page.ts";

const SEQUENCE = "序列標註";
const ENTITY = "實體辨識";
const HELP = {
  "zh-TW": "用方向鍵移動，按住 Shift 選取，按 Enter 完成，按 Esc 取消。",
  en: "Move with the arrow keys, hold Shift to select, press Enter to finish or Esc to cancel.",
};

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("圈選負責人"));
});

/** The first item of a task, for a mouse and a keyboard and, in a window of its own, for a finger. */
interface Answering {
  /** The desktop page. */
  desk: Page;
  /** Opens the same item on a phone with a touch screen. */
  phone: () => Promise<Page>;
}

async function openTask(
  browser: Browser,
  leaderPage: Page,
  task: Pick<AnsweringTask, "outputs"> & Partial<AnsweringTask>,
): Promise<Answering> {
  const { task: made, team } = await answeringTask(leaderPage, {
    name: "圈選",
    records: questions(2),
    ...task,
  });
  const person = team.annotators[0]!;
  const { page: desk } = await signedInPerson(browser, person);
  const [item] = await readOwnItems(desk, { taskId: made.id });
  const address = workspaceAddress({ taskId: made.id }, item!.datasetItemId);
  const open = async (page: Page) => {
    await page.goto(address);
    await expect(annotationCard(page)).toBeVisible();
    return page;
  };
  return {
    desk: await open(desk),
    phone: async () => {
      const context = await browser.newContext({ ...devices["Pixel 7"], locale: "zh-TW" });
      const page = await context.newPage();
      await signIn(page, person);
      return open(page);
    },
  };
}

/** Empties the answers, which live on the page only. */
async function startOver(page: Page): Promise<void> {
  await page.reload();
  await expect(annotationCard(page)).toBeVisible();
}

const status = (page: Page) => page.getByTestId("ws-answer-status");
/** Waits until a finger's selection has rested long enough to count. */
const settled = (page: Page, text: string) => expect(status(page)).toHaveText(`已選取「${text}」`);
const tapIn = (block: Locator, name: string) =>
  block.getByRole("button", { name, exact: true }).tap();
const tapElsewhere = (page: Page) => progressText(page).tap();

/** The one row of a block, and the line under its text in the type's colour. */
async function expectOne(block: Locator, type: string, text: string, place: string): Promise<void> {
  const rows = markRows(block);
  await expect(rows).toHaveCount(1);
  await expect(rows).toHaveText(`${type}${text}${place}刪除`);
  await expectUnderlined(block, type, text);
}

async function expectUnderlined(block: Locator, type: string, text: string): Promise<void> {
  const mark = markedText(block).locator(`[data-testid=sequence-span][data-label=${type}]`);
  await expect(mark).toHaveText(text);
  await expect(mark).toHaveCSS("border-bottom-style", "solid");
  await expect(mark).toHaveCSS("border-bottom-width", "2px");
}

test("[04-02-S95] 序列標註記字元位置: by mouse, by keyboard and by finger, each exactly one mark", async ({
  browser,
  page,
}) => {
  const { desk, phone } = await openTask(browser, page, { outputs: [OUTPUTS.sequence] });
  const block = answerBlock(desk, SEQUENCE);

  await test.step("(1) mouse, and 刪除 takes it away", async () => {
    await dragOver(markedText(block), 1, 4);
    await pressIn(block, "ORG");
    await expectOne(block, "ORG", "台積電", "(1, 4)");
    await pressIn(block, "刪除");
    await expect(markRows(block)).toHaveCount(0);
    await expect(block.getByTestId("sequence-span")).toHaveCount(0);
  });

  for (const language of ["zh-TW", "en"] as const) {
    await test.step(`(2) keyboard, ${language}`, async () => {
      if (language === "en") await switchLanguage(desk, language);
      const inEither = annotationCard(desk).getByRole("region").first();
      const text = markedText(inEither);
      await text.focus();
      await desk.keyboard.press("Home");
      await expect(inEither.getByText(HELP[language], { exact: true })).toBeVisible();
      await keyOver(text, 1, 4);
      await pressIn(inEither, "ORG");
      await expect(markRows(inEither)).toHaveCount(1);
      await expect(markRows(inEither)).toContainText("台積電(1, 4)");
      await expectUnderlined(inEither, "ORG", "台積電");
      await markRows(inEither).getByRole("button").click();
    });
  }

  const hand = await phone();
  const touched = answerBlock(hand, SEQUENCE);
  const text = markedText(touched);
  await test.step("(3) finger, at rest for 0.8 seconds", async () => {
    await touchOver(text, 1, 4);
    await settled(hand, "台積電");
    await tapIn(touched, "ORG");
    await expectOne(touched, "ORG", "台積電", "(1, 4)");
  });

  await test.step("(4) finger, one end adjusted after that: the last range", async () => {
    await startOver(hand);
    await touchOver(text, 1, 4);
    await settled(hand, "台積電");
    await touchOver(text, 1, 7, true);
    await settled(hand, "台積電董事長");
    await tapIn(touched, "ORG");
    await expectOne(touched, "ORG", "台積電董事長", "(1, 7)");
  });

  await test.step("(5) finger, a second one after a tap elsewhere: the first stays", async () => {
    await startOver(hand);
    await touchOver(text, 1, 4);
    await settled(hand, "台積電");
    await tapIn(touched, "ORG");
    await tapElsewhere(hand);
    await touchOver(text, 7, 10);
    await settled(hand, "魏哲家");
    await tapIn(touched, "PER");
    await expect(markRows(touched)).toHaveText(["ORG台積電(1, 4)刪除", "PER魏哲家(7, 10)刪除"]);
    await expectUnderlined(touched, "ORG", "台積電");
    await expectUnderlined(touched, "PER", "魏哲家");
  });
});

test("[04-02-S104] 實體兩種順序都行: six ways to select, each exactly one entity", async ({
  browser,
  page,
}) => {
  const { desk, phone } = await openTask(browser, page, { outputs: [OUTPUTS.entity] });
  const block = answerBlock(desk, ENTITY);
  for (const [way, select] of [
    ["(1) mouse", dragOver],
    ["(2) keyboard", keyOver],
  ] as const) {
    await test.step(`${way}, the selection first`, async () => {
      await startOver(desk);
      await select(markedText(block), 1, 4);
      await expect(markRows(block)).toHaveCount(0);
      await pressIn(block, "ORG");
      await expectOne(block, "ORG", "台積電", "(1, 4)");
    });
    await test.step(`${way}, the type first`, async () => {
      await startOver(desk);
      await pressIn(block, "ORG");
      await select(markedText(block), 1, 4);
      await expectOne(block, "ORG", "台積電", "(1, 4)");
    });
  }

  const hand = await phone();
  const touched = answerBlock(hand, ENTITY);
  const text = markedText(touched);
  const finger = async (step: string, act: () => Promise<void>) => {
    await test.step(step, async () => {
      await startOver(hand);
      await act();
    });
  };
  await finger("(3) finger at rest, the selection first", async () => {
    await touchOver(text, 1, 4);
    await settled(hand, "台積電");
    await tapIn(touched, "ORG");
    await expectOne(touched, "ORG", "台積電", "(1, 4)");
  });
  await finger("(3) finger at rest, the type first", async () => {
    await tapIn(touched, "ORG");
    await touchOver(text, 1, 4);
    await expect(markRows(touched)).toHaveText(["ORG台積電(1, 4)刪除"]);
    expect(await selectedText(hand)).toBe("台積電");
    await tapElsewhere(hand);
    await expectOne(touched, "ORG", "台積電", "(1, 4)");
  });
  await finger("(4) finger, a type before 0.8 seconds: what is selected at the press", async () => {
    await touchOver(text, 1, 4);
    await tapIn(touched, "ORG");
    await expectOne(touched, "ORG", "台積電", "(1, 4)");
  });
  await finger("(5) finger, adjusted, the selection first", async () => {
    await touchOver(text, 1, 4);
    await settled(hand, "台積電");
    await touchOver(text, 1, 7, true);
    await settled(hand, "台積電董事長");
    await tapIn(touched, "ORG");
    await expectOne(touched, "ORG", "台積電董事長", "(1, 7)");
  });
  await finger("(5) finger, adjusted, the type first: the entity is replaced", async () => {
    await tapIn(touched, "ORG");
    await touchOver(text, 1, 4);
    await expect(markRows(touched)).toHaveText(["ORG台積電(1, 4)刪除"]);
    await touchOver(text, 1, 7, true);
    await expect(markRows(touched)).toHaveText(["ORG台積電董事長(1, 7)刪除"]);
    await tapElsewhere(hand);
    await expectOne(touched, "ORG", "台積電董事長", "(1, 7)");
  });
  await finger("(6) finger, still down past 0.8 seconds: nothing before it lifts", async () => {
    await hand.clock.install();
    await tapIn(touched, "ORG");
    await touchOver(text, 1, 4, false, async () => {
      await hand.clock.runFor(1200);
      await expect(markRows(touched)).toHaveCount(0);
      expect(await selectedText(hand)).toBe("台積電");
    });
    await hand.clock.runFor(800);
    await expect(markRows(touched)).toHaveText(["ORG台積電(1, 4)刪除"]);
  });
});

test("鍵盤圈選之後用手指選類型: on a phone with a keyboard the first tap marks, and nothing moves under it", async ({
  browser,
  page,
}) => {
  const { phone } = await openTask(browser, page, { outputs: [OUTPUTS.sequence] });
  const hand = await phone();
  const block = answerBlock(hand, SEQUENCE);
  await keyOver(markedText(block), 1, 4);
  await settled(hand, "台積電");
  const type = block.getByRole("button", { name: "ORG", exact: true });
  const before = await type.boundingBox();

  await type.tap();

  await expectOne(block, "ORG", "台積電", "(1, 4)");
  await expect(markedText(block)).not.toBeFocused();
  expect((await type.boundingBox())!.y).toBeCloseTo(before!.y, 0);
});

test("選取結束之後是新的一筆: a second long press at the same place marks again after a deletion, and is refused without one", async ({
  browser,
  page,
}) => {
  const { phone } = await openTask(browser, page, { outputs: [OUTPUTS.entity] });
  const hand = await phone();
  const block = answerBlock(hand, ENTITY);
  const text = markedText(block);
  await tapIn(block, "ORG");
  await touchOver(text, 1, 4);
  await expect(markRows(block)).toHaveText(["ORG台積電(1, 4)刪除"]);
  await tapIn(block, "刪除");
  await expect(markRows(block)).toHaveCount(0);

  await touchOver(text, 1, 4);
  await expect(markRows(block)).toHaveText(["ORG台積電(1, 4)刪除"]);
  await touchOver(text, 1, 4);
  await expect(block.getByRole("alert")).toHaveText(
    "新圈選的範圍與既有標記相交：ORG「台積電」，請重新圈選",
  );
  await expect(markRows(block)).toHaveCount(1);
});

const PAIR_TASK = { records: questions(2, () => ({}), PAIR), itemNames: ["前提", ""] } as const;

for (const [id, block, type, noun] of [
  ["[04-02-S290] 配對任務可以在第二段標序列範圍", SEQUENCE, "PER", OUTPUTS.sequence],
  ["[04-02-S298] 配對任務可以在第二段建立實體", ENTITY, "PER", OUTPUTS.entity],
] as const) {
  test(`${id}: its places count from the start of the second text`, async ({ browser, page }) => {
    const { desk } = await openTask(browser, page, { ...PAIR_TASK, outputs: [noun] });
    const answer = answerBlock(desk, block);
    await dragOver(markedText(answer, 1), 0, 2);
    await pressIn(answer, type);

    await expect(markRows(answer)).toHaveText([`${type}\u{1F44D}\u{1F3FD}hypothesis(0, 2)刪除`]);
    await expect(markedText(answer, 1).getByTestId("sequence-span")).toHaveCount(1);
    await expect(markedText(answer, 0).getByTestId("sequence-span")).toHaveCount(0);
  });
}

test("[04-02-S307] 配對任務跨塊拖曳不建立範圍: nothing is marked and nothing waits", async ({
  browser,
  page,
}) => {
  const { desk } = await openTask(browser, page, { ...PAIR_TASK, outputs: [OUTPUTS.sequence] });
  const block = answerBlock(desk, SEQUENCE);
  await dragBetween(markedText(block, 0), 3, markedText(block, 1), 4);

  await expect.poll(() => selectedText(desk)).toBe("");
  await expect(block.getByTestId("sequence-span-pending")).toHaveCount(0);
  await pressIn(block, "PER");
  await expect(markRows(block)).toHaveCount(0);
});

test("[04-02-S373] 位置把組合的表情符號照組成的部分計算: 天氣 after an emoji of two parts is 4 to 6", async ({
  browser,
  page,
}) => {
  const { desk } = await openTask(browser, page, {
    outputs: [OUTPUTS.sequence],
    records: questions(2, () => ({}), { message: "\u{1F44D}\u{1F3FD}今天天氣很好" }),
  });
  const block = answerBlock(desk, SEQUENCE);
  await dragOver(markedText(block), 4, 6);
  await pressIn(block, "PER");

  await expectOne(block, "PER", "天氣", "(4, 6)");
});

/** The cursor's place in string units, and the text's lines as the browser broke them. */
function cursorAndLines(text: Locator): Promise<{ at: number; lines: [number, number][] }> {
  return text.evaluate((element) => {
    const cursor = element.querySelector<HTMLElement>("[data-testid=span-cursor]");
    if (cursor === null) throw new Error("no cursor");
    const before = document.createRange();
    before.selectNodeContents(element);
    if (cursor.dataset.side === "after") before.setEndAfter(cursor);
    else before.setEndBefore(cursor);
    const lines: [number, number][] = [];
    let index = 0;
    let bottom = Number.NEGATIVE_INFINITY;
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      for (let at = 0; at < (node.textContent ?? "").length; at += 1) {
        const character = document.createRange();
        character.setStart(node, at);
        character.setEnd(node, at + 1);
        const box = character.getBoundingClientRect();
        if (box.top + box.height / 2 > bottom) lines.push([index, index]);
        bottom = Math.max(bottom, box.bottom);
        index += 1;
        lines[lines.length - 1]![1] = index;
      }
    }
    return { at: before.toString().length, lines };
  });
}

test("折成好幾行的文字: up, down, Home and End go by the lines on the screen, and Shift selects what is passed", async ({
  browser,
  page,
}) => {
  const words = SENTENCE.replace("\u{1F600}", "").repeat(4);
  const { desk } = await openTask(browser, page, {
    outputs: [OUTPUTS.sequence],
    records: questions(2, () => ({}), { message: words }),
  });
  await desk.setViewportSize(PHONE);
  const block = answerBlock(desk, SEQUENCE);
  const text = markedText(block);
  await text.focus();
  await desk.keyboard.press("Home");
  const { lines } = await cursorAndLines(text);
  expect(lines.length).toBeGreaterThan(3);
  const [first, second, third] = lines as [[number, number], [number, number], [number, number]];
  const column = 5;
  const middle = second[0] + column;

  /** Puts the cursor into the middle of the second line, with nothing selected. */
  const toMiddle = async () => {
    await desk.keyboard.press("Escape");
    const { at } = await cursorAndLines(text);
    const key = at < middle ? "ArrowRight" : "ArrowLeft";
    for (let left = Math.abs(middle - at); left > 0; left -= 1) await desk.keyboard.press(key);
    expect((await cursorAndLines(text)).at).toBe(middle);
  };
  // Every character is as wide as the next, so the column is the same number.
  for (const [key, to] of [
    ["ArrowUp", first[0] + column],
    ["ArrowDown", third[0] + column],
    ["Home", second[0]],
    ["End", second[1]],
  ] as const) {
    await test.step(key, async () => {
      await toMiddle();
      await desk.keyboard.press(key);
      await expect.poll(async () => (await cursorAndLines(text)).at).toBe(to);

      await toMiddle();
      await desk.keyboard.press(`Shift+${key}`);
      await expect.poll(async () => (await cursorAndLines(text)).at).toBe(to);
      await expect
        .poll(async () =>
          (await text.getByTestId("sequence-span-pending").allTextContents()).join(""),
        )
        .toBe(words.slice(Math.min(middle, to), Math.max(middle, to)));
    });
  }
});
