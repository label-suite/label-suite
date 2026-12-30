/**
 * The layout of a reviewer's list (reviewer-list-rows task 8.2; its ui-design
 * §九欄): the nine columns at four widths, in both languages and both themes, and
 * where the texts of a cell are broken. The answers, names and states are real;
 * three things are written into the list's response, because only their look is
 * at stake here: an item whose answers follow later, an item he has to annotate
 * first, and the longest names of an action.
 */
import type { Locator, Page } from "@playwright/test";

import type { ReviewUnitPageData } from "../../frontend/src/api/generated/label-suite.schemas.ts";

import { markDeleted } from "../shared/accounts.ts";
import { expectStyleInBothThemes } from "../shared/agreement-thresholds.ts";
import { OUTPUTS, SENTENCE, questions } from "../shared/annotation-answering.ts";
import { DESKTOP, PHONE, TABLET } from "../shared/annotation-list-page.ts";
import {
  LIST_WORDS,
  actionOf,
  cellOf,
  linesOf,
  openReviewList,
  reviewRows,
} from "../shared/annotation-review-list.ts";
import { LANGUAGES, reviewTask, sendReview, unitAt } from "../shared/annotation-review.ts";
import { answersTo } from "../shared/annotation-submission.ts";
import { gate, type Gate } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { member } from "../shared/task-list-page.ts";
import { setSampling } from "../shared/trial-rounds.ts";

test.describe.configure({ timeout: 90_000 });

/** ui-design §九欄: every column's width at 1440, the summary's being what is left of 1150. */
const COLUMNS = [100, 104, 112, 138, 160, 128, 148, 132, 128];
const TABLE_WIDTH = 1150;
const SIZES = [DESKTOP, { width: 1024, height: 800 }, TABLET, PHONE];
const LONG_NAME = "歐陽亞歷山德麗娜-Alexandrina-Montgomery";
const LONG_RELATION = "is_the_chairperson_of_the_board_of_directors_of";
const LONG_SUMMARY = `${SENTENCE}，`.repeat(8);

/** The reviewer of a journey that answers a read itself, or null. */
let person: Awaited<ReturnType<typeof reviewTask>> | null = null;
/** What holds the answers of an item back until the journey is over. */
let answers: Gate | null = null;

test.beforeEach(async ({ page }) => {
  await signIn(page, member("審核清單版面負責人"));
});

// A route.fetch interceptor must finish before the page closes, also when an assertion threw.
test.afterEach(async () => {
  answers?.open();
  if (person !== null) await person.page.unrouteAll({ behavior: "wait" });
  person = answers = null;
});

/** How a disputed and a finalized state are broken: after the dot, and nowhere else. */
const STATE_LINES = {
  "zh-TW": [
    ["爭議中 ·", "未定稿"],
    ["已定稿 ·", "已鎖定"],
  ],
  en: [
    ["Disputed ·", "not finalized"],
    ["Finalized ·", "locked"],
  ],
} as const;

/** Changes the page of units that the list receives; the answers of an item stay on the way. */
async function changeList(
  page: Page,
  change: (items: ReviewUnitPageData["items"]) => void,
): Promise<void> {
  answers = gate();
  const { opened } = answers;
  await page.route("**/review-units?**", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { data: ReviewUnitPageData };
    change(body.data.items);
    await route.fulfill({ response, json: body });
  });
  await page.route("**/review-items/**", async (route) => {
    await opened;
    await route.abort();
  });
}

/** Marks the answers of `items` as too large for the page. */
function defer(items: ReviewUnitPageData["items"]): void {
  for (const { review } of items) {
    if (review === null) throw new Error("he has nothing to annotate in this task");
    Object.assign(review, { answersDeferred: true, results: null, statistics: null });
  }
}

/** Expects the page not to scroll sideways and the table to do so only below 1440. */
async function expectTable(page: Page, width: number): Promise<void> {
  // The app's frame answers a new width in script, a moment after the window has it.
  await expect
    .poll(
      () =>
        page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      { message: "the page stays" },
    )
    .toBeLessThanOrEqual(0);
  const table = page.getByRole("table");
  // The page may stay while the table still has the width of the former frame.
  await expect
    .poll(() =>
      table.evaluate((element) => element.closest("table")!.getBoundingClientRect().width),
    )
    .toBeCloseTo(TABLE_WIDTH, 0);
  const sizes = await table.evaluate((element) => {
    const frame = element.closest("table")!.parentElement!;
    const heads = [...element.querySelectorAll("th")];
    return {
      hidden: frame.scrollWidth - frame.clientWidth,
      table: element.closest("table")!.getBoundingClientRect().width,
      columns: heads.map((head) => Math.round(head.getBoundingClientRect().width)),
    };
  });
  expect(sizes.table).toBeCloseTo(TABLE_WIDTH, 0);
  expect(sizes.columns).toEqual(COLUMNS);
  if (width === DESKTOP.width) expect(sizes.hidden).toBeLessThanOrEqual(0);
  else expect(sizes.hidden, "the table scrolls in its frame").toBeGreaterThan(0);
}

