/**
 * The annotation list's layout at the three widths (annotation-list-shell 9.5; spec
 * 04-01 §不同螢幕寬度的呈現 and 04-01-S33): the page never scrolls sideways, a row keeps its
 * height, and the task cards stack or sit side by side by their own width. Waits are
 * web-first assertions or expect.poll; there is no fixed sleep.
 */
import type { Page } from "@playwright/test";

import { taskWithOutputs } from "../shared/agreement-thresholds.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import {
  DESKTOP,
  ENTRY_QUERY,
  LIST_PATH,
  PHONE,
  TABLET,
  infoCard,
  listAddress,
  listTable,
  openAnnotationList,
  picker,
  publishedTask,
  signedInPerson,
} from "../shared/annotation-list-page.ts";
import { member } from "../shared/task-list-page.ts";
import { submitWork } from "../shared/trial-rounds.ts";

test.beforeEach(async ({ page }) => {
  await signIn(page, member("標記清單版面負責人"));
});

/** True when the page itself scrolls sideways. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  );
}

test("[04-01-S33] 窄螢幕不撐高: at 375 every row is as tall as the others, with a completion time or without, and no first row sinks", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page, 8);
  submitWork(task.id, 2, { member: team.annotators[0]!, at: "2026-12-20T02:00:00+00:00" });
  submitWork(task.id, 1, { member: team.annotators[0]!, status: "draft" });
  const person = await signedInPerson(browser, team.annotators[0]!, PHONE);

  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  const rows = listTable(person.page).locator("tbody tr");
  await expect(rows).toHaveCount(8);
  const heights = await rows.evaluateAll((all) =>
    all.map((row) => row.getBoundingClientRect().height),
  );
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
  // What the first row's cells hold starts within a line of each other.
  const tops = await rows.first().evaluate((row) =>
    [...row.querySelectorAll("td")].map((cell) => {
      const range = document.createRange();
      range.selectNodeContents(cell);
      return range.getBoundingClientRect().top - row.getBoundingClientRect().top;
    }),
  );
  expect(tops).toHaveLength(4);
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(8);
  expect(await scrollsSideways(person.page)).toBe(false);
});

for (const [name, size] of [
  ["1440", DESKTOP],
  ["768", TABLET],
  ["375", PHONE],
] as const) {
  test(`中等寬度的卡片 at ${name}: the page does not scroll sideways, and the cards use their own width`, async ({
    browser,
    page,
  }) => {
    const { team, task } = await publishedTask(page, 8);
    const person = await signedInPerson(browser, team.annotators[0]!, size);

    await person.page.goto(`${LIST_PATH}${ENTRY_QUERY}`);
    await expect(picker(person.page)).toBeVisible();
    expect(await scrollsSideways(person.page)).toBe(false);
    await openAnnotationList(person.page, listAddress({ taskId: task.id }));
    await expect(infoCard(person.page).getByRole("heading", { level: 2 })).toBeVisible();
    expect(await scrollsSideways(person.page)).toBe(false);

    const button = infoCard(person.page).getByRole("link", { name: "快速繼續" });
    const box = await infoCard(person.page).boundingBox();
    const buttonBox = await button.boundingBox();
    if (box === null) throw new Error("the card is not drawn");
    if (buttonBox === null) throw new Error("the quick entry is not drawn");
    expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(box.x + box.width + 1);
    // The button is at least as wide as the prototype's, and stands at the left when it has a row of its own.
    expect(buttonBox.width).toBeGreaterThanOrEqual(138);
    if (box.width < 896) expect(buttonBox.x - box.x).toBeLessThanOrEqual(24);
    const cardWidth = box.width;
    const sideBySide = cardWidth >= 896;
    const name2 = await infoCard(person.page).getByRole("heading", { level: 2 }).boundingBox();
    if (name2 === null) throw new Error("the name is drawn");
    // Side by side: the button is level with the name; stacked: it is below it.
    if (sideBySide) expect(buttonBox.y).toBeLessThan(name2.y + name2.height + 40);
    else expect(buttonBox.y).toBeGreaterThan(name2.y + name2.height);
  });
}

test("中等寬度的卡片: at 768 with three output types and a long name, the name and the summary use the whole card and the button stays inside it", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page, 8, {
    ...taskWithOutputs("entity_recognition", "relation_identification", "free_text"),
    name: "跨院區門診病歷摘要的實體與關係標註以及自由文字說明，第三階段擴充資料與補充說明",
  });
  const person = await signedInPerson(browser, team.annotators[0]!, TABLET);

  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  const card = infoCard(person.page).locator("[data-slot=card]");
  await expect(card.getByRole("list", { name: /^輸出類型：/ }).getByRole("listitem")).toHaveCount(
    3,
  );
  const box = await card.boundingBox();
  const title = await card.getByRole("heading", { level: 2 }).boundingBox();
  const summary = await card.getByText(/^完成率 /).boundingBox();
  const button = await card.getByRole("link", { name: "快速繼續" }).boundingBox();
  if (box === null || title === null || summary === null || button === null)
    throw new Error("the card is not drawn whole");
  // The card's own padding and border are all that is left beside them.
  expect(title.width).toBeGreaterThan(box.width - 40);
  expect(summary.width).toBeGreaterThan(box.width - 40);
  expect(summary.height).toBeLessThan(70);
  expect(button.x).toBeGreaterThanOrEqual(box.x);
  expect(button.x + button.width).toBeLessThanOrEqual(box.x + box.width);
  expect(await scrollsSideways(person.page)).toBe(false);
});

for (const [name, size] of [
  ["1440", DESKTOP],
  ["768", TABLET],
  ["390", { width: 390, height: 844 }],
] as const) {
  test(`表頭不因資料到達而移動 at ${name}: the header cells keep their place and width when the rows replace the skeleton`, async ({
    browser,
    page,
  }) => {
    const { team, task } = await publishedTask(page, 8);
    const person = await signedInPerson(browser, team.annotators[0]!, size);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await person.page.route("**/annotation-items**", async (route) => {
      await held;
      await route.continue();
    });
    const headers = () =>
      listTable(person.page)
        .locator("th")
        .evaluateAll((all) =>
          all.map((cell) => {
            const box = cell.getBoundingClientRect();
            return [box.x, box.y, box.width, box.height].map((value) => Math.round(value));
          }),
        );

    await person.page.goto(listAddress({ taskId: task.id }));
    await expect(person.page.getByText("載入中")).toBeVisible();
    const before = await headers();
    release();
    await expect(listTable(person.page).locator("tbody tr")).toHaveCount(8);
    const after = await headers();

    expect(before).toHaveLength(4);
    expect(after).toEqual(before);
    await person.page.unrouteAll({ behavior: "wait" });
  });
}
