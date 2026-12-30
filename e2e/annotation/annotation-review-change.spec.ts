/**
 * What a review that was sent leaves behind, in a real browser with a real back
 * end (annotation-review-submission task 9.2; spec 04-02 §當事審核員重入爭議單位,
 * §審核狀態軌, §作答被鎖住的兩種情況): the reviewer changes his mind, is taken off
 * the task, works at every width or with the keyboard alone, and the annotator
 * sees what has become of her answer. Waits are web-first assertions or
 * expect.poll; there is no fixed sleep.
 */
import type { Locator, Page } from "@playwright/test";

import { createAccount } from "../shared/accounts.ts";
import { OUTPUTS } from "../shared/annotation-answering.ts";
import { DESKTOP, PHONE, TABLET, signedInPerson } from "../shared/annotation-list-page.ts";
import {
  LANGUAGES,
  consequence,
  correction,
  decide,
  decisionButton,
  finalCard,
  openUnit,
  ownReviewCard,
  readUnit,
  readUnits,
  reviewCards,
  reviewTask,
  sendButton,
  sendReview,
  unitAddress,
  unitAt,
  type Language,
} from "../shared/annotation-review.ts";
import {
  addRole,
  answersTo,
  readAnswer,
  removeRole,
  submitAnswer,
} from "../shared/annotation-submission.ts";
import {
  annotationCard,
  openToAnswer,
  readOwnItems,
  saveButton,
  saveState,
  submitButton,
  workspaceAddress,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { expectNoSideScroll, member, toast } from "../shared/task-list-page.ts";
import { setTaskMember } from "../shared/tasks.ts";
import { endRound } from "../shared/round-end.ts";
import { setSampling, startOfficialRun } from "../shared/trial-rounds.ts";

test.describe.configure({ timeout: 60_000 });

const BOTH = [OUTPUTS.singleLabel, OUTPUTS.freeText] as const;
const LABEL = "單一標籤";
const TEXT = "自由文字";
const CHANGE = "修改我的審核";
const REASON = "CANARY 語氣是反諷";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("修改審核負責人"));
});

async function speak(page: Page, language: Language): Promise<void> {
  if ((await page.locator("html").getAttribute("lang")) !== language)
    await switchLanguage(page, language);
}
const told = (page: Page) => toast(page).locator("[data-slot=toast-text]");

/** Corrects the label, says why, approves the text and sends it: the unit is in dispute. */
async function disputeOnScreen(page: Page): Promise<void> {
  await decide(page, LABEL, "modify");
  await correction(page).getByRole("button", { name: "positive" }).click();
  await reviewCards(page).first().getByRole("textbox", { name: "理由（選填）" }).fill(REASON);
  await decide(page, TEXT, "approve");
  await sendButton(page).click();
  await expect(told(page)).toHaveText("審核已送出");
}

/** Opens the unit's way and expects its sentence, and what is walked and what is not. */
async function expectWay(
  page: Page,
  words: string | null,
  nodes: readonly string[],
  walked: readonly string[],
): Promise<void> {
  await page.getByTestId("ws-flow-trigger").click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toBeVisible();
  if (words === null) await expect(drawer.getByTestId("ws-flow-route")).toHaveCount(0);
  else await expect(drawer.getByTestId("ws-flow-route")).toHaveText(words);
  const looks = drawer.getByTestId("review-track-node");
  for (const [index, look] of nodes.entries())
    await expect(looks.nth(index)).toHaveAttribute("data-state", look);
  await expect(drawer.locator('[data-testid=review-track-branch][data-state="done"]')).toHaveText([
    ...walked,
  ]);
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
}

