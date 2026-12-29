/**
 * A reviewer sends his reviews, in a real browser with a real back end
 * (annotation-review-submission task 9.1; spec 04-02 §審核員送出之後往哪, §跨回合、
 * 凍結與併發; 04-01 §審核員視圖的清單): where he is afterwards, what stops him, a
 * second window, the end of a round, and his list. The rules themselves are
 * proved by the backend's tests. Waits are web-first assertions or expect.poll;
 * there is no fixed sleep.
 */
import type { Page } from "@playwright/test";

import { OUTPUTS, answeringTask, questions } from "../shared/annotation-answering.ts";
import { DESKTOP, listAddress, signedInPerson } from "../shared/annotation-list-page.ts";
import {
  actionOf,
  cellOf,
  openReviewList,
  reviewRows,
  rowOf,
} from "../shared/annotation-review-list.ts";
import {
  LANGUAGES,
  consequence,
  correction,
  decide,
  expectDecision,
  expectUnit,
  finalCard,
  openUnit,
  ownReviewCard,
  readUnit,
  readUnits,
  reviewCards,
  reviewTask,
  savedDecisions,
  sendButton,
  sendReview,
  submitAll,
  unitAddress,
  unitAt,
  unitRow,
  type Language,
} from "../shared/annotation-review.ts";
import { addRole, answersTo, submitAnswer } from "../shared/annotation-submission.ts";
import { progressText } from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { nextStep, openDetail } from "../shared/task-detail-page.ts";
import { member, toast } from "../shared/task-list-page.ts";
import { moveItems, readOverview } from "../shared/trial-rounds.ts";

test.describe.configure({ timeout: 60_000 });

const BOTH = [OUTPUTS.singleLabel, OUTPUTS.freeText] as const;
const NAMES = {
  "zh-TW": { label: "單一標籤", text: "自由文字" },
  en: { label: "Single Label", text: "Free Text" },
} as const;
const SENT = { "zh-TW": "審核已送出", en: "Review submitted" } as const;
const CHANGED = {
  "zh-TW": "標記員剛才改了答案，這次沒有送出。請重新載入，看過新的答案再決定。",
  en: "The annotator has just changed this answer, so your review was not submitted. Reload and read the new answer before you decide.",
} as const;
const REDO = {
  "zh-TW": "標記員改過答案，有 1 項決策要重新做。",
  en: "The annotator has changed this answer. Decisions to redo: 1",
} as const;
const ELSEWHERE = {
  "zh-TW": "這個單位已經在其他分頁送出審核，這次沒有寫入。",
  en: "This unit was already submitted in another tab, so nothing was saved this time.",
} as const;
const NAME = "單一標籤";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("送出審核負責人"));
});

async function speak(page: Page, language: Language): Promise<void> {
  if ((await page.locator("html").getAttribute("lang")) !== language)
    await switchLanguage(page, language);
}
const told = (page: Page) => toast(page).locator("[data-slot=toast-text]");

test("[04-02-S178] 未定稿的送出會前進: in the same document, and the way back does not lead to the unit", async ({
  browser,
  page: leader,
}) => {
  const { page, task, units } = await reviewTask(browser, leader, {
    name: "送出就前進",
    outputs: BOTH,
  });
  const [first, second] = [unitAt(units, 1), unitAt(units, 2)];
  await openUnit(page, task.id, first);
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  const length = await page.evaluate(() => history.length);
  await expect(consequence(page)).toHaveText("尚未選擇決策");
  await decide(page, NAMES["zh-TW"].label, "modify");
  await correction(page).getByRole("button", { name: "positive" }).click();
  await decide(page, NAMES["zh-TW"].text, "approve");
  await expect(consequence(page)).toHaveText("送出後進入爭議池，待仲裁定案");

  await sendButton(page).click();

  await expect(told(page)).toHaveText(SENT["zh-TW"]);
  await expectUnit(page, second);
  await expectDecision(page, NAMES["zh-TW"].label, null);
  await expect(unitRow(page, first.unitId)).toHaveAttribute("data-state", "disputed");
  await expect(progressText(page)).toContainText("1 / 4");
  expect(await page.evaluate(() => "sameDocument" in window)).toBe(true);
  expect(await page.evaluate(() => history.length)).toBe(length);
  const { state, review } = await readUnit(page, task.id, first.unitId);
  expect(state).toBe("disputed");
  expect(review?.outputs.map(({ decision }) => decision)).toEqual(["modify", "accept"]);
  expect(review?.outputs[0]?.value).toEqual({ paths: [["positive"]] });
});