/** What stands out of its cell, in the head and in every row. */
function overflowing(page: Page): Promise<string[]> {
  return page.getByRole("table").evaluate((element) =>
    [...element.querySelectorAll("th, td")].flatMap((cell) => {
      const frame = cell.getBoundingClientRect();
      return [...cell.querySelectorAll("*")].flatMap((part) => {
        if (part.closest(".sr-only") !== null) return [];
        const box = part.getBoundingClientRect();
        const isInside = box.left >= frame.left - 1 && box.right <= frame.right + 1;
        return isInside ? [] : [part.textContent ?? ""];
      });
    }),
  );
}

/** The whole button of every row can be brought into the table's frame. */
async function expectButtons(page: Page): Promise<void> {
  for (const row of await reviewRows(page).all()) {
    const button = actionOf(row);
    await button.scrollIntoViewIfNeeded();
    const isWhole = await button.evaluate((element) => {
      const frame = element.closest("table")!.parentElement!.getBoundingClientRect();
      const box = element.getBoundingClientRect();
      return box.left >= frame.left - 1 && box.right <= frame.right + 1;
    });
    expect(isWhole, "the whole button").toBe(true);
  }
}

/** The lines of each element of `parts`; none of them has a single character. */
async function expectLines(parts: Locator, most: number): Promise<void> {
  expect(await parts.count()).toBeGreaterThan(0);
  for (const part of await parts.all()) {
    const lines = await linesOf(part);
    expect(lines.length, lines.join("|")).toBeLessThanOrEqual(most);
    for (const line of lines) expect([...line].length, lines.join("|")).toBeGreaterThan(1);
  }
}

/** No line of the statistics begins with the count: it stays with the end of its name. */
async function expectCountsBesideNames(page: Page): Promise<void> {
  const statistics = page.getByTestId("list-review-stats");
  expect(await statistics.count()).toBeGreaterThan(0);
  for (const each of await statistics.all()) {
    const lines = await linesOf(each);
    expect(lines.filter((line) => line.startsWith("×"))).toEqual([]);
  }
}

/** Runs `check` at every width, in both languages and both themes. */
async function inEveryView(
  page: Page,
  check: (width: number, language: (typeof LANGUAGES)[number]) => Promise<void>,
): Promise<void> {
  for (const language of LANGUAGES) {
    if (language === "en") await switchLanguage(page, language);
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
      for (const size of SIZES) {
        await test.step(`${language} ${colorScheme} ${String(size.width)}`, async () => {
          await page.setViewportSize(size);
          await check(size.width, language);
        });
      }
    }
  }
}

