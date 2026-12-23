/**
 * The row that saves and submits, at every width (annotation-submission task
 * 9.5; spec annotation-saving 「各種寬度的操作列」; ui-design §操作列, §響應式與
 * a11y): it stays where it is while a very long question scrolls, both buttons
 * can be pressed, and what a phone puts over the page leaves them free. A real
 * back end; waits are web-first assertions or expect.poll.
 */
import type { Browser, Locator, Page } from "@playwright/test";

import {
  OUTPUTS,
  answeringTask,
  questions,
  type OutputSetting,
} from "../shared/annotation-answering.ts";
import { DESKTOP, PHONE, TABLET, signedInPerson } from "../shared/annotation-list-page.ts";
import { addRole, answersTo, saveDraft, submitAnswer } from "../shared/annotation-submission.ts";
import {
  actionNote,
  actionRow,
  annotationCard,
  answerBlock,
  bypassTick,
  drawerHandle,
  guidelineDrawer,
  openToAnswer,
  readOwnItems,
  reasonBox,
  saveButton,
  saveState,
  submitButton,
  workspaceAddress,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { member, toast } from "../shared/task-list-page.ts";

const LANGUAGES = ["zh-TW", "en"] as const;
/** Several screens of question at every width. */
const LONG = `${"很長的一句範例文字。\n".repeat(120)}最後一行`;
const OUTPUTS_HERE: readonly OutputSetting[] = [OUTPUTS.singleLabel, OUTPUTS.singleDimension];

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("操作列負責人"));
});

/** An item with a long question, on a page of `size`, as its annotator left it. */
async function openLong(
  browser: Browser,
  leaderPage: Page,
  size: { width: number; height: number },
  leave: typeof saveDraft | typeof submitAnswer = saveDraft,
  alsoReviews = false,
): Promise<Page> {
  const { task, team } = await answeringTask(leaderPage, {
    name: "操作列",
    outputs: OUTPUTS_HERE,
    records: questions(2, undefined, { message: LONG }),
    beforeRound: async ({ id }, { annotators }) => {
      if (alsoReviews) await addRole(leaderPage, id, annotators[0]!, "reviewer");
    },
  });
  const { page } = await signedInPerson(browser, team.annotators[0]!, size);
  const context = { taskId: task.id };
  const [item] = await readOwnItems(page, context);
  await leave(page, context, item!.datasetItemId, answersTo(OUTPUTS_HERE));
  await openToAnswer(page, workspaceAddress(context, item!.datasetItemId));
  return page;
}

/** Whether a press in the middle of each button reaches it. */
async function expectReachable(page: Page): Promise<void> {
  for (const button of [saveButton(page), submitButton(page)]) {
    await expect.poll(() => isReached(button)).toBe(true);
  }
}

function isReached(button: Locator): Promise<boolean> {
  return button.evaluate((element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  });
}

/** Where a part is on the screen. */
async function boxOf(part: Locator) {
  const box = await part.boundingBox();
  if (box === null) throw new Error("it is not drawn");
  return { ...box, right: box.x + box.width, bottom: box.y + box.height };
}

