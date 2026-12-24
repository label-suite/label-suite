/**
 * The annotation workspace's layout at four widths (annotation-workspace-open
 * 8.6; spec 04-02 §工作區的外殼 第 1–11 條; ui-design §排法). The task and the
 * share are real; a very long question and a long progress are written into the
 * real answers on their way to the page, because no made-up record is that
 * long. Waits are web-first assertions or expect.poll; there is no fixed sleep.
 */
import type { Locator, Page } from "@playwright/test";

import { DESKTOP, PHONE, TABLET, signedInPerson } from "../shared/annotation-list-page.ts";
import {
  annotationCard,
  currentRow,
  drawerHandle,
  guidelineColumn,
  guidelineDrawer,
  nextButton,
  previousButton,
  progressText,
  questionCard,
  questionText,
  readOwnItems,
  readableTask,
  sampleColumn,
  saveButton,
  workspaceAddress,
  type OwnItem,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { member } from "../shared/task-list-page.ts";

const NARROW = { width: 1024, height: 768 };
/** Long enough for several screens, with a stretch that has no blank to break at. */
const LONG_TEXT = `${"很長的一句範例文字。\n".repeat(150)}${"x".repeat(2000)}\n最後一行`;

/** The person of the journey, whose page may still answer a read itself. */
let person: Awaited<ReturnType<typeof signedInPerson>> | null = null;

test.beforeEach(async ({ page }) => {
  await signIn(page, member("標記工作區版面負責人"));
});

// A route.fetch interceptor must finish before the page closes, also when an assertion threw.
test.afterEach(async () => {
  if (person !== null) await person.page.unrouteAll({ behavior: "wait" });
  person = null;
});

/** Lets `change` rewrite the data of every answer whose path matches. */
async function rewrite(
  page: Page,
  path: RegExp,
  change: (data: Record<string, unknown>) => Record<string, unknown>,
): Promise<void> {
  await page.route(
    (url) => path.test(url.pathname),
    async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { data: Record<string, unknown> };
      await route.fulfill({ response, json: { ...body, data: change(body.data) } });
    },
  );
}

/** Opens the second item with a very long text, as an annotator at `size`. */
async function openLong(
  browser: Parameters<typeof signedInPerson>[0],
  leaderPage: Page,
  size: { width: number; height: number },
): Promise<{ page: Page; own: OwnItem[] }> {
  const { team, task } = await readableTask(leaderPage);
  person = await signedInPerson(browser, team.annotators[0]!, size);
  const own = await readOwnItems(person.page, { taskId: task.id });
  await rewrite(person.page, /\/annotation-workspace-items\/[^/]+$/, (data) => ({
    ...data,
    fields: (data.fields as { text: string }[]).map((field) => ({
      ...field,
      text: `${field.text}\n${LONG_TEXT}`,
    })),
  }));
  await person.page.goto(workspaceAddress({ taskId: task.id }, own[1]!.datasetItemId));
  await expect(questionText(person.page)).toContainText(own[1]!.summary!);
  return { page: person.page, own };
}

/** The box of a part once it stands still: the same twice in a row. */
async function settledBox(
  part: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  let last = "";
  await expect
    .poll(async () => {
      const now = JSON.stringify(await part.boundingBox());
      const still = now === last;
      last = now;
      return still;
    })
    .toBe(true);
  return (await part.boundingBox())!;
}