test("[04-02-S207] 促成定稿那一筆不受鎖影響", async ({ browser, page: leader }) => {
  const { page, task, units } = await reviewTask(browser, leader, {
    name: "送出就定稿",
    outputs: BOTH,
  });
  const unit = unitAt(units, 1);
  await openUnit(page, task.id, unit);
  await decide(page, NAMES["zh-TW"].label, "approve");
  await decide(page, NAMES["zh-TW"].text, "approve");
  await expect(consequence(page)).toHaveText(/^送出後即定稿，成為最終答案（試標不產生最終答案/);

  await sendButton(page).click();

  await expect(finalCard(page)).toBeVisible();
  await expect(finalCard(page).getByRole("heading", { level: 3 })).toBeFocused();
  await expect(finalCard(page)).toContainText("本任務你還有 3 個可處理的審核單位。");
  await expect(reviewCards(page)).toHaveCount(0);
  await expect(sendButton(page)).toHaveCount(0);
  await expect(unitRow(page, unit.unitId)).toHaveAttribute("data-state", "finalized");
  await expect(unitRow(page, unit.unitId)).toHaveAttribute("aria-current", "true");
  const { state, route } = await readUnit(page, task.id, unit.unitId);
  expect({ state, route }).toEqual({ state: "finalized", route: "direct" });
});

test("[04-02-S388] 開著時才輪到自己標就不能送出: nothing is written, and his decisions are there afterwards", async ({
  browser,
  page: leader,
}) => {
  const { task, team } = await answeringTask(leader, {
    name: "輪到自己標",
    outputs: BOTH,
    records: questions(3),
    team: { arbiter: false },
  });
  const [one, other] = [team.annotators[0]!, team.annotators[1]!];
  await submitAll(browser, task.id, one, () => answersTo(BOTH));
  await addRole(leader, task.id, team.reviewer, "annotator");
  const { page } = await signedInPerson(browser, team.reviewer, DESKTOP);
  const unit = unitAt(await readUnits(page, task.id), 1);
  await openUnit(page, task.id, unit);
  await decide(page, NAMES["zh-TW"].label, "approve");
  await decide(page, NAMES["zh-TW"].text, "bypass");
  const decided = { single_label: "accept", free_text: "bypass" };
  await expect.poll(() => savedDecisions(page, task.id, unit.unitId)).toEqual(decided);
  // The other annotator has not submitted it, so her share of the item can go to him.
  moveItems(task.id, other, [unit.sample.datasetItemId], team.reviewer);

  await sendButton(page).click();

  await expect(page.getByTestId("list-own-annotation-first")).toHaveText(
    "先送出自己的標記，才能審核這一筆",
  );
  await expect(page).toHaveURL(/\/annotation\/annotation-list\?/);
  expect(new URL(page.url()).searchParams.has("sample_id")).toBe(false);
  await expect(told(page)).toHaveCount(0);
  const now = (await readUnits(page, task.id)).find(({ unitId }) => unitId === unit.unitId);
  expect(now).toMatchObject({ state: "pending", blocked: true });
  await submitAnswer(page, { taskId: task.id }, unit.sample.datasetItemId, answersTo(BOTH));
  await openUnit(page, task.id, unit);
  await expectDecision(page, NAMES["zh-TW"].label, "approve");
  await expectDecision(page, NAMES["zh-TW"].text, "bypass");
  expect((await readUnit(page, task.id, unit.unitId)).review).toBeNull();
});

