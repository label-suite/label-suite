/**
 * The layout of a reviewer's card (reviewer-list-summary task 8.2; its ui-design
 * §卡片裡的順序, §版面與控制項對照): four widths, both languages and both themes,
 * with a long summary, 45 samples nobody has submitted yet and very long sample
 * IDs. The samples are real; the large numbers and the failures are written into
 * the answers, because only their look is at stake here.
 */
import type { Locator, Page } from "@playwright/test";

import type { ReviewSummaryData } from "../../frontend/src/api/generated/label-suite.schemas.ts";

import { OUTPUTS, questions } from "../shared/annotation-answering.ts";
import { DESKTOP, ENTRY_QUERY, LIST_PATH, PHONE, TABLET } from "../shared/annotation-list-page.ts";
import {
  moreEntries,
  openReviewCard,
  openReviewList,
  quickReview,
  reviewSummary,
  unsentEntries,
  unsentNote,
} from "../shared/annotation-review-list.ts";
import { LANGUAGES, reviewRound, reviewTask, type Language } from "../shared/annotation-review.ts";
import { addRole } from "../shared/annotation-submission.ts";
import { fulfillError } from "../shared/api-stubs.ts";
import { expectStyleInBothThemes } from "../shared/agreement-thresholds.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { member, toast } from "../shared/task-list-page.ts";

test.describe.configure({ timeout: 90_000 });

const SIZES = [DESKTOP, { width: 1024, height: 800 }, TABLET, PHONE];
/** From this width of the card its parts stand side by side. */
const SIDE_BY_SIDE = 896;
const LONG_ID = "very-long-sample-id-without-any-blank-".repeat(4);
const LONG: Partial<ReviewSummaryData> = {
  itemCount: 200_000,
  unitCount: 600_000,
  pendingCount: 123_456,
  disputedCount: 98_765,
  coverageRate: 79.4,
  agreement: { kind: "passed", value: null, metCount: 2, thresholdCount: 3 },
};
const FAILED = {
  "zh-TW": "找不到下一個審核單位，請再試一次。",
  en: "Couldn't find the next review unit. Please try again.",
} as const;

/** The reviewer of the journey that answers a read itself, or null. */
let person: Awaited<ReturnType<typeof reviewTask>> | null = null;

test.beforeEach(async ({ page }) => {
  await signIn(page, member("審核摘要版面負責人"));
});

// A route.fetch interceptor must finish before the page closes, also when an assertion threw.
test.afterEach(async () => {
  if (person !== null) await person.page.unrouteAll({ behavior: "wait" });
  person = null;
});

/** The task information card, in either language. */
const infoCard = (page: Page) => page.getByTestId("list-task-info-card");
/** The tasks to pick, in either language. */
const picker = (page: Page) => page.getByTestId("list-task-picker");

/** Where a part stands. */
async function boxOf(part: Locator) {
  const box = await part.boundingBox();
  if (box === null) throw new Error("the part is not drawn");
  const { x, y, width, height } = box;
  return { left: x, top: y, right: x + width, bottom: y + height, width, height };
}

/** The page does not scroll sideways, whatever it holds. */
async function expectNoSideways(page: Page): Promise<void> {
  // The app's frame answers a new width in script, a moment after the window has it.
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    )
    .toBeLessThanOrEqual(0);
}

/** Runs `check` at every width, in both languages and both themes. */
async function inEveryView(
  page: Page,
  check: (language: Language) => Promise<void>,
): Promise<void> {
  for (const language of LANGUAGES) {
    if (language === "en") await switchLanguage(page, language);
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
      for (const size of SIZES) {
        await test.step(`${language} ${colorScheme} ${String(size.width)}`, async () => {
          await page.setViewportSize(size);
          await expectNoSideways(page);
          await check(language);
        });
      }
    }
  }
}

/** The parts of the card are where the design has them for the card's width. */
async function expectCard(page: Page): Promise<void> {
  const card = await boxOf(infoCard(page));
  const [title, summary, status, quick, note, more, bar] = await Promise.all(
    [
      infoCard(page).getByRole("heading", { level: 2 }),
      reviewSummary(page),
      page.getByTestId("list-task-status"),
      quickReview(page),
      unsentNote(page),
      moreEntries(page),
      infoCard(page).getByRole("progressbar"),
    ].map(boxOf),
  );
  if (!title || !summary || !status || !quick || !note || !more || !bar) throw new Error("no box");
  expect(summary.top, "the summary is under the name").toBeGreaterThanOrEqual(title.bottom);
  expect(bar.top, "the bar is the last").toBeGreaterThanOrEqual(note.bottom);
  expect(note.left).toBeCloseTo(summary.left, 0);
  if (card.width >= SIDE_BY_SIDE) {
    expect(note.top, "the samples are the next line").toBeGreaterThanOrEqual(summary.bottom);
    expect(note.top - summary.bottom).toBeLessThanOrEqual(8);
    expect(quick.left, "the button is on the right").toBeGreaterThanOrEqual(note.right);
    // In the middle of what stands on the left.
    const middle = (title.top + note.bottom) / 2;
    expect(Math.abs((quick.top + quick.bottom) / 2 - middle)).toBeLessThanOrEqual(2);
  } else {
    expect(status.top, "the badges are under the summary").toBeGreaterThanOrEqual(summary.bottom);
    expect(quick.top, "the button is under the badges").toBeGreaterThanOrEqual(status.bottom);
    expect(note.top, "the samples come after the button").toBeGreaterThanOrEqual(quick.bottom);
  }
  const entries = await unsentEntries(page).evaluateAll((all) =>
    all.map((each) => {
      const { left, right, bottom, height } = each.getBoundingClientRect();
      return { left, right, bottom, height, isWhole: each.scrollWidth <= each.clientWidth };
    }),
  );
  expect(entries).toHaveLength(20);
  for (const { left, right, isWhole } of entries) {
    expect(left).toBeGreaterThanOrEqual(card.left);
    expect(right).toBeLessThanOrEqual(card.right);
    expect(isWhole, "the whole ID").toBe(true);
  }
  const lowest = Math.max(...entries.map(({ bottom }) => bottom));
  expect(more.top, "the button has a row of its own").toBeGreaterThanOrEqual(lowest);
  expect(more.left).toBeCloseTo(note.left, 0);
}

