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
  listRows,
  listTable,
  openAnnotationList,
  picker,
  publishedTask,
  publishedTexts,
  signedInPerson,
} from "../shared/annotation-list-page.ts";
import { member } from "../shared/task-list-page.ts";
import { submitWork } from "../shared/trial-rounds.ts";
import { urlIs } from "../shared/workspace-tabs.ts";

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

test("[04-01-S33] 窄螢幕不撐高: at 375 every row is as tall as the others, with a completion time and a last action or without, and no first row sinks", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page, 8);
  submitWork(task.id, 2, { member: team.annotators[0]!, at: "2026-12-20T02:00:00+00:00" });
  submitWork(task.id, 1, { member: team.annotators[0]!, status: "draft" });
  person = await signedInPerson(browser, team.annotators[0]!, PHONE);
  // The prepared work has no history: what the platform would say of it is added to its answer.
  await person.page.route("**/annotation-items**", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { data: { items: Record<string, unknown>[] } };
    for (const item of body.data.items) {
      if (item.status === "pending") continue;
      item.lastAction = item.status === "saved" ? "draft_saved" : "submitted";
      item.lastActivityAt = "2026-12-20T02:00:00.000Z";
    }
    await route.fulfill({ response, json: body });
  });

  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  const rows = listTable(person.page).locator("tbody tr");
  await expect(rows).toHaveCount(8);
  await expect(rows.first().getByText("已送出", { exact: true })).toHaveCount(2);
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
  expect(tops).toHaveLength(6);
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
      expect(before.header).toHaveLength(6);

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

/** A text of `length` characters that breaks anywhere; the last three tell its end. */
function longText(length: number): string {
  return `${"湯頭很濃而且等了很久".repeat(Math.ceil(length / 10)).slice(0, length - 3)}結尾字`;
}

/** Every text two times: the draw leaves one item out of the round, whichever it is. */
function twice(...texts: string[]): string[] {
  return [...texts, ...texts];
}

/** The first row whose summary starts with `text`. */
function rowOf(page: Page, text: string) {
  return listRows(page)
    .filter({ has: page.getByTestId("summary-text").filter({ hasText: new RegExp(`^${text}`) }) })
    .first();
}

/** The height of an element. */
function heightOf(target: ReturnType<typeof listRows>): Promise<number> {
  return target.evaluate((element) => element.getBoundingClientRect().height);
}

for (const [name, size, tag] of [
  ["1440", DESKTOP, "[04-01-S88] 長文本預設截斷"],
  ["375", PHONE, "[04-01-S101] 行動版列高緊湊"],
] as const) {
  test(`${tag}: at ${name} a summary of 900 characters takes three lines and 「展開全文」, and its row is as tall as one of 300`, async ({
    browser,
    page,
  }) => {
    const { team, task } = await publishedTexts(
      page,
      twice(`甲${longText(900)}`, `乙${longText(300)}`),
    );
    person = await signedInPerson(browser, team.annotators[0]!, size);
    await openAnnotationList(person.page, listAddress({ taskId: task.id }));

    const [longest, shorter] = [rowOf(person.page, "甲"), rowOf(person.page, "乙")];
    await expect(longest.getByRole("button", { name: /^展開全文：/ })).toBeVisible();
    await expect(shorter.getByRole("button", { name: /^展開全文：/ })).toBeVisible();
    const lines = await longest.getByTestId("summary-text").evaluate((text) => {
      const line = Number.parseFloat(getComputedStyle(text).lineHeight);
      return Math.round(text.getBoundingClientRect().height / line);
    });
    expect(lines).toBe(3);
    expect(Math.abs((await heightOf(longest)) - (await heightOf(shorter)))).toBeLessThanOrEqual(1);
    // Three lines, the button and the cell's padding; nothing makes the row taller.
    expect(await heightOf(longest)).toBeLessThanOrEqual(140);
    const button = await longest.getByRole("button", { name: /^展開全文：/ }).boundingBox();
    expect(button?.height).toBeGreaterThanOrEqual(24);
    expect(await scrollsSideways(person.page)).toBe(false);
  });
}