test("[04-02-S409] 受審的答案改過，審核就送不出去", async ({ browser, page: leader }) => {
  test.slow();
  const { page, task, team, units } = await reviewTask(browser, leader, {
    name: "答案改過",
    outputs: BOTH,
    items: 4,
    answers: () => answersTo(BOTH),
  });
  const { page: hers } = await signedInPerson(browser, team.annotators[0]!);
  const own = units.filter(({ annotator }) => annotator.name === team.annotators[0]!.name);
  const [label, text] = answersTo(BOTH);
  for (const [index, language] of LANGUAGES.entries()) {
    const names = NAMES[language];
    for (const isReloaded of [false, true]) {
      const unit = own[index * 2 + Number(isReloaded)]!;
      await test.step(`${isReloaded ? "(2) loaded again" : "(1) not loaded again"} (${language})`, async () => {
        await openUnit(page, task.id, unit);
        await speak(page, language);
        await decide(page, names.label, "approve");
        await decide(page, names.text, "approve");
        await expect
          .poll(() => savedDecisions(page, task.id, unit.unitId))
          .toEqual({ single_label: "accept", free_text: "accept" });
        const changed = { ...label!, value: { paths: [["positive"]] } };
        const context = { taskId: task.id };
        await submitAnswer(hers, context, unit.sample.datasetItemId, [changed, text!]);
        const original = reviewCards(page).first().getByTestId("ws-original-answer");
        if (isReloaded) {
          await page.reload();
          await expectUnit(page, unit);
          await expect(told(page)).toHaveText(REDO[language]);
          await expect(original).toContainText("positive");
          await expectDecision(page, names.label, null);
          await expectDecision(page, names.text, "approve");
        } else {
          await sendButton(page).click();
          await expect(told(page)).toHaveText(CHANGED[language]);
          await expectUnit(page, unit);
          await expect(original).toContainText("neutral");
          await expectDecision(page, names.label, "approve");
        }
        const { state, review } = await readUnit(page, task.id, unit.unitId);
        expect({ state, review }).toEqual({ state: "pending", review: null });
      });
    }
  }
});

test("[04-02-S431] 別的分頁送出過就不再寫入", async ({ browser, page: leader }) => {
  test.slow();
  const { page, task, units } = await reviewTask(browser, leader, {
    name: "兩個分頁",
    outputs: BOTH,
    items: 3,
  });
  const other = await page.context().newPage();
  await other.setViewportSize(DESKTOP);
  const cases = [
    { what: "(1) the same", first: "approve", second: "approve", card: finalCard, words: SENT },
    {
      what: "(2) finalized",
      first: "approve",
      second: "bypass",
      card: finalCard,
      words: ELSEWHERE,
    },
    {
      what: "(3) disputed",
      first: "bypass",
      second: "approve",
      card: ownReviewCard,
      words: ELSEWHERE,
    },
  ] as const;
  for (const [index, language] of LANGUAGES.entries()) {
    const names = NAMES[language];
    for (const [n, { what, first, second, card, words }] of cases.entries()) {
      const unit = unitAt(units, index * cases.length + n + 1);
      await test.step(`${what} (${language})`, async () => {
        for (const [each, decision] of [
          [other, second],
          [page, first],
        ] as const) {
          await openUnit(each, task.id, unit);
          await speak(each, language);
          await decide(each, names.label, decision);
          await decide(each, names.text, "approve");
        }
        await sendButton(page).click();
        await expect(told(page)).toHaveText(SENT[language]);
        const before = await readUnit(page, task.id, unit.unitId);

        await sendButton(other).click();

        await expect(told(other)).toHaveText(words[language]);
        await expect(card(other)).toBeVisible();
        await expect(reviewCards(other)).toHaveCount(0);
        expect(await readUnit(page, task.id, unit.unitId)).toEqual(before);
        expect(before.state).toBe(first === "approve" ? "finalized" : "disputed");
        // What the first one sent is what stands: the way of a unit reviewed once is direct.
        if (first === "approve") expect(before.route).toBe("direct");
        else
          await expect(ownReviewCard(other)).toContainText(
            language === "en" ? "Cannot" : "無法裁決",
          );
      });
    }
  }
});