test("九欄在桌面放得下: names, states, two dimensions, a deferred item and a blocked one", async ({
  browser,
  page: leader,
}) => {
  person = await reviewTask(browser, leader, {
    name: "九欄的版面",
    outputs: [OUTPUTS.multiDimension],
    items: 3,
    records: questions(4, () => ({ message: LONG_SUMMARY })),
    team: { names: ["王小明", "王小明", "陳大文", LONG_NAME] },
    beforeRound: ({ id }) => setSampling(leader, id, { samplingValue: 3, minAnnotators: 4 }),
    answers: (annotator) => [
      {
        ...answersTo([OUTPUTS.multiDimension])[0]!,
        value: {
          scores: [
            { dimension: "流暢度", value: 1 + annotator },
            { dimension: "忠實度", value: 9 - 2 * annotator },
          ],
        },
      },
    ],
  });
  const { page, task, team, units } = person;
  expect(units).toHaveLength(12);
  markDeleted(team.annotators[2]!.email);
  await sendReview(page, task.id, unitAt(units, 1).unitId, "disputed");
  await sendReview(page, task.id, unitAt(units, 2).unitId, "finalized");
  await changeList(person.page, (items) => {
    items[0]!.lastAction = "adjudicated";
    items[1]!.lastAction = "modified";
    items[2]!.lastAction = "exception_resolved";
    defer(items.slice(4, 8));
    for (const unit of items.slice(8)) unit.review = null;
  });
  await openReviewList(page, task.id);

  await inEveryView(page, async (width, language) => {
    const words = LIST_WORDS[language];
    await expect(reviewRows(page)).toHaveCount(12);
    await expect(cellOf(reviewRows(page).nth(8), "result")).toHaveText(words.hidden);
    await expect(cellOf(reviewRows(page).nth(4), "result")).toHaveText(words.loading);
    await expect(page.getByTestId("list-review-stats")).toHaveCount(4);
    await expectTable(page, width);
    expect(await overflowing(page)).toEqual([]);
    await expectButtons(page);
    const states = page.getByTestId("list-review-state");
    await expectLines(states, 2);
    for (const [index, lines] of STATE_LINES[language].entries()) {
      expect(await linesOf(states.nth(index))).toEqual(lines);
    }
    await expectLines(page.getByTestId("list-own-pending-reason"), 3);
    await expectLines(page.getByTestId("list-summary-last-action"), 2);
    await expectCountsBesideNames(page);
  });

  await expect(cellOf(reviewRows(page).first(), "state")).toHaveText("Disputed · not finalized");
  await page.setViewportSize(DESKTOP);
  // 12px in lines of 1.6, as the prototype has them.
  const small = { color: "var(--color-ink-muted)", "font-size": "12px", "line-height": "19.2px" };
  for (const name of ["list-review-stats", "list-own-pending-hidden", "list-own-pending-reason"]) {
    await expectStyleInBothThemes(page, page.getByTestId(name).first(), small);
  }
});

test("九欄在桌面放得下: entities and relations, one a line, with a name wider than its cell", async ({
  browser,
  page: leader,
}) => {
  const relation = {
    type: OUTPUTS.relation.type,
    config: { ...OUTPUTS.relation.config, relation_types: [LONG_RELATION, "works_for"] },
  };
  const outputs = [OUTPUTS.entity, relation];
  const { page, task } = await reviewTask(browser, leader, {
    name: "實體與關係的版面",
    outputs,
    items: 1,
    answers: () =>
      answersTo(outputs).map((each) =>
        each.value !== null && "triples" in each.value
          ? {
              ...each,
              value: {
                triples: each.value.triples.flatMap((triple) => [
                  { ...triple, type: "works_for" },
                  { ...triple, type: LONG_RELATION },
                ]),
              },
            }
          : each,
      ),
  });
  await openReviewList(page, task.id);

  await inEveryView(page, async (width) => {
    const tags = cellOf(reviewRows(page).first(), "result").locator("[data-slot=result-tag]");
    await expect(tags).toHaveCount(2);
    await expectTable(page, width);
    expect(await overflowing(page)).toEqual([]);
    await expectButtons(page);
    await expectCountsBesideNames(page);
    const [entities, relations] = [await linesOf(tags.nth(0)), await linesOf(tags.nth(1))];
    expect(entities).toEqual(["台積電(ORG)", "魏哲家(PER)"]);
    // A relation breaks before its bracket; only the name wider than the cell breaks inside.
    expect(relations.slice(0, 3)).toEqual(["台積電→魏哲家", "(works_for)", "台積電→魏哲家"]);
    expect(relations[3]).toMatch(/^\(is_the/);
  });
});

test("很大的答案不擋住清單: a row whose answers follow later is about as tall as the others", async ({
  browser,
  page: leader,
}) => {
  person = await reviewTask(browser, leader, {
    name: "補讀中的版面",
    outputs: [OUTPUTS.singleLabel],
    items: 2,
    records: questions(3, () => ({ message: LONG_SUMMARY })),
  });
  const { page, task, units } = person;
  expect(units).toHaveLength(4);
  await changeList(person.page, (items) => {
    defer(items.slice(2));
  });
  await openReviewList(page, task.id);

  await inEveryView(page, async (_, language) => {
    const words = LIST_WORDS[language];
    await expect(cellOf(reviewRows(page).nth(2), "distribution")).toHaveText(words.loading);
    await expect(cellOf(reviewRows(page).first(), "result")).toHaveText("neutral");
    const heights = await reviewRows(page).evaluateAll((rows) =>
      rows.map((row) => row.getBoundingClientRect().height),
    );
    expect(heights).toHaveLength(4);
    expect(Math.max(...heights) - Math.min(...heights), heights.join()).toBeLessThan(16);
  });
});
