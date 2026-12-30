/**
 * Arbiters rule on units in dispute, in a real browser with a real back end
 * (annotation-arbitration task 9.1; spec 04-02 §仲裁版面, §跨回合、凍結與併發 第 5 條,
 * §審核員送出之後往哪; 04-01 §每列的動作): what each of two arbiters sees of the
 * other's ruling, a review that is changed meanwhile, the lists behind it, every
 * width, the keyboard alone, and what the annotator may see. Which rulings are
 * let through and what they make of the answers is proved by the backend's tests.
 * Waits are web-first assertions or expect.poll; there is no fixed sleep.
 */
import type { Browser, Page } from "@playwright/test";

import type { TestAccount } from "../shared/accounts.ts";
import { OUTPUTS, SENTENCE, questions } from "../shared/annotation-answering.ts";
import {
  addArbiter,
  arbitrationCard,
  choiceOf,
  choose,
  disputes,
  openDispute,
  results,
  rulingButton,
  sendCorrected,
  sendRuling,
  type Corrections,
} from "../shared/annotation-arbitration.ts";
import {
  DESKTOP,
  PHONE,
  TABLET,
  listTable,
  openListed,
  signedInPerson,
} from "../shared/annotation-list-page.ts";
import { actionOf, openReviewList, rowOf } from "../shared/annotation-review-list.ts";
import {
  LANGUAGES,
  finalCard,
  ownReviewCard,
  readUnit,
  readUnits,
  reviewTask,
  sendReview,
  unitAddress,
  unitAt,
  unitRow,
  type Language,
  type ReviewTask,
} from "../shared/annotation-review.ts";
import { answersTo, readAnswer, submitAnswer } from "../shared/annotation-submission.ts";
import {
  annotationCard,
  readOwnItems,
  workspaceAddress,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { expectNoSideScroll, member, toast } from "../shared/task-list-page.ts";
import { apiOrigin, useOrigin } from "../shared/task-settings.ts";
import { setSampling, startOfficialRun } from "../shared/trial-rounds.ts";

test.describe.configure({ timeout: 90_000 });

const BOTH = [OUTPUTS.singleLabel, OUTPUTS.freeText] as const;
/** Two items in dispute: another label, and another text. */
const CORRECTED: Corrections = {
  single_label: { paths: [["positive"]] },
  free_text: { text: "審核員改的摘要" },
};
const WIDE = { width: 1470, height: 900 };
const RULED_ALREADY = {
  "zh-TW": "這個單位已經有人裁定，這次沒有送出。",
  en: "Someone has already ruled on this unit, so your ruling was not submitted.",
} as const;
const REVIEW_CHANGED = {
  "zh-TW": "審核員剛才改了審核，這次沒有送出。請重新載入，看過新的審核再裁定。",
  en: "The reviewer has just changed this review, so your ruling was not submitted. Reload and read it before you decide.",
} as const;
const WAITS = {
  "zh-TW": "爭議中 · 未定稿，待專案負責人處置",
  en: "Disputed · not finalized, awaiting the project leader",
} as const;
/** What the annotator may never read: the word of the dispute, of who ruled and of his reason. */
const TELLING = /爭議|仲裁|裁定|CANARY/;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("仲裁旅程負責人"));
});

const told = (page: Page) => toast(page).locator("[data-slot=toast-text]");
/** The words of the question, in its card or in the control that needs them. */
const question = (page: Page) => page.getByTestId("ws-content-scroll").getByText(SENTENCE);
const pill = (page: Page) => page.getByTestId("ws-unit-state-pill");

async function speak(page: Page, language: Language): Promise<void> {
  if ((await page.locator("html").getAttribute("lang")) !== language)
    await switchLanguage(page, language);
}

