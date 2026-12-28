/**
 * What a reviewer decided and has not sent, in a real browser with a real back
 * end (annotation-review-unit tasks 9.1 and 9.3; spec 04-02 §決策草稿): it is
 * saved by itself and is there again. Waits are web-first assertions or
 * expect.poll; there is no fixed sleep.
 */
import { OUTPUTS } from "../shared/annotation-answering.ts";
import { DESKTOP } from "../shared/annotation-list-page.ts";
import {
  decisionButton,
  expectDecision,
  expectUnit,
  openUnit,
  reviewTask,
  savedDecisions,
  unitAt,
} from "../shared/annotation-review.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { member } from "../shared/task-list-page.ts";

const LABEL = "單一標籤";
const SCORE = "單維度";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("審核草稿負責人"));
});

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