test("試標最後一個單位送出後任務等待 IAA 確認: not before, and a unit in dispute keeps it open", async ({
  browser,
  page: leader,
}) => {
  const { page, task, units } = await reviewTask(browser, leader, {
    name: "最後一個單位",
    outputs: [OUTPUTS.singleLabel],
  });
  const statusNow = async () => (await readOverview(leader, task.id)).status;
  await sendReview(page, task.id, unitAt(units, 1).unitId, "disputed");
  for (const n of [2, 3]) await sendReview(page, task.id, unitAt(units, n).unitId, "finalized");
  await openUnit(page, task.id, unitAt(units, 4));
  await decide(page, NAME, "approve");
  await sendButton(page).click();
  await expect(finalCard(page)).toContainText("這個任務沒有待你處理的審核");
  expect(await statusNow()).toBe("dry_run_in_progress");

  // He approves the one in dispute after all, and that is the last of them.
  await page.goto(unitAddress(task.id, unitAt(units, 1)));
  await ownReviewCard(page).getByRole("button", { name: "修改我的審核" }).click();
  await decide(page, NAME, "approve");
  await sendButton(page).click();

  await expect(finalCard(page)).toBeVisible();
  expect(await statusNow()).toBe("waiting_iaa_confirmation");
  await openDetail(leader, task.id, task.name);
  await expect(nextStep(leader).getByRole("button", { name: "開始正式標記" })).toBeEnabled();
});

test("[04-01-S242] 送出後清單的那一列跟著變: the state, the button, what was done last, the time, the filter", async ({
  browser,
  page: leader,
}) => {
  const { page, task, units } = await reviewTask(browser, leader, {
    name: "清單跟著變",
    outputs: BOTH,
    leadTimeMs: 59_400,
  });
  const [first, second] = [unitAt(units, 1), unitAt(units, 2)];
  await openReviewList(page, task.id, "&status=pending");
  await expect(reviewRows(page)).toHaveCount(4);
  await expect(page.getByText("共 4 筆")).toBeVisible();
  const row = rowOf(page, units, first.unitId);
  await expect(cellOf(row, "state")).toHaveText("待審");
  await expect(cellOf(row, "activity")).toContainText("已送出");
  await expect(cellOf(row, "activity")).toContainText("59 秒");
  await actionOf(row).click();
  await expectUnit(page, first);
  await decide(page, NAME, "modify");
  await correction(page).getByRole("button", { name: "positive" }).click();
  await decide(page, NAMES["zh-TW"].text, "approve");
  const sending = page.waitForRequest(
    (request) => request.method() === "PUT" && request.url().includes("/review-submission"),
  );
  await sendButton(page).click();
  // How long he took is for the machine to say; what the list has to do is add it.
  const { leadTimeMs } = (await sending).postDataJSON() as { leadTimeMs: number };
  const seconds = Math.round((59_400 + leadTimeMs) / 1000);
  const total = `${String(Math.floor(seconds / 60))} 分 ${String(seconds % 60)} 秒`;
  expect(leadTimeMs).toBeGreaterThan(100);
  await expectUnit(page, second);

  await page.getByTestId("entry-breadcrumb").getByRole("link").nth(1).click();

  await expect(reviewRows(page)).toHaveCount(3);
  await expect(page.getByText("共 3 筆")).toBeVisible();
  await openReviewList(page, task.id);
  await expect(cellOf(row, "state")).toHaveText(/爭議中/);
  await expect(cellOf(row, "activity")).toContainText("審核修正");
  await expect(cellOf(row, "activity")).toContainText(total);
  await expect(actionOf(row)).toHaveText("編輯");
  await openReviewList(page, task.id, "&status=disputed");
  await expect(reviewRows(page)).toHaveCount(1);
  await sendReview(page, task.id, second.unitId, "finalized");
  await page.goto(listAddress({ taskId: task.id, role: "reviewer", more: "&status=finalized" }));
  await expect(reviewRows(page)).toHaveCount(1);
  await expect(cellOf(reviewRows(page).first(), "activity")).toContainText("審核通過");
  await page.goto(unitAddress(task.id, second));
  await expect(finalCard(page)).toBeVisible();
});