test("[04-01-S89] 展開全文不觸發導頁: 800 characters are shown whole, of 1,200 the first 1,000 and 「…」", async ({
  browser,
  page,
}) => {
  const [whole, cut] = [`甲${longText(799)}`, `乙${longText(1199)}`];
  const { team, task } = await publishedTexts(page, twice(whole, cut));
  person = await signedInPerson(browser, team.annotators[0]!);
  const address = listAddress({ taskId: task.id });
  await openAnnotationList(person.page, address);

  for (const [first, shown] of [
    ["甲", whole],
    ["乙", `${cut.slice(0, 1000)}…`],
  ] as const) {
    const row = rowOf(person.page, first);
    const before = await heightOf(row);
    await row.getByRole("button", { name: /^展開全文：/ }).click();

    const close = row.getByRole("button", { name: /^收合：/ });
    await expect(close).toBeFocused();
    const text = row.getByTestId("summary-text");
    await expect(text).toHaveText(shown);
    // All of it is in sight: nothing is cut any more.
    expect(await text.evaluate((each) => each.scrollHeight - each.clientHeight)).toBeLessThan(2);
    expect(await heightOf(row)).toBeGreaterThan(before);
    await expect(person.page).toHaveURL(urlIs(address));
    await close.press("Enter");
    await expect(row.getByRole("button", { name: /^展開全文：/ })).toBeFocused();
    expect(await heightOf(row)).toBe(before);
    await expect(person.page).toHaveURL(urlIs(address));
  }
});

test("[04-01-S90] 短文本沒有展開按鈕: one line never has it, one that fits at 1440 has it at 375 only", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTexts(page, twice("甲湯頭很濃", `乙${longText(55)}`));
  person = await signedInPerson(browser, team.annotators[0]!);
  await openAnnotationList(person.page, listAddress({ taskId: task.id }));
  const button = (first: string) =>
    rowOf(person!.page, first).getByRole("button", { name: /^展開全文：/ });
  await expect(rowOf(person.page, "乙")).toBeVisible();
  await expect(button("甲")).toHaveCount(0);
  await expect(button("乙")).toHaveCount(0);

  await person.page.setViewportSize(PHONE);

  await expect(button("乙")).toBeVisible();
  await expect(button("甲")).toHaveCount(0);
  await person.page.setViewportSize(DESKTOP);
  await expect(button("乙")).toHaveCount(0);
});

test("摘要不會窄到一行一兩個字: at 375, 768, 1024 and 1440 it is at least 200px wide and the page never scrolls sideways", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTexts(page, twice(`甲${longText(600)}`, "乙湯頭很濃"));
  person = await signedInPerson(browser, team.annotators[0]!);
  await openAnnotationList(person.page, listAddress({ taskId: task.id }));
  const text = rowOf(person.page, "甲").getByTestId("summary-text");
  await expect(text).toBeVisible();

  for (const width of [375, 768, 1024, 1440]) {
    await person.page.setViewportSize({ width, height: 900 });
    const box = await text.boundingBox();
    expect(box?.width, String(width)).toBeGreaterThanOrEqual(200);
    expect(box?.width, String(width)).toBeLessThanOrEqual(width === 375 ? 240 : 520);
    expect(await scrollsSideways(person.page), String(width)).toBe(false);
  }
  // At 1440 the six columns need no scrolling, and the summary is the widest.
  const table = person.page.getByRole("region", { name: "標記清單", exact: true });
  expect(await table.evaluate((each) => each.scrollWidth - each.clientWidth)).toBeLessThanOrEqual(
    1,
  );
  const widths = await listTable(person.page)
    .locator("th")
    .evaluateAll((all) => all.map((cell) => cell.getBoundingClientRect().width));
  expect(Math.max(...widths)).toBe(widths[3]);
});
