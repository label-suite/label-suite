/**
 * An answer that a review locks, in a real browser with a real back end
 * (annotation-answer-lock task 5.1; spec 04-02 §作答被鎖住的兩種情況): the review
 * comes while the annotator has the item open, the round ends, or a reviewer
 * only looks and decides. The reviews are sent through the platform, by the
 * reviewer in a browser context of his own. Waits are web-first assertions or
 * expect.poll.
 */
import type { Browser, Locator, Page } from "@playwright/test";

import { OUTPUTS } from "../shared/annotation-answering.ts";
import {
  DESKTOP,
  listAddress,
  listRows,
  openAnnotationList,
  signedInPerson,
} from "../shared/annotation-list-page.ts";
import {
  LANGUAGES,
  decisionButton,
  openUnit,
  readUnits,
  reviewTask,
  savedDecisions,
  sendReview,
  type Language,
} from "../shared/annotation-review.ts";
import { answersTo, readAnswer, submitAnswer } from "../shared/annotation-submission.ts";
import { LABELS, labelAnswer } from "../shared/annotation-work.ts";
import {
  actionNote,
  actionRow,
  annotationCard,
  openToAnswer,
  readOwnItems,
  readableTask,
  sampleInAddress,
  saveButton,
  saveState,
  submitButton,
  workspaceAddress,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { member, toast } from "../shared/task-list-page.ts";
import { endRound } from "../shared/round-end.ts";
import { startOfficialRun } from "../shared/trial-rounds.ts";
import { tabBar } from "../shared/workspace-tabs.ts";

test.describe.configure({ timeout: 60_000 });

type Lock = "disputed" | "finalized";

const TITLE = {
  disputed: { "zh-TW": "此標記已進入審核", en: "This annotation is under review" },
  finalized: { "zh-TW": "此標記結果已定稿", en: "This annotation is finalized" },
} as const;
const LOST = {
  disputed: {
    "zh-TW": "此標記已進入審核，無法再修改或送出。剛才的內容沒有存入。",
    en: "This annotation is under review and can no longer be edited or submitted. Your latest input was not saved.",
  },
  finalized: {
    "zh-TW": "此標記結果已定稿，無法再修改或送出。剛才的內容沒有存入。",
    en: "This annotation is finalized and can no longer be edited or submitted. Your latest input was not saved.",
  },
} as const;
const ROUND_OVER = {
  "zh-TW": "這一回合已經結束，不能再修改或送出。",
  en: "This round has ended. You can no longer change or submit this item.",
} as const;
const SUBMITTED = { "zh-TW": "標記已送出", en: "Submitted" } as const;
/** The colours of a lock: its notice above the question, and the one that is told. */
const TONES = { disputed: "warning", finalized: "info" } as const;
const PHONE = { width: 390, height: 844 };
const WIDE = { width: 1470, height: 900 };

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("鎖定負責人"));
});

const lockNotice = (page: Page) => page.getByTestId("ws-lock-notice");
const label = (page: Page, name: string) =>
  annotationCard(page).getByRole("button", { name, exact: true });

async function speak(page: Page, language: Language): Promise<void> {
  if ((await page.locator("html").getAttribute("lang")) !== language)
    await switchLanguage(page, language);
}

/** Whether the browser would ask before the page goes: something is not saved. */
function holdsUnsaved(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
}

/** Expects the answer to be there to be looked at only, with 「退款」 as what was chosen. */
async function expectLookOnly(page: Page): Promise<void> {
  await expect(annotationCard(page).getByRole("button")).toHaveCount(0);
  await expect(annotationCard(page).getByText(LABELS.first)).toContainText(/已選取|Selected/);
  for (const button of [saveButton(page), submitButton(page)]) {
    await expect(button).toBeVisible();
    await expect(button).toHaveAttribute("aria-disabled", "true");
  }
}