/** A task with an arbiter, or with two, whose reviewer has sent nothing yet. */
async function arbitrated(
  browser: Browser,
  leader: Page,
  { others = [], ...task }: Partial<ReviewTask> & { others?: readonly string[] } = {},
) {
  const accounts: TestAccount[] = [];
  const made = await reviewTask(browser, leader, {
    name: "仲裁",
    outputs: BOTH,
    ...task,
    team: { arbiter: true, ...task.team },
    beforeRound: async (draft, team) => {
      for (const name of others) accounts.push(await addArbiter(leader, draft, team, name));
      await task.beforeRound?.(draft, team);
    },
  });
  const arbiters: Page[] = [];
  const origin = await apiOrigin(leader);
  for (const account of [made.team.arbiter!, ...accounts]) {
    const { page } = await signedInPerson(browser, account);
    // What is read of him later must not take him away from the page he is on.
    useOrigin(page, origin);
    arbiters.push(page);
  }
  return { ...made, reviewer: made.page, arbiters };
}

test("別人先裁定就換成現在的樣子: two arbiters, each with a browser of his own", async ({
  browser,
  page: leader,
}) => {
  const { task, units, reviewer, arbiters } = await arbitrated(browser, leader, {
    others: ["另一位仲裁者"],
  });
  const [first, second] = [arbiters[0]!, arbiters[1]!];
  for (const [index, language] of LANGUAGES.entries()) {
    const [settled, waiting] = [unitAt(units, index * 2 + 1), unitAt(units, index * 2 + 2)];
    for (const unit of [settled, waiting])
      await sendCorrected(reviewer, task.id, unit.unitId, CORRECTED, { reason: "CANARY 審核理由" });

    await test.step(`(1) settled: the final card (${language})`, async () => {
      for (const page of [first, second]) await openDispute(page, task.id, settled);
      await speak(second, language);
      await choose(second, ["reviewer", "reviewer"]);
      await choose(first, ["annotator", "annotator"]);
      await rulingButton(first).click();
      await expect(finalCard(first)).toBeVisible();
      await rulingButton(second).click();

      await expect(told(second)).toHaveText(RULED_ALREADY[language]);
      await expect(finalCard(second).getByRole("heading", { level: 3 })).toBeFocused();
      await expect(rulingButton(second)).toHaveCount(0);
      const { finalCard: card } = await readUnit(second, task.id, settled.unitId);
      expect(card?.basis).toEqual(["arbitration_annotator"]);
    });

    await test.step(`(2) one is left to the project leader: only to be read (${language})`, async () => {
      await openDispute(second, task.id, waiting);
      await choose(second, ["reviewer", "reviewer"]);
      await sendRuling(first, task.id, waiting.unitId, ["annotator", "neither"]);
      await rulingButton(second).click();

      await expect(told(second)).toHaveText(RULED_ALREADY[language]);
      await expect(results(second)).toHaveCount(2);
      await expect(disputes(second)).toHaveCount(0);
      await expect(rulingButton(second)).toHaveCount(0);
      await expect(pill(second)).toHaveText(WAITS[language]);
      await expect(arbitrationCard(second)).not.toContainText("CANARY");
      await speak(second, "zh-TW");
    });
  }

  await test.step("the reviewer reads the same results, and cannot change his review", async () => {
    await reviewer.goto(unitAddress(task.id, unitAt(units, 2)));
    await expect(ownReviewCard(reviewer).getByTestId("ws-review-frozen-by-vote")).toBeVisible();
    await expect(results(reviewer)).toHaveCount(2);
    await expect(ownReviewCard(reviewer).getByRole("button")).toHaveCount(0);
  });
});