test("[04-02-S244] 當事人改判為全部通過就定稿: what he sent is there to begin with, and the way says how it went", async ({
  browser,
  page: leader,
}) => {
  const { page, task, units } = await reviewTask(browser, leader, { name: "改判", outputs: BOTH });
  const unit = unitAt(units, 1);
  await openUnit(page, task.id, unit);
  await expectWay(page, "此單位目前待審，尚未決定後續路線。", ["current", "todo", "todo"], []);
  await disputeOnScreen(page);

  await page.goto(unitAddress(task.id, unit));
  await expect(ownReviewCard(page)).toContainText("單一標籤：修正（修正值：positive）");
  await expect(ownReviewCard(page)).toContainText(REASON);
  await expect(sendButton(page)).toHaveCount(0);
  await expectWay(page, null, ["todo", "current", "todo"], []);
  await ownReviewCard(page).getByRole("button", { name: CHANGE }).click();
  const first = reviewCards(page).first();
  await expect(first).toBeFocused();
  await expect(first.getByTestId("ws-original-answer")).toContainText("neutral");
  await expect(correction(page).getByRole("button", { name: "positive" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(first.getByRole("textbox", { name: "理由（選填）" })).toHaveValue(REASON);
  await expect(consequence(page)).toHaveText("送出後進入爭議池，待仲裁定案");
  await correction(page).getByRole("button", { name: "neutral" }).click();
  await decide(page, LABEL, "approve");
  await expect(consequence(page)).toHaveText(/^送出後即定稿/);

  await sendButton(page).click();

  await expect(finalCard(page)).toBeVisible();
  await expect(finalCard(page).getByTestId("ws-finalized-trace-row")).toHaveText(
    /^單一標籤.*標記 A.*審核 B（修正）.*審核 B（通過）$/,
  );
  await expect(finalCard(page)).not.toContainText("定稿依據");
  // A reason is his and the annotator's to know, and never on the card.
  await expect(finalCard(page)).not.toContainText(REASON);
  await expectWay(
    page,
    "此單位經由「修正或無法裁決」進入爭議，審核員改判為全部通過後定稿。",
    ["done", "done", "current"],
    ["修正或無法裁決"],
  );
  const { state, route } = await readUnit(page, task.id, unit.unitId);
  expect({ state, route }).toEqual({ state: "finalized", route: "revised" });
});

test("離冊的人看得到自己送出的審核: taken off the task, and back on it without the unit", async ({
  browser,
  page: leader,
}) => {
  const { page, task, team, units } = await reviewTask(browser, leader, {
    name: "離冊",
    outputs: BOTH,
  });
  const unit = unitAt(units, 1);
  await openUnit(page, task.id, unit);
  await disputeOnScreen(page);
  // Somebody else has to be there to review before he can be taken off.
  await addRole(leader, task.id, createAccount({ name: "另一位審核員" }), "reviewer");
  await removeRole(leader, task.id, team.reviewer, "reviewer");

  const expectCard = async (why: Record<Language, string>) => {
    for (const language of LANGUAGES) {
      await page.goto(unitAddress(task.id, unit));
      await expect(page.getByTestId("ws-cannot-review")).toBeVisible();
      await speak(page, language);
      await expect(page.getByTestId("ws-cannot-review")).toContainText(why[language]);
      const card = ownReviewCard(page);
      await expect(card.getByRole("heading", { level: 3 })).toHaveText(
        language === "en"
          ? "You already submitted a decision on this unit"
          : "你已送出此單位的審核決策",
      );
      await expect(card).toContainText("positive");
      await expect(card).toContainText(REASON);
      await expect(card.getByRole("button")).toHaveCount(0);
      await expect(page.getByTestId("ws-readonly-answers")).toHaveCount(0);
      await expect(sendButton(page)).toHaveCount(0);
    }
    await speak(page, "zh-TW");
  };
  await test.step("(1) he is a reviewer, but not on the roster", async () => {
    // No page gives a role back without the roster; this is what is left of an older roster.
    setTaskMember(task.id, team.reviewer, { role: "reviewer", status: "active" });
    await expectCard({
      "zh-TW": "你已不在本任務的審核員名冊中",
      en: "You are no longer on this task's reviewer roster.",
    });
  });
  await test.step("(2) he was added again, and the unit is not his", async () => {
    setTaskMember(task.id, team.reviewer, { role: "reviewer", status: "removed" });
    await addRole(leader, task.id, team.reviewer, "reviewer");
    await expectCard({
      "zh-TW": "這個審核單位未指派給你，可檢視內容但無法送出審核決策。",
      en: "This review unit is not assigned to you.",
    });
  });
});

/** Expects parts to be whole on the screen, and none of them over another. */
async function expectApart(page: Page, parts: readonly Locator[]): Promise<void> {
  const boxes = [];
  for (const part of parts) {
    await expect(part).toBeInViewport({ ratio: 1 });
    const box = (await part.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    boxes.push(box);
  }
  for (const [index, box] of boxes.slice(1).entries())
    expect(boxes[index]!.x + boxes[index]!.width).toBeLessThanOrEqual(box.x);
}

test("三種寬度都送得完: and at 1024, with a finger's reach of everything", async ({
  browser,
  page: leader,
}) => {
  test.slow();
  const { page, task, units } = await reviewTask(browser, leader, {
    name: "每一種寬度",
    outputs: BOTH,
    items: 4,
  });
  const sizes = [PHONE, TABLET, { width: 1024, height: 768 }, DESKTOP];
  for (const [index, size] of sizes.entries()) {
    await test.step(String(size.width), async () => {
      await page.setViewportSize(size);
      const [approved, disputed] = [unitAt(units, index * 2 + 1), unitAt(units, index * 2 + 2)];
      await openUnit(page, task.id, approved);
      await decide(page, LABEL, "approve");
      await decide(page, TEXT, "approve");
      await expectApart(page, [consequence(page), sendButton(page)]);
      await expectNoSideScroll(page);
      await sendButton(page).click();
      await expect(finalCard(page)).toBeVisible();
      await expectNoSideScroll(page);

      await openUnit(page, task.id, disputed);
      await decide(page, LABEL, "bypass");
      await decide(page, TEXT, "approve");
      await sendButton(page).click();
      await expect(told(page)).toHaveText("審核已送出");
      await page.goto(unitAddress(task.id, disputed));
      await expectNoSideScroll(page);
      await ownReviewCard(page).getByRole("button", { name: CHANGE }).click();
      await expect(page.getByRole("button", { name: "取消，維持原決策" })).toBeVisible();
      await expectNoSideScroll(page);
      await decide(page, LABEL, "approve");
      await sendButton(page).click();
      await expect(finalCard(page)).toBeVisible();
      await expectNoSideScroll(page);
    });
  }
});

/** Presses Tab until `target` has the focus. */
async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let presses = 0; presses < 60; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error("Tab does not lead there");
}

test("只用鍵盤送出: a review, a change of it and what stands on the card", async ({
  browser,
  page: leader,
}) => {
  const { page, task, units } = await reviewTask(browser, leader, {
    name: "只用鍵盤",
    outputs: BOTH,
  });
  const unit = unitAt(units, 1);
  await openUnit(page, task.id, unit);
  await tabTo(page, decisionButton(page, LABEL, "bypass"));
  await page.keyboard.press("Space");
  await tabTo(page, decisionButton(page, TEXT, "approve"));
  await page.keyboard.press("Enter");
  await tabTo(page, sendButton(page));
  await page.keyboard.press("Enter");
  await expect(told(page)).toHaveText("審核已送出");

  await page.goto(unitAddress(task.id, unit));
  await tabTo(page, ownReviewCard(page).getByRole("button", { name: CHANGE }));
  await page.keyboard.press("Enter");
  await expect(reviewCards(page).first()).toBeFocused();
  await page.keyboard.press("a");
  await page.keyboard.press("ControlOrMeta+Enter");

  await expect(finalCard(page).getByRole("heading", { level: 3 })).toBeFocused();
  const chain = finalCard(page).getByTestId("ws-finalized-trace-row");
  await tabTo(page, chain);
  await expect(page.getByRole("tooltip")).toContainText(/審核員 · .+ · \d{4}-\d\d-\d\d \d\d:\d\d/);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await expect(chain).toBeFocused();
});

const LOCKED = {
  inReview: {
    "zh-TW": {
      title: "此標記已進入審核",
      text: "審核員已開始處理這筆作答，內容已鎖定，無法再修改或送出。",
      state: "審核中，不再自動儲存",
    },
    en: {
      title: "This annotation is under review",
      text: "A reviewer has started working on this answer. The content is locked and can no longer be edited or submitted.",
      state: "Under review — autosave stopped.",
    },
  },
  finalized: {
    "zh-TW": {
      title: "此標記結果已定稿",
      text: "作答內容已鎖定，無法再修改或送出。如有問題請聯絡專案負責人。",
      state: "已定稿，不再自動儲存",
    },
    en: {
      title: "This annotation is finalized",
      text: "Answers are locked and can no longer be edited or submitted. Contact the project leader if you have a question.",
      state: "Finalized — autosave stopped.",
    },
  },
} as const;

/** Expects an item of hers to be locked for exactly that reason, and nothing said of the review itself. */
async function expectLocked(page: Page, address: string, lock: keyof typeof LOCKED): Promise<void> {
  for (const language of LANGUAGES) {
    await page.goto(address);
    await expect(page.getByTestId("ws-lock-notice")).toBeVisible();
    await speak(page, language);
    const { title, text, state } = LOCKED[lock][language];
    const notice = page.getByRole("note", { name: title });
    await expect(notice).toContainText(text);
    await expect(saveState(page)).toHaveText(state);
    for (const button of [saveButton(page), submitButton(page)])
      await expect(button).toHaveAttribute("aria-disabled", "true");
    for (const part of [notice, saveState(page)])
      await expect(part).not.toContainText(
        /爭議|仲裁|例外|修正|無法裁決|反諷|測試審核員|disput|arbitrat|exception|adjudicat/i,
      );
    await expect(page.locator("body")).not.toContainText(REASON);
  }
  await speak(page, "zh-TW");
}

test("標記員在另一個瀏覽器看到鎖定: a review sent on the screen, in the trial round and in the official run", async ({
  browser,
  page: leader,
}) => {
  test.slow();
  const { page, task, team, units } = await reviewTask(browser, leader, {
    name: "看到鎖定",
    outputs: BOTH,
    items: 2,
    records: Array.from({ length: 5 }, (_, index) => ({ message: `第 ${String(index)} 句` })),
    beforeRound: ({ id }) => setSampling(leader, id, { samplingValue: 2 }),
  });
  const { page: hers } = await signedInPerson(browser, team.annotators[0]!);
  const own = units.filter(({ annotator }) => annotator.name === team.annotators[0]!.name);
  const addressOf = ({ sample }: (typeof units)[number]) =>
    workspaceAddress({ taskId: task.id }, sample.datasetItemId);
  await test.step("the trial round: in dispute and finalized look the same", async () => {
    await openUnit(page, task.id, own[0]!);
    await disputeOnScreen(page);
    await openUnit(page, task.id, own[1]!);
    await decide(page, LABEL, "approve");
    await decide(page, TEXT, "approve");
    await sendButton(page).click();
    await expect(finalCard(page)).toBeVisible();
    await expectLocked(hers, addressOf(own[0]!), "inReview");
    await expectLocked(hers, addressOf(own[1]!), "inReview");
  });
  await test.step("the official run: finalized comes before under review", async () => {
    await endRound(leader, task.id);
    await startOfficialRun(leader, task.id);
    const context = { taskId: task.id, runType: "official_run" } as const;
    const items = await readOwnItems(hers, context);
    for (const { datasetItemId } of items)
      await submitAnswer(hers, context, datasetItemId, answersTo(BOTH));
    const official = await readUnits(page, task.id, "official_run");
    const unitOf = (itemId: string) =>
      official.find(
        ({ sample, annotator }) =>
          sample.datasetItemId === itemId && annotator.name === team.annotators[0]!.name,
      )!;
    const [disputed, finalized] = [items[0]!.datasetItemId, items[1]!.datasetItemId];
    // The second one was in dispute first, so both reasons hold at once.
    for (const id of [disputed, finalized])
      await sendReview(page, task.id, unitOf(id).unitId, "disputed", "official_run");
    await sendReview(page, task.id, unitOf(finalized).unitId, "finalized", "official_run");
    await expectLocked(hers, workspaceAddress(context, disputed), "inReview");
    await expectLocked(hers, workspaceAddress(context, finalized), "finalized");
  });
});

test("自己還沒送出就沒有鎖，送出之後才定稿的照樣寫入: others' units of the item are reviewed already", async ({
  browser,
  page: leader,
}) => {
  const { page, task, team } = await reviewTask(browser, leader, {
    name: "三位標記員",
    outputs: BOTH,
    items: 1,
    team: { annotators: 3 },
    beforeRound: ({ id }) => setSampling(leader, id, { samplingValue: 1, minAnnotators: 3 }),
    submitting: 2,
  });
  const context = { taskId: task.id };
  const before = await readUnits(page, task.id);
  expect(before).toHaveLength(2);
  await sendReview(page, task.id, unitAt(before, 1).unitId, "disputed");
  await sendReview(page, task.id, unitAt(before, 2).unitId, "finalized");
  const { page: hers } = await signedInPerson(browser, team.annotators[2]!);
  const [item] = await readOwnItems(hers, context);
  const itemId = item!.datasetItemId;
  await openToAnswer(hers, workspaceAddress(context, itemId));
  await expect(hers.getByTestId("ws-lock-notice")).toHaveCount(0);
  await annotationCard(hers).getByRole("button", { name: "negative" }).click();
  await annotationCard(hers).getByRole("textbox").fill("第三個人的摘要");

  await submitButton(hers).click();

  await expect(told(hers)).toHaveText("標記已送出");
  const stored = await readAnswer(hers, context, itemId);
  const mine = (await readUnits(page, task.id)).find(
    ({ unitId }) => !before.some((unit) => unit.unitId === unitId),
  )!;
  await openUnit(page, task.id, mine);
  await decide(page, LABEL, "approve");
  await decide(page, TEXT, "approve");
  await sendButton(page).click();
  await expect(finalCard(page)).toContainText("第三個人的摘要");
  expect((await readAnswer(hers, context, itemId)).outputs).toEqual(stored.outputs);
});