/** Expects `part` to be painted with the text and the ground of a tone. */
async function expectTone(part: Locator, tone: "info" | "warning"): Promise<void> {
  await expect
    .poll(() =>
      part.evaluate((element, name) => {
        const probe = document.createElement("span");
        probe.style.color = `var(--color-${name})`;
        probe.style.backgroundColor = `var(--color-${name}-bg)`;
        document.body.append(probe);
        const wanted = getComputedStyle(probe);
        const { color, backgroundColor } = getComputedStyle(element);
        const same = color === wanted.color && backgroundColor === wanted.backgroundColor;
        probe.remove();
        return same;
      }, tone),
    )
    .toBe(true);
}

/**
 * Expects every part to be whole inside the window once it is scrolled to, with
 * nothing of it cut off, and the page not to be wider than the window.
 */
async function expectInside(page: Page, parts: readonly Locator[]): Promise<void> {
  const { width, height } = page.viewportSize()!;
  for (const part of parts) {
    // What does not scroll with the page, like a notice at its top, stays where it is.
    await part.scrollIntoViewIfNeeded();
    const box = await part.boundingBox();
    if (box === null) throw new Error("it is not drawn");
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    const cut = await part.evaluate((each) =>
      Math.max(each.scrollWidth - each.clientWidth, each.scrollHeight - each.clientHeight),
    );
    expect(cut).toBeLessThanOrEqual(0);
  }
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(over).toBeLessThanOrEqual(0);
}

/** An annotator in the official run, with the first items submitted and the rest not. */
async function officialRun(browser: Browser, leader: Page, submitted: number) {
  const { task, team } = await readableTask(leader, { samples: 2, team: { arbiter: false } });
  await endRound(leader, task.id);
  await startOfficialRun(leader, task.id);
  const context = { taskId: task.id, runType: "official_run" } as const;
  const { page } = await signedInPerson(browser, team.annotators[0]!);
  const items = await readOwnItems(page, context);
  for (const { datasetItemId } of items.slice(0, submitted)) {
    await submitAnswer(page, context, datasetItemId, labelAnswer(LABELS.first));
  }
  const { page: reviewer } = await signedInPerson(browser, team.reviewer);
  const units = await readUnits(reviewer, task.id, "official_run");
  /** Has the reviewer send his review of an item. */
  const review = async (itemId: string, state: Lock) => {
    const unit = units.find(({ sample }) => sample.datasetItemId === itemId);
    if (unit === undefined) throw new Error("the item has no unit");
    await sendReview(reviewer, task.id, unit.unitId, state, "official_run");
  };
  return { page, context, items, review };
}