test("審核剛改過就不送出裁定: he stays, reads the new one, and rules on it", async ({
  browser,
  page: leader,
}) => {
  const { task, units, reviewer, arbiters } = await arbitrated(browser, leader);
  const page = arbiters[0]!;
  const [changed, approved] = [unitAt(units, 1), unitAt(units, 2)];
  for (const unit of [changed, approved])
    await sendCorrected(reviewer, task.id, unit.unitId, CORRECTED);

  await test.step("(1) still in dispute", async () => {
    await openDispute(page, task.id, changed);
    await choose(page, ["reviewer", "neither"]);
    // He corrects the label alone now.
    await sendCorrected(reviewer, task.id, changed.unitId, {
      single_label: { paths: [["positive"]] },
    });
    await rulingButton(page).click();

    await expect(told(page)).toHaveText(REVIEW_CHANGED["zh-TW"]);
    await expect(disputes(page)).toHaveCount(2);
    await expect(choiceOf(page, 0, "reviewer")).toHaveAttribute("aria-pressed", "true");
    await expect(choiceOf(page, 1, "neither")).toHaveAttribute("aria-pressed", "true");
    expect((await readUnit(page, task.id, changed.unitId)).ruling).toBeNull();
  });

  await test.step("he goes on, comes back, and begins with nothing chosen", async () => {
    await unitRow(page, approved.unitId).click();
    await expect(unitRow(page, approved.unitId)).toHaveAttribute("aria-current", "true");
    await expect(disputes(page)).toHaveCount(2);
    await unitRow(page, changed.unitId).click();
    await expect(disputes(page)).toHaveCount(1);
    await expect(disputes(page).getByRole("button", { pressed: true })).toHaveCount(0);
    await choose(page, ["reviewer"]);
    await rulingButton(page).click();
    await expect(finalCard(page)).toBeVisible();
    await expect(finalCard(page).getByTestId("ws-finalized-result")).toContainText("positive");
  });

  await test.step("(2) settled by it: the final card", async () => {
    await openDispute(page, task.id, approved);
    await speak(page, "en");
    await choose(page, ["annotator", "annotator"]);
    await sendReview(reviewer, task.id, approved.unitId, "finalized");
    await rulingButton(page).click();

    await expect(told(page)).toHaveText(REVIEW_CHANGED.en);
    await expect(finalCard(page)).toBeVisible();
    await expect(finalCard(page)).not.toContainText("Finalization basis");
  });
});

test("裁定之後清單與左欄跟著變: 「仲裁」 becomes 「編輯」, and he goes on to the next one in dispute", async ({
  browser,
  page: leader,
}) => {
  const { task, units, reviewer, arbiters } = await arbitrated(browser, leader);
  const page = arbiters[0]!;
  const [first, second] = [unitAt(units, 1), unitAt(units, 2)];
  for (const unit of [first, second])
    await sendCorrected(reviewer, task.id, unit.unitId, CORRECTED);
  const his = await readUnits(page, task.id);
  expect(his.map(({ unitId }) => unitId)).toEqual([first.unitId, second.unitId]);
  await openReviewList(page, task.id);
  for (const { unitId } of his)
    await expect(actionOf(rowOf(page, his, unitId))).toContainText("仲裁");

  await actionOf(rowOf(page, his, first.unitId)).click();
  await expect(disputes(page)).toHaveCount(2);
  await choose(page, ["annotator", "neither"]);
  await rulingButton(page).click();
  // One item is left to the project leader, so there is something else to go on with.
  await expect(told(page)).toHaveText("仲裁已送出");
  await expect(unitRow(page, second.unitId)).toHaveAttribute("aria-current", "true");
  await expect(disputes(page)).toHaveCount(2);
  await expect(unitRow(page, first.unitId)).toContainText("爭議中");
  await choose(page, ["reviewer", "reviewer"]);
  await rulingButton(page).click();

  await expect(finalCard(page)).toBeVisible();
  await expect(unitRow(page, second.unitId)).toContainText("已定稿");
  await expect(finalCard(page)).toContainText("這個任務沒有待你處理的審核");
  await openReviewList(page, task.id);
  for (const { unitId } of his)
    await expect(actionOf(rowOf(page, his, unitId))).toContainText("編輯");
  await expect(rowOf(page, his, first.unitId)).toContainText("爭議中");
  await expect(rowOf(page, his, second.unitId)).toContainText("已定稿");
});