/** True when the page itself, or the question's card, scrolls sideways. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const wide = (element: Element) => element.scrollWidth > element.clientWidth + 1;
    const card = document.querySelector("[data-testid=ws-question-card]");
    return wide(document.documentElement) || (card !== null && wide(card));
  });
}

for (const [name, size] of [
  ["1440", DESKTOP],
  ["1024", NARROW],
  ["768", TABLET],
  ["375", PHONE],
] as const) {
  test(`很長的題目 at ${name}: nothing scrolls sideways, and at its end the buttons are still in reach`, async ({
    browser,
    page,
  }) => {
    const { page: shown, own } = await openLong(browser, page, size);
    expect(await scrollsSideways(shown)).toBe(false);
    await expect(previousButton(shown)).toBeInViewport({ ratio: 1 });
    await expect(nextButton(shown)).toBeInViewport({ ratio: 1 });

    await shown.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
    await expect.poll(() => shown.evaluate(() => window.scrollY)).toBeGreaterThan(size.height);
    // What is last under the question is covered neither by the row that saves nor by the drawer.
    const last = annotationCard(shown).getByRole("button").last();
    await expect(last).toBeInViewport({ ratio: 1 });
    await last.click();
    await expect(last).toHaveAttribute("aria-pressed", "true");
    await expect(saveButton(shown)).toBeInViewport({ ratio: 1 });
    await expect(nextButton(shown)).toBeInViewport({ ratio: 1 });
    await nextButton(shown).click();

    await expect(questionText(shown)).toContainText(own[2]!.summary!);
    await expect.poll(() => shown.evaluate(() => window.scrollY)).toBe(0);
    await expect(nextButton(shown)).toBeFocused();
    expect(await scrollsSideways(shown)).toBe(false);
  });
}

for (const [name, size, sampleWidth] of [
  ["1024", NARROW, 256],
  ["768", TABLET, 200],
] as const) {
  test(`桌面較窄時題目仍然看得到 at ${name}: the list is above the guidelines at the left, the question at the right`, async ({
    browser,
    page,
  }) => {
    const { page: shown } = await openLong(browser, page, size);
    const box = async (part: ReturnType<typeof sampleColumn>) => (await part.boundingBox())!;
    const list = await box(sampleColumn(shown));
    const guide = await box(guidelineColumn(shown));
    const card = await box(questionCard(shown));

    expect(list.width).toBe(sampleWidth);
    expect(guide.x).toBe(list.x);
    expect(Math.abs(guide.y - (list.y + list.height))).toBeLessThanOrEqual(1);
    expect(guide.y + guide.height).toBeLessThanOrEqual(size.height + 1);
    expect(card.x).toBeGreaterThanOrEqual(list.x + list.width);
    // 768 leaves the column 328px, and the card what its padding leaves of that.
    expect(card.width).toBeGreaterThanOrEqual(290);
    await expect(currentRow(shown)).toBeInViewport({ ratio: 1 });

    // Hidden, the guidelines leave their half to the list.
    await shown.getByRole("button", { name: "收合說明區" }).click();
    await expect(guidelineColumn(shown)).toHaveCount(0);
    await expect
      .poll(async () => Math.round((await box(sampleColumn(shown))).height))
      .toBe(Math.round(list.height * 2));
  });
}

for (const [name, size, expected] of [
  ["1440", DESKTOP, { side: 24, gap: 16, fills: false }],
  ["768", TABLET, { side: 16, gap: 8, fills: true }],
  ["390", { width: 390, height: 844 }, { side: 24, gap: 16, fills: true }],
] as const) {
  test(`和原型相同的距離 at ${name}: the column's sides, between the buttons and the progress, and from the title to the text`, async ({
    browser,
    page,
  }) => {
    const { team, task } = await readableTask(page);
    person = await signedInPerson(browser, team.annotators[0]!, size);
    const shown = person.page;
    const [first] = await readOwnItems(shown, { taskId: task.id });
    await shown.goto(workspaceAddress({ taskId: task.id }, first!.datasetItemId));
    await expect(questionText(shown)).toHaveText(first!.summary!);
    await expect(progressText(shown)).toBeVisible();

    const box = async (part: Locator) => (await part.boundingBox())!;
    const column = await box(shown.getByTestId("ws-content-scroll"));
    const card = await box(questionCard(shown));
    expect(card.x - column.x).toBeCloseTo(expected.side, 0);
    expect(column.x + column.width - (card.x + card.width)).toBeCloseTo(expected.side, 0);

    // The words on the buttons are as wide as the font makes them, so the bar is held against
    // the room the buttons really leave, not against a number.
    const back = await box(previousButton(shown));
    const bar = await box(shown.getByRole("progressbar", { name: "送出進度" }));
    const next = await box(nextButton(shown));
    const room = { from: back.x + back.width + expected.gap, to: next.x - expected.gap };
    expect(back.x - column.x).toBeCloseTo(expected.side, 0);
    if (expected.fills) {
      expect(bar.x).toBeCloseTo(room.from, 0);
      expect(bar.x + bar.width).toBeCloseTo(room.to, 0);
    } else {
      // There is more room than the 260px it may grow to: it stands in the middle of it.
      expect(room.to - room.from).toBeGreaterThan(260);
      expect(bar.width).toBeCloseTo(260, 0);
      expect(bar.x - room.from).toBeCloseTo(room.to - (bar.x + bar.width), 0);
    }

    const title = await box(shown.getByRole("heading", { level: 2, name: "原始文本" }));
    const text = await box(questionText(shown));
    expect(text.y - (title.y + title.height)).toBeCloseTo(6, 0);
  });
}

test("桌面很窄時的長進度: 1,024 / 1,248 has a line of its own under the buttons, 3 / 10 stands between them", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  person = await signedInPerson(browser, team.annotators[0]!, TABLET);
  const shown = person.page;
  const own = await readOwnItems(shown, { taskId: task.id });
  const address = workspaceAddress({ taskId: task.id }, own[0]!.datasetItemId);
  let counts = { submittedCount: 1024, itemCount: 1248 };
  await rewrite(shown, /\/acting-roles\/annotator\/annotation-workspace$/, (data) => ({
    ...data,
    ...counts,
  }));
  await rewrite(shown, /\/annotation-workspace-items$/, (data) => ({
    ...data,
    total: counts.itemCount,
  }));

  /** The text's box, its lines and whether it is cut, and the box of 「下一筆」. */
  const measured = async () => ({
    text: await progressText(shown).evaluate((element) => {
      const { top, height } = element.getBoundingClientRect();
      // One line's height in whatever font is there.
      const line = element.cloneNode(true) as HTMLElement;
      line.style.whiteSpace = "nowrap";
      element.after(line);
      const lines = Math.round(height / line.getBoundingClientRect().height);
      line.remove();
      return { top, lines, cut: element.scrollWidth > element.clientWidth + 1 };
    }),
    button: (await nextButton(shown).boundingBox())!,
  });

  await shown.goto(address);
  await expect(progressText(shown)).toHaveText("1,024 / 1,248 已送出");
  const long = await measured();
  expect(long.text.top).toBeGreaterThanOrEqual(long.button.y + long.button.height);
  expect(long.text.lines).toBe(1);
  expect(long.text.cut).toBe(false);
  expect(await scrollsSideways(shown)).toBe(false);

  counts = { submittedCount: 3, itemCount: 10 };
  await shown.goto(address);
  await expect(progressText(shown)).toHaveText("3 / 10 已送出");
  const short = await measured();
  expect(short.text.top).toBeLessThan(short.button.y + short.button.height);
  expect(short.text.lines).toBe(1);
});