test("[04-02-S329] 開著頁面時被鎖住會說明: what he submitted is back, and one notice says why", async ({
  browser,
  page: leader,
}) => {
  const { page, context, items, review } = await officialRun(browser, leader, 8);
  /** Opens an item, changes it or not, and has its review sent. */
  const openAndLock = async (
    itemId: string,
    language: Language,
    state: Lock,
    isChanged: boolean,
  ) => {
    await openToAnswer(page, workspaceAddress(context, itemId));
    await speak(page, language);
    await expect(label(page, LABELS.first)).toHaveAttribute("aria-pressed", "true");
    if (isChanged) {
      await label(page, LABELS.second).click();
      expect(await holdsUnsaved(page)).toBe(true);
    }
    await review(itemId, state);
  };
  const expectGivenUp = async (itemId: string, language: Language, state: Lock) => {
    await expect(toast(page)).toHaveCount(1);
    await expect(toast(page).locator("[data-slot=toast-text]")).toHaveText(LOST[state][language]);
    await expectTone(toast(page), TONES[state]);
    await expect(page.getByRole("note", { name: TITLE[state][language] })).toBeVisible();
    await expectTone(lockNotice(page), TONES[state]);
    await expectLookOnly(page);
    expect(await holdsUnsaved(page)).toBe(false);
    expect(sampleInAddress(page)).toBe(itemId);
    const { outputs } = await readAnswer(page, context, itemId);
    expect(outputs).toEqual(labelAnswer(LABELS.first));
  };

  for (const [index, language] of LANGUAGES.entries()) {
    const own = items.slice(index * 4, index * 4 + 4).map(({ datasetItemId }) => datasetItemId);
    await test.step(`(1) changed, 「送出標記」 (${language})`, async () => {
      await openAndLock(own[0]!, language, "disputed", true);
      await submitButton(page).click();
      await expectGivenUp(own[0]!, language, "disputed");
      await expect(submitButton(page)).toBeFocused();
    });
    await test.step(`(2) changed, another tab and back (${language})`, async () => {
      await openAndLock(own[1]!, language, "disputed", true);
      await tabBar(page).getByRole("tab").first().click();
      await expect(page.getByTestId("ws-root")).toHaveCount(0);
      await tabBar(page).getByRole("tab").nth(1).click();
      await expectGivenUp(own[1]!, language, "disputed");
    });
    await test.step(`(3) not changed, 「送出標記」 (${language})`, async () => {
      await openAndLock(own[2]!, language, "disputed", false);
      // Nothing on the page tells: without the lock the next one would open just the same.
      expect((await readAnswer(page, context, own[2]!)).lock).toBe("in_review");
      await submitButton(page).click();
      await expect.poll(() => sampleInAddress(page)).toBe(items[8]!.datasetItemId);
      await expect(label(page, LABELS.first)).toBeVisible();
      await expect(lockNotice(page)).toHaveCount(0);
      await expect(page.locator("body")).not.toContainText(TITLE.disputed[language]);
    });
    await test.step(`(4) finalized, changed, 「送出標記」 (${language})`, async () => {
      await openAndLock(own[3]!, language, "finalized", true);
      await submitButton(page).click();
      await expectGivenUp(own[3]!, language, "finalized");
    });
  }

  await test.step("the list says nothing of it", async () => {
    await speak(page, "zh-TW");
    await openAnnotationList(page, listAddress(context));
    const [locked, last] = [listRows(page).nth(0), listRows(page).nth(6)];
    await expect(locked).toContainText("已送出");
    await expect(last).toContainText("已送出");
    await expect(listRows(page).filter({ hasText: /審核|定稿|鎖/ })).toHaveCount(0);
  });
});

test("鎖定提示、通知與按鈕都在畫面裡: at 1470 and 390, in both languages", async ({
  browser,
  page: leader,
}) => {
  const { page, context, items, review } = await officialRun(browser, leader, 2);
  for (const [index, state] of (["disputed", "finalized"] as const).entries()) {
    const itemId = items[index]!.datasetItemId;
    await review(itemId, state);
    for (const size of [WIDE, PHONE]) {
      await page.setViewportSize(size);
      await page.goto(workspaceAddress(context, itemId));
      for (const language of LANGUAGES) {
        await test.step(`${state}, ${String(size.width)}, ${language}`, async () => {
          await speak(page, language);
          const notice = page.getByRole("note", { name: TITLE[state][language] });
          await expect(notice).toBeInViewport({ ratio: 1 });
          await expectTone(notice, TONES[state]);
          await page.keyboard.press("ControlOrMeta+s");
          await expect(toast(page)).toContainText(TITLE[state][language].split(" ")[0]!);
          await expectTone(toast(page), TONES[state]);
          const buttons = [saveButton(page), submitButton(page)] as const;
          await expectInside(page, [notice, toast(page), saveState(page), ...buttons]);
          const [save, submit] = [await buttons[0].boundingBox(), await buttons[1].boundingBox()];
          expect(Math.abs(save!.y - submit!.y)).toBeLessThanOrEqual(1);
          expect(save!.x + save!.width).toBeLessThanOrEqual(submit!.x);
          const words = await saveState(page).boundingBox();
          expect(words!.x + words!.width).toBeLessThanOrEqual(save!.x);
        });
      }
      await speak(page, "zh-TW");
    }
  }
});