test("定稿卡和按下之前說的相同: the relation that leaves with an entity, from the real platform", async ({
  browser,
  page: leader,
}) => {
  const outputs = [OUTPUTS.entity, OUTPUTS.relation];
  const { task, units, reviewer, arbiters } = await arbitrated(browser, leader, { outputs });
  const page = arbiters[0]!;
  const unit = unitAt(units, 1);
  const [entities] = answersTo(outputs);
  const { spans } = entities!.value as { spans: { text: string; label: string }[] };
  // The reviewer takes the second entity away and leaves the relation that uses it.
  await sendCorrected(reviewer, task.id, unit.unitId, {
    entity_recognition: { spans: spans.slice(0, 1) },
  });
  await openDispute(page, task.id, unit);
  await expect(page.getByTestId("ws-relations-leaving")).toHaveCount(0);
  await choose(page, ["reviewer"]);
  await expect(page.getByTestId("ws-relations-leaving")).toHaveText(
    /^用到這些實體的 1 筆關係會一起不進最終答案：台積電→.*→魏哲家$/,
  );
  await rulingButton(page).click();

  const card = finalCard(page);
  await expect(card.getByTestId("ws-finalized-left-relation")).toHaveText(
    /^台積電→.*→魏哲家：用到的實體不在最終答案裡，一起不列入$/,
  );
  await expect(card.getByTestId("ws-finalized-result")).toContainText("關係識別：（無）");
  await expect(card.getByTestId("ws-finalized-basis")).toContainText("仲裁採用審核員答案");
  await expect(card.getByTestId("ws-finalized-trace-row")).toHaveText(
    /標記 A.*審核 B（修正）：不標這一項.*仲裁 B$/,
  );
});

test("三種寬度都裁得完: long values, in both themes and both languages", async ({
  browser,
  page: leader,
}) => {
  test.slow();
  const LONG = "很長的摘要，在手機上一行放不下，所以要折行而不撐寬卡片。".repeat(8);
  const text = { ...OUTPUTS.freeText, config: { ...OUTPUTS.freeText.config, max_length: null } };
  const { task, units, reviewer, arbiters } = await arbitrated(browser, leader, {
    outputs: [OUTPUTS.singleLabel, text],
    answers: () => answersTo([OUTPUTS.singleLabel, text], LONG),
  });
  const page = arbiters[0]!;
  for (const [index, size] of [WIDE, TABLET, PHONE].entries()) {
    const unit = unitAt(units, index + 1);
    await sendCorrected(reviewer, task.id, unit.unitId, {
      ...CORRECTED,
      free_text: { text: `${LONG}（改過）` },
    });
    await test.step(String(size.width), async () => {
      await page.setViewportSize(size);
      await openDispute(page, task.id, unit);
      const card = (await arbitrationCard(page).boundingBox())!;
      for (const language of LANGUAGES) {
        await speak(page, language);
        for (const theme of ["light", "dark"]) {
          await page.evaluate((name) => (document.documentElement.dataset.theme = name), theme);
          for (const choice of ["annotator", "reviewer", "neither"] as const) {
            const button = choiceOf(page, 1, choice);
            await button.scrollIntoViewIfNeeded();
            const box = (await button.boundingBox())!;
            expect(box.x).toBeGreaterThanOrEqual(card.x);
            expect(box.x + box.width).toBeLessThanOrEqual(card.x + card.width);
            const cut = await button.evaluate((each) => each.scrollWidth - each.clientWidth);
            expect(cut).toBeLessThanOrEqual(0);
          }
          await expectNoSideScroll(page);
          await expect(rulingButton(page)).toBeInViewport({ ratio: 1 });
        }
      }
      await speak(page, "zh-TW");
      await choose(page, ["reviewer", "annotator"]);
      await rulingButton(page).click();
      await expect(finalCard(page)).toBeVisible();
      await expectNoSideScroll(page);
    });
  }
});