test("手機抽屜打開時按得到下一筆: at most half the screen, above the bottom navigation, and 「下一筆」 is not covered", async ({
  browser,
  page,
}) => {
  const small = { width: 375, height: 667 };
  const { page: shown, own } = await openLong(browser, page, small);
  await expect(guidelineColumn(shown)).toBeHidden();
  await expect(sampleColumn(shown)).toBeHidden();
  const navigation = (await shown.getByRole("navigation", { name: "主導覽" }).boundingBox())!;
  const handle = (await drawerHandle(shown).boundingBox())!;
  expect(Math.abs(handle.y + handle.height - navigation.y)).toBeLessThanOrEqual(1);

  await drawerHandle(shown).click();
  await expect(guidelineDrawer(shown).getByTestId("ws-instructions-text")).toBeInViewport();
  const drawer = await settledBox(guidelineDrawer(shown));
  expect(drawer.height).toBeGreaterThan(handle.height);
  expect(drawer.height).toBeLessThanOrEqual(small.height / 2 + 1);
  expect(Math.abs(drawer.y + drawer.height - navigation.y)).toBeLessThanOrEqual(1);
  const next = (await nextButton(shown).boundingBox())!;
  expect(next.y + next.height).toBeLessThanOrEqual(drawer.y);
  // What is really on top at the button's middle is the button.
  expect(
    await nextButton(shown).evaluate((button) => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }),
  ).toBe(true);
  await nextButton(shown).click();

  await expect(questionText(shown)).toContainText(own[2]!.summary!);
  await expect(drawerHandle(shown)).toHaveAttribute("aria-expanded", "true");
});
