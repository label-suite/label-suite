/**
 * A reviewer works from his list, in a real browser with a real back end
 * (reviewer-list-rows task 8.1; spec 04-01 §審核員視圖的清單, §每列的動作, §自己還沒
 * 送出標記的那幾筆): which unit a row opens, the way back, the items he has to
 * annotate himself first, and answers that are too large for the page. Every
 * answer is made up and says nothing about a ground truth (Hard Rule 6).
 */
import type { Page } from "@playwright/test";

import type { ReviewUnitPageData } from "../../frontend/src/api/generated/label-suite.schemas.ts";

import type { TestAccount } from "../shared/accounts.ts";
import { OUTPUTS, questions } from "../shared/annotation-answering.ts";
import { DESKTOP, pageBar, signedInPerson } from "../shared/annotation-list-page.ts";
import {
  LIST_WORDS,
  actionOf,
  cellOf,
  openReviewList,
  reviewRows,
  rowOf,
} from "../shared/annotation-review-list.ts";
import {
  LANGUAGES,
  expectUnit,
  giveUnit,
  readUnits,
  reviewTask,
  unitAt,
  unitRows,
} from "../shared/annotation-review.ts";
import {
  addRole,
  answersTo,
  saveDraft,
  submitAnswer,
  withBypass,
} from "../shared/annotation-submission.ts";
import { crumb, readOwnItems } from "../shared/annotation-workspace-page.ts";
import { gate } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { member } from "../shared/task-list-page.ts";
import { setSampling } from "../shared/trial-rounds.ts";

test.describe.configure({ timeout: 60_000 });

const LABELS = [OUTPUTS.singleLabel] as const;
/** Longer than the three lines a closed row shows. */
const SUMMARY = "很長的摘要，超過三行才截斷。".repeat(20);
/** A free text without the usual limit of 20 characters. */
const LONG_TEXT = { ...OUTPUTS.freeText.config, max_length: null };

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("審核清單負責人"));
});

test("[04-01-S131][04-01-S199] 動作帶出那一列的標記員；點整列: both open the unit of the second row's annotator", async ({
  browser,
  page: leader,
}) => {
  const { page, task, units } = await reviewTask(browser, leader, {
    name: "三位標記員",
    outputs: LABELS,
    items: 1,
    team: { annotators: 3 },
    beforeRound: ({ id }) => setSampling(leader, id, { samplingValue: 1, minAnnotators: 3 }),
  });
  expect(units).toHaveLength(3);
  const second = unitAt(units, 2);
  await openReviewList(page, task.id);
  const row = rowOf(page, units, second.unitId);
  await expect(cellOf(row, "annotator")).toHaveText(second.annotator.name ?? "");

  await actionOf(row).click();
  await expectUnit(page, second);
  const address = page.url();
  await openReviewList(page, task.id);
  await cellOf(row, "completedAt").click();

  await expectUnit(page, second);
  expect(page.url()).toBe(address);
});

test("[04-01-S204] 審核員清單也能展開全文: the row opens where it stands, and nothing else does", async ({
  browser,
  page: leader,
}) => {
  const { page, task } = await reviewTask(browser, leader, {
    name: "展開全文",
    outputs: LABELS,
    items: 1,
    records: questions(2, () => ({ message: SUMMARY })),
  });
  await openReviewList(page, task.id);
  const address = page.url();
  const row = reviewRows(page).first();
  const before = (await row.boundingBox())!.height;
  const text = cellOf(row, "summary").getByText(SUMMARY, { exact: true });
  const cutOff = () => text.evaluate((element) => element.scrollHeight - element.clientHeight);
  expect(await cutOff(), "it is cut before").toBeGreaterThanOrEqual(2);

  await row.getByRole("button", { name: /^展開全文/ }).click();

  await expect(row.getByRole("button", { name: /^收合/ })).toHaveAttribute("aria-expanded", "true");
  await expect(text).toHaveText(SUMMARY);
  expect(await cutOff(), "nothing is cut any more").toBeLessThan(2);
  expect((await row.boundingBox())!.height).toBeGreaterThan(before);
  expect(page.url()).toBe(address);
  await expect(reviewRows(page)).toHaveCount(2);
  await expect(page.locator("tbody tr")).toHaveCount(2);
});

