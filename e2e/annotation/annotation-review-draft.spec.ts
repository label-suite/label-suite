/**
 * What a reviewer decided and has not sent, in a real browser with a real back
 * end (annotation-review-unit tasks 9.1 and 9.3; spec 04-02 §決策草稿): it is
 * saved by itself and is there again. Waits are web-first assertions or
 * expect.poll; there is no fixed sleep.
 */
import type { Page } from "@playwright/test";

import type { AnnotationOutputData } from "../../frontend/src/api/generated/label-suite.schemas.ts";
import { OUTPUTS } from "../shared/annotation-answering.ts";
import { TALK_COLUMN, THREAD } from "../shared/annotation-dialogue.ts";
import { DESKTOP, signedInPerson } from "../shared/annotation-list-page.ts";
import {
  LANGUAGES,
  correction,
  decisionButton,
  draftNote,
  expectDecision,
  expectUnit,
  giveUnit,
  openUnit,
  readUnit,
  reviewCards,
  reviewTask,
  savedDecisions,
  unitAt,
  type Language,
} from "../shared/annotation-review.ts";
import { answersTo, submitAnswer } from "../shared/annotation-submission.ts";
import {
  dialogueMarkRows,
  nextButton,
  previousButton,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { member, toast } from "../shared/task-list-page.ts";
import { tab } from "../shared/workspace-tabs.ts";

test.describe.configure({ timeout: 60_000 });

const LABEL = "單一標籤";
const SCORE = "單維度";
const NAMES = { "zh-TW": LABEL, en: "Single Label" } as const;
const BOTH = [OUTPUTS.singleLabel, OUTPUTS.singleDimension] as const;
const NOT_SAVED = {
  "zh-TW": "剛才的決策沒有存下來，重新整理會不見。",
  en: "Your last decision wasn't saved and will be lost if you reload.",
} as const;
const NEWER = {
  "zh-TW": "這個單位在其他分頁已有較新的決策，這次沒有存下來。請重新載入。",
  en: "This unit has newer decisions from another tab, so nothing was saved this time. Please reload.",
} as const;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("審核草稿負責人"));
});

/** The page in the language it is asked for; it is Chinese before. */
async function speak(page: Page, language: Language): Promise<void> {
  if ((await page.locator("html").getAttribute("lang")) !== language)
    await switchLanguage(page, language);
}

test("[04-02-S220] 決策草稿能還原", async ({ browser, page: leaderPage }) => {
  const { page, task, units } = await reviewTask(browser, leaderPage, {
    name: "決策草稿",
    outputs: [OUTPUTS.singleLabel, OUTPUTS.singleDimension],
  });
  const unit = unitAt(units, 1);
  await openUnit(page, task.id, unit);
  await decisionButton(page, LABEL, "approve").click();
  await decisionButton(page, SCORE, "bypass").click();
  await expect
    .poll(() => savedDecisions(page, task.id, unit.unitId))
    .toEqual({ single_label: "accept", single_dimension: "bypass" });

  await page.reload();

  await expectUnit(page, unit);
  await expectDecision(page, LABEL, "approve");
  await expectDecision(page, SCORE, "bypass");
});

test("[04-02-S418] 決策沒存下來會說明", async ({ browser, page: leaderPage }) => {
  const { page, task, units } = await reviewTask(browser, leaderPage, {
    name: "沒存下來",
    outputs: [OUTPUTS.singleLabel],
  });
  const context = page.context();
  for (const [index, language] of LANGUAGES.entries()) {
    const unit = unitAt(units, index + 1);
    await test.step(`(1) the connection is gone, (2) and is back (${language})`, async () => {
      await openUnit(page, task.id, unit);
      await speak(page, language);
      await context.setOffline(true);
      await decisionButton(page, NAMES[language], "approve").click();
      await expect(draftNote(page)).toHaveText(NOT_SAVED[language]);
      await expectDecision(page, NAMES[language], "approve");

      await context.setOffline(false);
      await expect(draftNote(page)).toHaveCount(0);
      expect(await savedDecisions(page, task.id, unit.unitId)).toEqual({ single_label: "accept" });
      await page.reload();
      await expectUnit(page, unit);
      await expectDecision(page, NAMES[language], "approve");
    });

    await test.step(`(3) another window saved something else (${language})`, async () => {
      const third = unitAt(units, index + 3);
      await openUnit(page, task.id, third);
      await speak(page, language);
      const other = await context.newPage();
      await other.setViewportSize(DESKTOP);
      await openUnit(other, task.id, third);
      await speak(other, language);
      await decisionButton(other, NAMES[language], "bypass").click();
      const saved = () => savedDecisions(page, task.id, third.unitId);
      await expect.poll(saved).toEqual({ single_label: "bypass" });

      await decisionButton(page, NAMES[language], "approve").click();

      await expect(draftNote(page)).toHaveText(NEWER[language]);
      await expectDecision(page, NAMES[language], "approve");
      expect(await saved()).toEqual({ single_label: "bypass" });
      await other.close();
    });
  }
});