test("窄的畫面上快速審核在說明列之前: a long summary, 45 samples and long IDs at four widths", async ({
  browser,
  page: leader,
}) => {
  person = await reviewTask(browser, leader, {
    name: "審核摘要的版面",
    outputs: [OUTPUTS.singleLabel],
    items: 45,
    records: questions(46, (index) => ({ id: `${LONG_ID}${String(index + 1)}` })),
    submitting: 0,
  });
  const { page, task } = person;
  await person.page.route("**/review-summary?**", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { data: ReviewSummaryData };
    Object.assign(body.data, LONG);
    await route.fulfill({ response, json: body });
  });
  await person.page.route("**/next-review-unit?**", (route) =>
    fulfillError(route, 500, "INTERNAL_ERROR"),
  );
  await openReviewCard(page, task.id);
  await expect(unsentEntries(page)).toHaveCount(20);
  await expect(unsentEntries(page).first()).toContainText(LONG_ID);

  await inEveryView(page, async (language) => {
    // The frame takes a new width a moment after the window: the parts are measured until they agree.
    await expect(() => expectCard(page)).toPass({ timeout: 5_000 });
    // A notice stands over the top of the page and leaves the button free.
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    await quickReview(page).click();
    await expect(toast(page).locator("[data-slot=toast-text]")).toContainText(FAILED[language]);
    const [notice, quick] = [await boxOf(toast(page)), await boxOf(quickReview(page))];
    const isBeside = notice.right <= quick.left || notice.left >= quick.right;
    const isApart = isBeside || notice.bottom <= quick.top || notice.top >= quick.bottom;
    expect(isApart, "the notice does not cover the button").toBe(true);
    await toast(page).getByRole("button").last().click();
    await expect(toast(page)).toHaveCount(0);
  });

  // Tab goes the same way at every width.
  for (const size of [DESKTOP, TABLET, PHONE]) {
    await page.setViewportSize(size);
    await infoCard(page).getByRole("heading", { level: 2 }).focus();
    for (const stop of [quickReview(page), ...(await unsentEntries(page).all())]) {
      await page.keyboard.press("Tab");
      await expect(stop).toBeFocused();
    }
    await page.keyboard.press("Tab");
    await expect(moreEntries(page)).toBeFocused();
  }

  // The focus stays where it is when the window turns from one layout into the other.
  await page.setViewportSize(DESKTOP);
  await expect(moreEntries(page)).toBeFocused();
});

test("已完成: the bar is full and the badge green, and there is no row of samples", async ({
  browser,
  page: leader,
}) => {
  const { page, task } = await reviewTask(browser, leader, {
    name: "已完成的版面",
    outputs: [OUTPUTS.singleLabel],
    items: 1,
  });
  await reviewRound(page, task.id);
  await openReviewList(page, task.id);

  await inEveryView(page, async (language) => {
    const words = language === "en" ? "Completed" : "已完成";
    await expect(page.getByTestId("list-task-status")).toHaveText(words);
    const bar = infoCard(page).getByRole("progressbar");
    await expect(bar).toHaveAttribute("aria-valuenow", "100");
    // In one step, for the frame may still be taking its new width.
    await expect
      .poll(() =>
        bar.evaluate((element) => {
          const filled = element.querySelector("[data-slot=progress-fill]")!;
          return element.getBoundingClientRect().width - filled.getBoundingClientRect().width;
        }),
      )
      .toBeCloseTo(0, 0);
    await expect(unsentNote(page)).toHaveCount(0);
  });
  await expectStyleInBothThemes(page, page.getByTestId("list-task-status"), {
    color: "var(--color-success)",
  });
});

test("挑任務的審核員卡片沒有進度條: nor the space of one, and the annotator's keeps his", async ({
  browser,
  page: leader,
}) => {
  const { page, task } = await reviewTask(browser, leader, {
    name: "兩張卡片",
    outputs: [OUTPUTS.singleLabel],
    items: 1,
    submitting: 1,
    beforeRound: ({ id }, { reviewer }) => addRole(leader, id, reviewer, "annotator"),
  });
  await page.goto(`${LIST_PATH}${ENTRY_QUERY}`);
  const cards = {
    annotator: picker(page)
      .getByRole("listitem")
      .filter({ hasText: /標記員|Annotator/ }),
    reviewer: picker(page)
      .getByRole("listitem")
      .filter({ hasText: /審核員|Reviewer/ }),
  };
  await expect(cards.reviewer).toContainText(task.name);

  await inEveryView(page, async () => {
    await expect(cards.annotator.locator("[data-slot=progress]")).toHaveCount(1);
    await expect(cards.reviewer.locator("[data-slot=progress]")).toHaveCount(0);
    // Under the button is the padding of the card and nothing else.
    await expect(async () => {
      const card = await boxOf(cards.reviewer.locator("[data-slot=card]"));
      const link = await boxOf(cards.reviewer.getByRole("link"));
      expect(card.bottom - link.bottom).toBeLessThanOrEqual(18);
    }).toPass({ timeout: 5_000 });
  });
});
