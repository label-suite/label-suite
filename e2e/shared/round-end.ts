/**
 * The end of a trial round as its people bring it about (annotation-arbitration
 * design D9): the annotators submit, the reviewer approves, and the platform ends
 * the round itself. It is apart from trial-rounds.ts because it works through the
 * helpers of the annotators and of the reviewers, which use that file.
 */
import type { Page } from "@playwright/test";

import type {
  AnnotationOutputData,
  AnnotationWorkspaceOutputTypeData,
} from "../../frontend/src/api/generated/label-suite.schemas.ts";

import type { TestAccount } from "./accounts.ts";
import { readUnits, sendReview } from "./annotation-review.ts";
import { submitAnswer } from "./annotation-submission.ts";
import { readOwnItems, readWorkspace } from "./annotation-workspace-page.ts";
import { expect } from "./fixtures/index.ts";
import { apiOrigin, useOrigin } from "./task-settings.ts";
import { noteIaaEnded, readOverview, teamOf } from "./trial-rounds.ts";

/** An answer that says nothing about the item: 「無法判定」, or the first label where that is off. */
function anyAnswer({
  key,
  allowsBypass,
  settings,
}: AnnotationWorkspaceOutputTypeData): AnnotationOutputData {
  if (allowsBypass)
    return { outputType: key, value: null, bypassed: true, bypassReason: "測試用的無法判定" };
  const [label] = Array.isArray(settings.label_options)
    ? (settings.label_options as unknown[])
    : [];
  if (typeof label !== "object" || label === null || !("name" in label))
    throw new Error(`no made-up answer for ${key}`);
  return {
    ...{ outputType: key, bypassed: false, bypassReason: "" },
    value: { paths: [[String(label.name)]] },
  };
}

/** A page of `account`'s own that shows nothing: only its session is used. */
async function sessionOf(leaderPage: Page, account: TestAccount): Promise<Page> {
  const browser = leaderPage.context().browser();
  if (browser === null) throw new Error("the leader's browser is gone");
  const origin = await apiOrigin(leaderPage);
  const context = await browser.newContext({ locale: "zh-TW" });
  const page = await context.newPage();
  useOrigin(page, origin);
  const { email, passphrase } = account;
  const answer = await context.request.post(`${origin}/api/v1/sessions`, {
    data: { email, password: passphrase },
  });
  expect(answer.status()).toBe(201);
  return page;
}

/**
 * Ends the running round as its people do: every annotator submits what she has
 * left, the reviewer approves all of it, also what he had disputed, and the
 * platform itself ends the round with the last review; the task then waits for the
 * IAA confirmation. It returns once the computation of the IAA has ended, so that
 * nothing writes over what `setRoundIaa` stores afterwards. Everybody
 * works through the platform with a session of his own. What an annotator had
 * submitted stays as it is.
 *
 * @param leaderPage The project leader's page; it stays where it is.
 * @param taskId The task, whose team {@link addTeam} made.
 */
export async function endRound(leaderPage: Page, taskId: string): Promise<void> {
  const { annotators, reviewer } = teamOf(taskId);
  const context = { taskId } as const;
  for (const annotator of annotators) {
    const page = await sessionOf(leaderPage, annotator);
    const left = (await readOwnItems(page, context)).filter(({ status }) => status !== "submitted");
    if (left.length > 0) {
      const { outputTypes } = await readWorkspace(page, context);
      const answer = outputTypes.map(anyAnswer);
      for (const { datasetItemId } of left)
        await submitAnswer(page, context, datasetItemId, answer);
    }
    await page.context().close();
  }
  const page = await sessionOf(leaderPage, reviewer);
  for (const { unitId, state } of await readUnits(page, taskId)) {
    if (state !== "finalized") await sendReview(page, taskId, unitId, "finalized");
  }
  await page.context().close();
  await expect
    .poll(async () => {
      const { status, rounds } = await readOverview(leaderPage, taskId);
      return [status, rounds.at(-1)?.iaaStatus === "pending"];
    })
    .toEqual(["waiting_iaa_confirmation", false]);
  noteIaaEnded(taskId);
}