test("兩頁的單位集合一致；從工作區回來仍在同一個篩選與頁次", async ({ browser, page: leader }) => {
  const { page, task, units } = await reviewTask(browser, leader, {
    name: "往返清單",
    outputs: LABELS,
    items: 11,
  });
  expect(units).toHaveLength(22);
  const named = units.map(({ sample, annotator }) => [sample.sampleId, annotator.name]);
  const listed = () =>
    reviewRows(page).evaluateAll((rows) =>
      rows.map((row) => [row.children[0]?.textContent, row.children[1]?.textContent]),
    );

  await openReviewList(page, task.id, "&status=pending");
  await expect(reviewRows(page)).toHaveCount(20);
  await expect(pageBar(page)).toContainText("共 22 筆 · 第 1 / 2 頁");
  const first = await listed();
  await pageBar(page).getByRole("button", { name: "下一頁" }).click();
  await expect(reviewRows(page)).toHaveCount(2);
  expect([...first, ...(await listed())]).toEqual(named);
  const address = page.url();
  expect(new URL(address).searchParams.get("page")).toBe("2");

  await actionOf(reviewRows(page).nth(1)).click();
  await expectUnit(page, unitAt(units, 22));
  // The workspace's own column has the same units in the same order.
  await expect(unitRows(page)).toHaveCount(22);
  expect(
    await unitRows(page).evaluateAll((rows) => rows.map((row) => row.getAttribute("data-unit-id"))),
  ).toEqual(units.map(({ unitId }) => unitId));
  await crumb(page, 1).getByRole("link").click();

  await expect(page).toHaveURL(/\/annotation\/annotation-list\?/);
  const back = new URL(page.url()).searchParams;
  // The way back may name the annotator as well; the view is the one he left.
  for (const [name, value] of new URL(address).searchParams) expect(back.get(name)).toBe(value);
  await expect(reviewRows(page)).toHaveCount(2);
  await expect(page.getByRole("combobox", { name: "依審核狀態篩選" })).toHaveValue("pending");
});

/** One answer of the platform. */
interface Received {
  /** The path it was asked at. */
  path: string;
  /** Its body. */
  text: string;
}

/** Every answer of the platform that `page` received, from now on. */
function received(page: Page): () => Promise<Received[]> {
  const texts: Received[] = [];
  const reading: Promise<void>[] = [];
  page.on("response", (response) => {
    const path = new URL(response.url()).pathname;
    if (!path.startsWith("/api/")) return;
    reading.push(
      response.text().then(
        (text) => void texts.push({ path, text }),
        () => undefined,
      ),
    );
  });
  return async () => {
    await Promise.all(reading);
    return texts;
  };
}

/** The rows of one answer of the list. */
function unitsOf(text: string): ReviewUnitPageData["items"] {
  return (JSON.parse(text) as { data: ReviewUnitPageData }).data.items;
}