/** Both buttons side by side, whole, and in the window. */
async function expectOneLine(page: Page): Promise<void> {
  const save = await boxOf(saveButton(page));
  const submit = await boxOf(submitButton(page));
  expect(Math.abs(save.y - submit.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(save.height - submit.height)).toBeLessThanOrEqual(1);
  expect(save.right).toBeLessThanOrEqual(submit.x);
  const row = await boxOf(actionRow(page));
  expect(submit.right).toBeLessThanOrEqual(row.right);
  const state = await boxOf(saveState(page));
  expect(state.x).toBeGreaterThanOrEqual(row.x);
  expect(state.right).toBeLessThanOrEqual(save.x);
  expect(
    await page.evaluate(() => {
      const root = document.documentElement;
      return root.scrollWidth <= root.clientWidth + 1;
    }),
  ).toBe(true);
}

const fromEnd = (page: Page) =>
  page.evaluate(() => {
    const root = document.documentElement;
    return Math.round(root.scrollHeight - root.clientHeight - window.scrollY);
  });

for (const [name, size] of [
  ["375", PHONE],
  ["768", TABLET],
  ["1440", DESKTOP],
] as const) {
  test(`各種寬度的操作列 at ${name}: it stays while a long question scrolls, and the last line comes out`, async ({
    browser,
    page: leaderPage,
  }) => {
    const page = await openLong(browser, leaderPage, size);
    for (const language of LANGUAGES) {
      await test.step(language, async () => {
        if (language === "en") await switchLanguage(page, language);
        await page.evaluate(() => {
          window.scrollTo(0, 0);
        });
        await expect(saveState(page)).toHaveText(/\d{2}\/\d{2} \d{2}:\d{2}$/);
        await expectOneLine(page);
        await expectReachable(page);
        const { x, y, width } = await boxOf(actionRow(page));

        // Over the question: the columns beside it scroll by themselves.
        await page.mouse.move(x + width / 2, y - 60);
        await page.mouse.wheel(0, 900);
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
        expect(await fromEnd(page)).toBeGreaterThan(0);
        expect((await boxOf(actionRow(page))).y).toBeCloseTo(y, 0);
        await expectReachable(page);

        // By script: a wheel this long is still being worked off when the next language begins.
        await page.evaluate(() => {
          window.scrollTo(0, document.documentElement.scrollHeight);
        });
        await expect.poll(() => fromEnd(page)).toBeLessThanOrEqual(1);
        const row = await boxOf(actionRow(page));
        expect(row.y).toBeCloseTo(y, 0);
        expect((await boxOf(annotationCard(page))).bottom).toBeLessThanOrEqual(row.y);
        await expectReachable(page);
      });
    }
  });
}

/** The line above the buttons in the three cases that have one, and whether each button is off. */
const LINES = [
  {
    who: "an annotator's submitted item",
    alsoReviews: false,
    leave: submitAnswer,
    off: ["true", "false"],
    words: {
      "zh-TW": "這一筆已經送出。要修改的話，改好之後再按一次「送出標記」。",
      en: "This item has been submitted. To change it, edit your answer and press “Submit” again.",
    },
  },
  {
    who: "a draft of who also reviews",
    alsoReviews: true,
    leave: saveDraft,
    off: ["false", "false"],
    words: {
      "zh-TW": "你在這個任務也負責審核或管理，這一筆送出之後就不能再改。",
      en: "You also review or manage this task, so you can't change this item after you submit it.",
    },
  },
  {
    who: "a submitted item of who also reviews",
    alsoReviews: true,
    leave: submitAnswer,
    off: ["true", "true"],
    words: {
      "zh-TW":
        "這一筆已經送出，不能再改，因為你在這個任務看得到或看過其他人的答案。有錯會在審核時修正。",
      en: "This item has been submitted and can't be changed, because you can see, or have seen, other people's answers in this task. Any mistake is corrected in review.",
    },
  },
] as const;

for (const { who, alsoReviews, leave, off, words } of LINES) {
  test(`各種寬度的操作列 at 375: the line is whole, over both buttons (${who})`, async ({
    browser,
    page: leaderPage,
  }) => {
    const page = await openLong(browser, leaderPage, PHONE, leave, alsoReviews);
    for (const language of LANGUAGES) {
      if (language === "en") await switchLanguage(page, language);
      const note = actionNote(page);
      await expect(note).toHaveText(words[language]);
      const isCut = await note.evaluate(
        (element) =>
          element.scrollWidth > element.clientWidth + 1 ||
          element.scrollHeight > element.clientHeight + 1,
      );
      expect(isCut).toBe(false);
      expect((await boxOf(note)).bottom).toBeLessThanOrEqual((await boxOf(saveButton(page))).y);
      await expect(saveButton(page)).toHaveAttribute("aria-disabled", off[0]);
      await expect(submitButton(page)).toHaveAttribute("aria-disabled", off[1]);
      await expectOneLine(page);

      // The room for the row grows with the line.
      await page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight);
      });
      await expect.poll(() => fromEnd(page)).toBeLessThanOrEqual(1);
      expect((await boxOf(annotationCard(page))).bottom).toBeLessThanOrEqual(
        (await boxOf(actionRow(page))).y,
      );
    }
  });
}

test("各種寬度的操作列 at 375: the drawer lies over it only while it is open", async ({
  browser,
  page: leaderPage,
}) => {
  const page = await openLong(browser, leaderPage, PHONE);
  await expectReachable(page);
  expect((await boxOf(actionRow(page))).bottom).toBeLessThanOrEqual(
    (await boxOf(drawerHandle(page))).y + 1,
  );

  await drawerHandle(page).click();
  await expect(drawerHandle(page)).toHaveAttribute("aria-expanded", "true");
  await expect(guidelineDrawer(page)).toBeInViewport();
  await expect.poll(() => isReached(submitButton(page))).toBe(false);

  await drawerHandle(page).click();
  await expect(drawerHandle(page)).toHaveAttribute("aria-expanded", "false");
  await expectReachable(page);
});

test("各種寬度的操作列 at 375: neither the reason being typed nor an error that stays is in its way", async ({
  browser,
  page: leaderPage,
}) => {
  const page = await openLong(browser, leaderPage, PHONE);
  const block = answerBlock(page, "單維度");
  await bypassTick(block).click();
  await reasonBox(block).click();
  await page.keyboard.type("測試理由");

  await expect(reasonBox(block)).toBeFocused();
  await expect(reasonBox(block)).toHaveValue("測試理由");
  const box = await boxOf(reasonBox(block));
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.bottom).toBeLessThanOrEqual((await boxOf(actionRow(page))).y);
  await expectReachable(page);

  await page.route("**/annotation-draft?*", (route) => route.abort());
  await saveButton(page).click();
  await expect(toast(page)).toHaveAttribute("data-variant", "error");
  await expect(toast(page)).toContainText("沒有收到回應，不確定有沒有存入。");
  expect((await boxOf(toast(page))).bottom).toBeLessThanOrEqual((await boxOf(actionRow(page))).y);
  await expectReachable(page);
  await expect(saveState(page)).toHaveText("尚未儲存的變更");

  // It stays, and the button is pressed under it.
  await page.unroute("**/annotation-draft?*");
  await saveButton(page).click();
  await expect(toast(page)).toHaveText(/已儲存/);
});
