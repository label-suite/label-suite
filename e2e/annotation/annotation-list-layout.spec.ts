/**
 * The annotation list's layout at the three widths (annotation-list-shell 9.5; spec
 * 04-01 §不同螢幕寬度的呈現 and 04-01-S33): the page never scrolls sideways, a row keeps its
 * height, and the task cards stack or sit side by side by their own width. Waits are
 * web-first assertions or expect.poll; there is no fixed sleep.
 */
import type { Page } from "@playwright/test";

import { taskWithOutputs } from "../shared/agreement-thresholds.ts";
import { gate } from "../shared/api-stubs.ts";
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
import { doWork } from "../shared/annotation-work.ts";
import { member } from "../shared/task-list-page.ts";
import { submitWork } from "../shared/trial-rounds.ts";

test.beforeEach(async ({ page }) => {
  await signIn(page, member("標記清單版面負責人"));
});

/** The person of the journey that answers a read itself, or null. */
let person: Awaited<ReturnType<typeof signedInPerson>> | null = null;

// A route.fetch interceptor must finish before the page closes, also when an assertion threw.
test.afterEach(async () => {
  if (person !== null) await person.page.unrouteAll({ behavior: "wait" });
  person = null;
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
  const person = await signedInPerson(browser, team.annotators[0]!, PHONE);
  await doWork(person.page, { taskId: task.id }, 2);
  await doWork(person.page, { taskId: task.id }, 1, { status: "draft" });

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
  for (const late of ["list", "card"] as const) {
    test(`表頭不因資料到達而移動 at ${name}, the ${late} answers last: the header cells keep their place and width, and the card keeps its height`, async ({
      browser,
      page,
    }) => {
      const { team, task } = await publishedTask(page, 8);
      submitWork(task.id, 3, { member: team.annotators[0]!, at: "2026-12-20T02:00:00+00:00" });
      const person = await signedInPerson(browser, team.annotators[0]!, size);
      // Both reads wait, so that nothing is replaced while it is measured; then one answers after the other.
      const gates = { list: gate(), card: gate() };
      await person.page.route("**/annotation-items**", async (route) => {
        await gates.list.opened;
        await route.continue();
      });
      await person.page.route("**/annotation-task?**", async (route) => {
        await gates.card.opened;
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
      const cardHeight = () =>
        infoCard(person.page)
          .locator("[data-slot=card]")
          .evaluate((card) => Math.round(card.getBoundingClientRect().height));

      await person.page.goto(listAddress({ taskId: task.id }));
      await expect(person.page.getByText("載入中")).toBeVisible();
      const before = { header: await headers(), card: await cardHeight() };
      expect(before.header).toHaveLength(4);

      const same = async () => {
        const after = { header: await headers(), card: await cardHeight() };
        // Within a pixel: two layouts of the same height may round half a pixel apart.
        after.header.forEach((cell, index) => {
          cell.forEach((value, at) => {
            expect(
              Math.abs(value - (before.header[index]?.[at] ?? Number.NaN)),
            ).toBeLessThanOrEqual(1);
          });
        });
        expect(Math.abs(after.card - before.card)).toBeLessThanOrEqual(2);
      };
      const title = infoCard(person.page).getByRole("heading", { level: 2 });
      const rows = listTable(person.page).locator("tbody tr");

      if (late === "list") {
        gates.card.open();
        await expect(title).toBeVisible();
        await same();
        gates.list.open();
      } else {
        const answered = person.page.waitForResponse((response) =>
          response.url().includes("/annotation-items"),
        );
        gates.list.open();
        await (await answered).finished();
        // Without the card's answer the rows are not drawn yet; the skeleton stays.
        await same();
        gates.card.open();
        await expect(title).toBeVisible();
      }
      await expect(rows).toHaveCount(8);
      await same();
      await person.page.unrouteAll({ behavior: "wait" });
    });
  }
}

test("長 ID 在欄位內斷行: an ID of 200 characters is shown whole and its cell is at most 15rem wide, however wide the table", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page, 4);
  person = await signedInPerson(browser, team.annotators[0]!, { width: 1800, height: 900 });
  const long = `${"L".repeat(199)}…`;
  await person.page.route("**/annotation-items**", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { data: { items: { sampleId: string }[] } };
    const first = body.data.items[0];
    if (first !== undefined) first.sampleId = long;
    await route.fulfill({ response, json: body });
  });

  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  const cell = listTable(person.page).getByText(long);
  await expect(cell).toBeVisible();
  const box = await cell.boundingBox();
  if (box === null) throw new Error("the long ID is not drawn");
  expect(box.width).toBeLessThanOrEqual(240);
  expect(await scrollsSideways(person.page)).toBe(false);
});

test("很長的任務名稱不撐破卡片: a name of 100 characters without a space and several output types, in English, on a narrow desktop", async ({
  browser,
  page,
}) => {
  const payload = {
    ...taskWithOutputs("free_text", "multi_dimension", "entity_recognition"),
    name: "N".repeat(90),
  };
  const { team, task } = await publishedTask(page, 6, payload);
  const person = await signedInPerson(browser, team.annotators[0]!, { width: 1180, height: 900 });
  await person.page.addInitScript(() => {
    window.localStorage.setItem("labelsuite.lang", "en");
  });

  await person.page.goto(listAddress({ taskId: task.id }));

  // The interface is in English here, so the card is found by its test id, not by its Chinese name.
  const card = person.page.getByTestId("list-task-info-card").locator("[data-slot=card]");
  await expect(card.getByRole("heading", { level: 2 })).toContainText("NNNNNNNNNN");
  const overflow = await card.evaluate((element) => element.scrollWidth - element.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  expect(await scrollsSideways(person.page)).toBe(false);
  const name = await card.getByRole("heading", { level: 2 }).boundingBox();
  const frame = await card.boundingBox();
  if (name === null || frame === null) throw new Error("the card is not drawn");
  expect(name.x + name.width).toBeLessThanOrEqual(frame.x + frame.width);
});