test("開著的時候改派: a decision on a unit that is another's by now is not saved and does not stay", async ({
  browser,
  page: leaderPage,
}) => {
  const { page, task, team, units } = await reviewTask(browser, leaderPage, {
    name: "改派",
    outputs: BOTH,
    items: 4,
    team: { arbiter: true },
  });
  const unit = unitAt(units, 1);
  await openUnit(page, task.id, unit);
  giveUnit(task.id, unit.unitId, team.arbiter!);

  await page.keyboard.press("a");

  await expect(page.getByTestId("ws-cannot-review")).toContainText("無法送出審核決策");
  await expect(page.getByTestId("ws-cannot-review").getByRole("heading")).toBeFocused();
  await expect(reviewCards(page)).toHaveCount(0);
  await expect(page.getByTestId("ws-decision-row")).toHaveCount(0);
  await expect(page.getByTestId("ws-readonly-answers")).toContainText("neutral");
  const { page: colleague } = await signedInPerson(browser, team.arbiter!);
  expect(await savedDecisions(colleague, task.id, unit.unitId)).toEqual({});
});

test("開著的時候標記員改了答案: the page stays as it is, and a reload has the new answer and only the decisions on the rest", async ({
  browser,
  page: leaderPage,
}) => {
  const { page, task, team, units } = await reviewTask(browser, leaderPage, {
    name: "改了答案",
    outputs: BOTH,
  });
  const unit = unitAt(units, 1);
  await openUnit(page, task.id, unit);
  await decisionButton(page, LABEL, "approve").click();
  const annotator = team.annotators.find(({ name }) => name === unit.annotator.name)!;
  const hers = await signedInPerson(browser, annotator);
  const changed = answersTo(BOTH).map((each): AnnotationOutputData =>
    each.outputType === "single_label" ? { ...each, value: { paths: [["negative"]] } } : each,
  );
  await submitAnswer(hers.page, { taskId: task.id }, unit.sample.datasetItemId, changed);

  await tab(page, "儀表板").click();
  await expect(page.getByTestId("ws-root")).toHaveCount(0);
  const read = page.waitForResponse(
    (response) => new URL(response.url()).pathname.endsWith(`/${unit.unitId}`) && response.ok(),
  );
  await tab(page, `審核 ${task.name}`).click();
  expect(await (await read).text()).toContain("negative");
  await expectUnit(page, unit);
  const original = reviewCards(page).first().getByTestId("ws-original-answer");
  await expect(original).toContainText("neutral");
  await expectDecision(page, LABEL, "approve");
  await expect(toast(page)).toHaveCount(0);
  await decisionButton(page, SCORE, "modify").click();
  await expect
    .poll(async () => (await readUnit(page, task.id, unit.unitId)).draft)
    .toMatchObject({ outdatedCount: 1, decisions: [{ outputType: "single_dimension" }] });

  await page.reload();

  await expectUnit(page, unit);
  await expect(toast(page)).toContainText("標記員改過答案，有 1 項決策要重新做。");
  await expect(original).toContainText("negative");
  await expectDecision(page, LABEL, null);
  await expectDecision(page, SCORE, "modify");
});

test("對話串改一則再重新整理: the correction is there after another unit and gone after a reload, with its decision", async ({
  browser,
  page: leaderPage,
}) => {
  const outputs = [OUTPUTS.entity, OUTPUTS.relation];
  const mark = (utterance: number, text: string, start: number) => {
    return { text, start, end: start + text.length, utterance };
  };
  const answer: AnnotationOutputData[] = [
    {
      outputType: "entity_recognition",
      value: {
        spans: [
          { ...mark(1, "台積電", 0), label: "ORG" },
          { ...mark(2, "台北", 1), label: "LOC" },
        ],
      },
      bypassed: false,
      bypassReason: "",
    },
    {
      outputType: "relation_identification",
      value: {
        triples: [
          {
            subject: mark(1, "台積電", 0),
            relation: mark(2, "在", 0),
            object: mark(2, "台北", 1),
            type: "located_in",
          },
        ],
      },
      bypassed: false,
      bypassReason: "",
    },
  ];
  const { page, task, units } = await reviewTask(browser, leaderPage, {
    name: "對話串",
    outputs,
    records: Array.from({ length: 3 }, () => ({
      [TALK_COLUMN]: [
        { who: "王小明", turn_no: "1", say: "台積電在哪裡" },
        { who: "Lin", turn_no: "2", say: "在台北，不在台南", reply_to: "1" },
      ],
    })),
    roles: { [TALK_COLUMN]: "input" },
    thread: THREAD,
    answers: () => answer,
  });
  const unit = unitAt(units, 1);
  await openUnit(page, task.id, unit);
  const original = reviewCards(page).first().getByTestId("ws-original-answer").first();
  await expect(original).toContainText("ORG「台積電」#1 (0, 3)");
  const rows = dialogueMarkRows(correction(page));
  await expect(rows).toHaveCount(2);

  await rows.filter({ hasText: "台北" }).getByRole("button", { name: /刪除/ }).click();
  await expect(rows).toHaveCount(1);
  await decisionButton(page, "實體辨識", "modify").click();
  await decisionButton(page, "關係識別", "approve").click();
  const saved = () => savedDecisions(page, task.id, unit.unitId);
  await expect.poll(saved).toMatchObject({ entity_recognition: "modify" });
  await nextButton(page).click();
  await expectUnit(page, unitAt(units, 2));
  await previousButton(page).click();
  await expectUnit(page, unit);
  await expect(rows).toHaveCount(1);
  await expectDecision(page, "實體辨識", "modify");

  // The browser asks first: a correction is in this tab only.
  page.once("dialog", (dialog) => {
    void dialog.accept();
  });
  await page.reload();

  await expectUnit(page, unit);
  await expect(toast(page)).toContainText("偵測到直接修正的內容因重新整理而遺失");
  await expect(rows).toHaveCount(2);
  await expectDecision(page, "實體辨識", null);
});