test("只用鍵盤仲裁: chooses, says why and sends, and is led to what he left out", async ({
  browser,
  page: leader,
}) => {
  const { task, units, reviewer, arbiters } = await arbitrated(browser, leader);
  const page = arbiters[0]!;
  const unit = unitAt(units, 1);
  await sendCorrected(reviewer, task.id, unit.unitId, CORRECTED);
  await openDispute(page, task.id, unit);
  const reason = disputes(page).first().getByRole("textbox");
  // From the top of the page to the first reason: how many stops there are is not the point.
  await expect(async () => {
    await page.keyboard.press("Tab");
    await expect(reason).toBeFocused({ timeout: 50 });
  }).toPass({ timeout: 20_000, intervals: [0] });
  await page.keyboard.type("鍵盤寫的理由");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await expect(choiceOf(page, 0, "annotator")).toHaveAttribute("aria-pressed", "true");

  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(told(page)).toHaveText("請完成所有爭議項目的裁定");
  await expect(choiceOf(page, 1, "annotator")).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(choiceOf(page, 1, "reviewer")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("ControlOrMeta+Enter");

  await expect(finalCard(page).getByRole("heading", { level: 3 })).toBeFocused();
  await expect(finalCard(page)).toContainText("仲裁採用標記員答案；仲裁採用審核員答案");
  await expect(finalCard(page)).not.toContainText("鍵盤寫的理由");
});

test("標記員只看到規格准的: nothing of the dispute, the ruling or the reason, in a browser of her own", async ({
  browser,
  page: leader,
}) => {
  const { task, team, units, reviewer, arbiters } = await arbitrated(browser, leader, {
    // The name is on her page, too.
    name: "標記員看到的",
    items: 2,
    records: questions(5),
    beforeRound: ({ id }) => setSampling(leader, id, { samplingValue: 2 }),
  });
  const arbiter = arbiters[0]!;
  const name = team.annotators[0]!.name;
  const { page: hers } = await signedInPerson(browser, team.annotators[0]!);

  /** What her list and her item say in a stage. */
  const seen = async (itemId: string, runType: "dry_run" | "official_run") => {
    const context = { taskId: task.id, runType };
    await openListed(hers, context);
    const list = await listTable(hers).innerText();
    await hers.goto(workspaceAddress(context, itemId));
    await expect(annotationCard(hers)).toBeVisible();
    await expect(hers.getByTestId("ws-lock-notice")).toBeVisible();
    await expect(question(hers).first()).toBeVisible();
    const workspace = await hers.getByTestId("ws-content-scroll").innerText();
    for (const words of [list, workspace]) expect(words).not.toMatch(TELLING);
    return { list, workspace, lock: (await readAnswer(hers, context, itemId)).lock };
  };

  await test.step("the trial round: letter by letter the same, before and after", async () => {
    const unit = units.find(({ annotator }) => annotator.name === name)!;
    const { datasetItemId } = unit.sample;
    await sendCorrected(reviewer, task.id, unit.unitId, CORRECTED, { reason: "CANARY 審核理由" });
    const before = await seen(datasetItemId, "dry_run");
    await sendRuling(arbiter, task.id, unit.unitId, ["annotator", "neither"], {
      reason: "CANARY 裁定理由",
    });
    expect(await seen(datasetItemId, "dry_run")).toEqual(before);
  });

  await test.step("the official run: under review becomes finalized, and nothing more", async () => {
    // The unit that waits for the project leader keeps the round from ending, so another task goes on.
    const other = await arbitrated(browser, leader, {
      name: "標記員看到的正式標記",
      records: questions(5),
      beforeRound: ({ id }) => setSampling(leader, id, { samplingValue: 2 }),
    });
    for (const { unitId } of other.units)
      await sendReview(other.reviewer, other.task.id, unitId, "finalized");
    await startOfficialRun(leader, other.task.id);
    const context = { taskId: other.task.id, runType: "official_run" } as const;
    const { page } = await signedInPerson(browser, other.team.annotators[0]!);
    const [item] = await readOwnItems(page, context);
    await submitAnswer(page, context, item!.datasetItemId, answersTo(BOTH));
    const [unit] = await readUnits(other.reviewer, other.task.id, "official_run");
    await sendCorrected(other.reviewer, other.task.id, unit!.unitId, CORRECTED, {
      runType: "official_run",
    });
    const words = async () => {
      await page.goto(workspaceAddress(context, item!.datasetItemId));
      await expect(page.getByTestId("ws-lock-notice")).toBeVisible();
      await expect(question(page).first()).toBeVisible();
      return page.getByTestId("ws-content-scroll").innerText();
    };
    expect(await words()).toContain("審核中");
    await sendRuling(other.arbiters[0]!, other.task.id, unit!.unitId, ["reviewer", "annotator"], {
      ...{ reason: "CANARY 裁定理由", runType: "official_run" },
    });
    const after = await words();

    expect(after).toContain("已定稿");
    expect(after).not.toMatch(TELLING);
    // Her own answer stands there still, not what was taken in its place.
    expect((await readAnswer(page, context, item!.datasetItemId)).outputs).toEqual(answersTo(BOTH));
  });
});