test("[04-01-S217] 自己沒送出就先不能審那一筆: the rows are there without the answers, and with them once he has submitted", async ({
  browser,
  page: leader,
}) => {
  const ANSWER = "CANARY 王的答案";
  const outputs = [OUTPUTS.singleLabel, OUTPUTS.freeText];
  let both: TestAccount | null = null;
  const { page: colleague, task } = await reviewTask(browser, leader, {
    name: "自己先送出",
    outputs,
    items: 1,
    team: { names: ["王小明"], arbiter: true },
    beforeRound: async ({ id }, { arbiter }) => {
      both = arbiter;
      await addRole(leader, id, arbiter!, "annotator");
    },
    answers: () => withBypass(answersTo(outputs, ANSWER), "single_label", "CANARY 王的理由"),
  });
  const { page } = await signedInPerson(browser, both!);
  const context = { taskId: task.id };
  for (const unit of await readUnits(colleague, task.id)) giveUnit(task.id, unit.unitId, both!);
  const [own] = await readOwnItems(page, context);
  const answer = answersTo(outputs, "CANARY 自己的答案");
  await saveDraft(page, context, own!.datasetItemId, answer);

  const texts = received(page);
  for (const language of LANGUAGES) {
    await test.step(language, async () => {
      const words = LIST_WORDS[language];
      await openReviewList(page, task.id);
      if (language === "en") await switchLanguage(page, language);
      const row = reviewRows(page).first();
      const address = page.url();
      // (1)
      await expect(reviewRows(page)).toHaveCount(1);
      await expect(page.getByRole("navigation", { name: words.pages })).toContainText(words.total);
      await expect(cellOf(row, "annotator")).toHaveText("王小明");
      await expect(cellOf(row, "result")).toHaveText(words.hidden);
      await expect(cellOf(row, "distribution")).toHaveText(words.hidden);
      await expect(actionOf(row)).toHaveAttribute("aria-disabled", "true");
      await expect(actionOf(row)).toHaveAccessibleDescription(words.reason);
      await expect(cellOf(row, "action")).toContainText(words.reason);
      await expect(row).not.toContainText(words.none);
      // (2)
      await cellOf(row, "completedAt").click();
      await expect(actionOf(row)).toBeFocused();
      await actionOf(row).press("Enter");
      expect(page.url()).toBe(address);
      await expect(page.getByTestId("ws-root")).toHaveCount(0);
      if (language === "en") await switchLanguage(page, "zh-TW");
    });
  }
  const seen = await texts();
  // The answers themselves are marked, but the statistics hold none of the marks: the row says that
  // there is nothing of either.
  const lists = seen
    .filter(({ path }) => path.endsWith("/review-units"))
    .map(({ text }) => unitsOf(text));
  expect(lists.length).toBeGreaterThan(0);
  for (const units of lists) expect(units.map(({ review }) => review)).toEqual([null]);
  expect(seen.filter(({ text }) => text.includes("CANARY"))).toEqual([]);

  await submitAnswer(page, context, own!.datasetItemId, answer);
  await openReviewList(page, task.id);

  const row = reviewRows(page).first();
  await expect(cellOf(row, "result")).toContainText(ANSWER);
  await expect(cellOf(row, "result")).toContainText("無法判定 (Bypass)");
  // His own answer counts as well: the other one could not tell.
  await expect(cellOf(row, "distribution")).toContainText("neutral×1");
  await actionOf(row).click();
  await expectUnit(page, unitAt(await readUnits(page, task.id), 1));
});

test("[04-01-S238] 答案很大的那幾筆先顯示載入中: the row is there and works, and the answers follow", async ({
  browser,
  page: leader,
}) => {
  const LARGE = 4_500_000;
  const outputs = [OUTPUTS.singleLabel, { ...OUTPUTS.freeText, config: LONG_TEXT }];
  const { page, task, units } = await reviewTask(browser, leader, {
    name: "很大的答案",
    outputs,
    items: 2,
    team: { annotators: 3 },
    beforeRound: ({ id }) => setSampling(leader, id, { samplingValue: 2, minAnnotators: 3 }),
    // Three answers of the second item are more than a page may hold (8 MiB).
    answers: (annotator, position) =>
      answersTo(
        outputs,
        position === 2 ? `大${String(annotator)}`.repeat(LARGE / 4) : "小小的答案",
      ),
  });
  expect(units).toHaveLength(6);
  const read = gate();
  const asked: string[] = [];
  await page.route("**/review-items/**", async (route) => {
    asked.push(route.request().url());
    await read.opened;
    await route.continue();
  });

  await openReviewList(page, task.id);

  for (const position of [4, 5, 6]) {
    const row = reviewRows(page).nth(position - 1);
    for (const name of ["result", "distribution"] as const) {
      await expect(cellOf(row, name)).toHaveText(LIST_WORDS["zh-TW"].loading);
      await expect(cellOf(row, name).locator("[data-slot=skeleton]").first()).toBeVisible();
    }
    await expect(row).not.toContainText(/（無）|×/);
    await expect(cellOf(row, "activity")).toContainText("已送出");
    await expect(actionOf(row)).toHaveAttribute("href", /annotation-workspace/);
  }
  for (const position of [1, 2, 3]) {
    await expect(cellOf(reviewRows(page).nth(position - 1), "result")).toContainText("小小的答案");
  }
  read.open();

  for (const [index, start] of ["大0大0", "大1大1", "大2大2"].entries()) {
    const row = reviewRows(page).nth(index + 3);
    await expect(cellOf(row, "result")).toContainText(new RegExp(`${start}.*…`));
    await expect(cellOf(row, "distribution")).toContainText("neutral×3");
  }
  await expect(page.locator("tbody [data-slot=skeleton]")).toHaveCount(0);
  // The three rows are of one item, which is asked for once.
  expect(asked).toHaveLength(1);
  await page.unrouteAll({ behavior: "wait" });
});
