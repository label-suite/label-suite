/**
 * The annotation list's layout at the three widths (annotation-list-shell 9.5; spec
 * 04-01 §不同螢幕寬度的呈現 and 04-01-S33): the page never scrolls sideways, a row keeps its
 * height, and the task cards stack or sit side by side by their own width. Waits are
 * web-first assertions or expect.poll; there is no fixed sleep.
 */
import type { Page } from "@playwright/test";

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

test.beforeEach(async ({ page }) => {
  await signIn(page, member("標記清單版面負責人"));
});

/** True when the page itself scrolls sideways. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  );
}

test("[04-01-S33] 窄螢幕不撐高: at 375 the first row is as tall as the others and no row sinks", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page, 8);
  const person = await signedInPerson(browser, team.annotators[0]!, PHONE);

  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  const rows = listTable(person.page).locator("tbody tr");
  await expect(rows).toHaveCount(8);
  const boxes = await rows.evaluateAll((all) =>
    all.map((row) => {
      const cell = row.querySelector("td");
      const top =
        cell === null ? 0 : cell.getBoundingClientRect().top - row.getBoundingClientRect().top;
      return { height: row.getBoundingClientRect().height, top };
    }),
  );
  const first = boxes[0];
  const second = boxes[1];
  if (first === undefined || second === undefined) throw new Error("the list has rows");
  expect(Math.abs(first.height - second.height)).toBeLessThanOrEqual(2);
  expect(first.top).toBeLessThanOrEqual(2);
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
    const cardWidth = box.width;
    const sideBySide = cardWidth >= 896;
    const name2 = await infoCard(person.page).getByRole("heading", { level: 2 }).boundingBox();
    if (name2 === null) throw new Error("the name is drawn");
    // Side by side: the button is level with the name; stacked: it is below it.
    if (sideBySide) expect(buttonBox.y).toBeLessThan(name2.y + name2.height + 40);
    else expect(buttonBox.y).toBeGreaterThan(name2.y + name2.height);
  });
}