test("[04-02-S402] 回合結束就不能再改", async ({ browser, page: leader }) => {
  const { task, team } = await readableTask(leader, { samples: 4 });
  const context = { taskId: task.id };
  const { page } = await signedInPerson(browser, team.annotators[0]!);
  const items = await readOwnItems(page, context);
  const [first, second] = [items[0]!.datasetItemId, items[1]!.datasetItemId];
  for (const id of [first, second])
    await submitAnswer(page, context, id, labelAnswer(LABELS.first));
  // One page for each language has the second item open and changed when the round ends.
  const open: Page[] = [];
  for (const language of LANGUAGES) {
    const { page: own } = await signedInPerson(browser, team.annotators[0]!);
    await openToAnswer(own, workspaceAddress(context, second));
    await speak(own, language);
    await label(own, LABELS.second).click();
    open.push(own);
  }
  await endRound(leader, task.id);

  const expectOver = async (own: Page, language: Language) => {
    await expect(actionNote(own)).toHaveText(ROUND_OVER[language]);
    await expect(lockNotice(own)).toHaveCount(0);
    await expect(annotationCard(own).getByRole("button")).toHaveCount(0);
    for (const button of [saveButton(own), submitButton(own)]) {
      await expect(button).toBeVisible();
      await expect(button).toHaveAttribute("aria-disabled", "true");
    }
  };
  for (const [index, language] of LANGUAGES.entries()) {
    await test.step(`(1) opened afterwards (${language})`, async () => {
      await page.goto(workspaceAddress(context, first));
      await expect(actionRow(page)).toBeVisible();
      await speak(page, language);
      await expectOver(page, language);
      await expectLookOnly(page);
    });
    await test.step(`(2) open and changed meanwhile (${language})`, async () => {
      const own = open[index]!;
      await submitButton(own).click();
      await expectOver(own, language);
      await expect(annotationCard(own).getByText(LABELS.second)).toContainText(/已選取|Selected/);
      const { outputs } = await readAnswer(own, context, second);
      expect(outputs).toEqual(labelAnswer(LABELS.first));
    });
  }
});

/** Notes from now on whether the page ever says that somebody reviews. */
async function watchForReview(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seenOfReview: seen });
    new MutationObserver(() => {
      const [said] =
        /已進入審核|審核中|審核員|under review|reviewer/i.exec(document.body.innerText) ?? [];
      if (said !== undefined) seen.push(said);
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  return () => page.evaluate(() => (window as unknown as { seenOfReview: string[] }).seenOfReview);
}

test("[04-02-S411] 打開審核不會鎖住標記員: with every decision made and saved, his new answer is stored", async ({
  browser,
  page: leader,
}) => {
  const outputs = [OUTPUTS.singleLabel, OUTPUTS.freeText];
  const made = await reviewTask(browser, leader, { name: "還沒送出審核", outputs });
  const { task, team, units, page: reviewer } = made;
  const context = { taskId: task.id };
  const { page } = await signedInPerson(browser, team.annotators[0]!);
  const items = await readOwnItems(page, context);
  for (const [index, language] of LANGUAGES.entries()) {
    await test.step(language, async () => {
      const itemId = items[index]!.datasetItemId;
      const typed = `改過的 ${String(index + 1)}`;
      await openToAnswer(page, workspaceAddress(context, itemId));
      await speak(page, language);
      const seen = await watchForReview(page);
      await annotationCard(page).getByRole("textbox").fill(typed);

      const unit = units.find(
        ({ sample, annotator }) =>
          sample.datasetItemId === itemId && annotator.name === team.annotators[0]!.name,
      )!;
      await openUnit(reviewer, task.id, unit);
      await decisionButton(reviewer, "單一標籤", "approve").click();
      await decisionButton(reviewer, "自由文字", "modify").click();
      await expect
        .poll(() => savedDecisions(reviewer, task.id, unit.unitId))
        .toEqual({ single_label: "accept", free_text: "modify" });

      await submitButton(page).click();

      await expect(toast(page)).toContainText(SUBMITTED[language]);
      const stored = await readAnswer(page, context, itemId);
      expect(stored.outputs).toEqual(answersTo(outputs, typed));
      expect(stored.lock).toBeNull();
      expect(await seen()).toEqual([]);
    });
  }
});
