/**
 * What a dialogue starts with, against the real back end (dialogue-answering
 * task 10.4; spec 04-02 §對話串資料的整合預覽 第 13, 17, 19–21 條, §預填; 03-02
 * §從資料集帶入預設值 第 15 條): which column may prefill, which turn a mark
 * belongs to, and that what has no place is stored and submitted as it came.
 * No page can declare a prefill column yet, so a helper writes it into the
 * draft. Waits are web-first assertions.
 */
import type { Browser, Page, Response } from "@playwright/test";

import {
  OUTPUTS,
  PREFILLS,
  SENTENCE,
  answeringTask,
  questions,
  readItem,
  type AnsweringTask,
} from "../shared/annotation-answering.ts";
import {
  THREAD,
  dialogueTask,
  openTalk,
  turnText,
  type DialogueTask,
  type TalkTurn,
} from "../shared/annotation-dialogue.ts";
import { DESKTOP, signedInPerson } from "../shared/annotation-list-page.ts";
import {
  SAVED_AT,
  annotationCard,
  answerBlock,
  bypassTick,
  dialogueMarkRows,
  markNotes,
  markRows,
  progressText,
  reasonBox,
  saveButton,
  saveState,
  submitButton,
  tripleRows,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { apiOrigin, csrfOf, dataOf, readSettings, settingsApi } from "../shared/task-settings.ts";
import { member } from "../shared/task-list-page.ts";

const ENTITY = "實體辨識";
const SEQUENCE = "序列標註";
const UNIFIED = "整合預覽";
const TALK: readonly TalkTurn[] = [
  { who: "Lin", turn_no: "1", reply_to: null, say: "第一則：台積電開會" },
  { who: "客服", turn_no: "2", reply_to: null, say: "第二則：好" },
];
const KNOWN = [{ start: 0, end: 2, label: "ORG", utterance: "1", note: "CANARY-note" }];

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("對話串負責人"));
});

/** Makes a task of dialogues and signs its first annotator in. */
async function asAnnotator(
  browser: Browser,
  leaderPage: Page,
  task: DialogueTask,
): Promise<{ page: Page; taskId: string }> {
  const { task: made, team } = await dialogueTask(leaderPage, task);
  const { page } = await signedInPerson(browser, team.annotators[0]!);
  return { page, taskId: made.id };
}

/** Collects every answer of the platform until the function it returns is called. */
function listen(page: Page): () => Promise<string> {
  const answers: Promise<string>[] = [];
  const collect = (response: Response) => {
    if (response.url().includes("/api/v1/")) answers.push(response.text().catch(() => ""));
  };
  page.on("response", collect);
  return async () => {
    page.off("response", collect);
    return (await Promise.all(answers)).join("\n");
  };
}

/** Nothing is brought in, and neither the page nor an answer has anything of `column`. */
async function expectNothingOf(
  page: Page,
  taskId: string,
  itemId: string,
  column: string,
  answers: string,
): Promise<void> {
  const card = annotationCard(page);
  await expect(card).toBeVisible();
  await expect(card.getByTestId("sequence-span")).toHaveCount(0);
  await expect(dialogueMarkRows(card)).toHaveCount(0);
  await expect(tripleRows(card)).toHaveCount(0);
  await expect(card.getByTestId("prefill-error-list")).toHaveCount(0);
  await expect(card).not.toContainText(/預填|預標記|未帶入/);
  const item = await readItem(page, taskId, itemId);
  expect(item.prefills).toEqual([]);
  // The settings of an output type may use the same word, so the name is looked for in the item.
  for (const text of [JSON.stringify(item), await page.content()])
    expect(text).not.toMatch(new RegExp(`["'>]${column}["'<]`));
  for (const text of [answers, await page.content()]) expect(text).not.toContain("CANARY-");
}

test("[04-02-S132] 不從輸出欄位預填實體: triples in an output column are not brought in", async ({
  browser,
  page: leader,
}) => {
  const { page, taskId } = await asAnnotator(browser, leader, {
    outputs: [OUTPUTS.entity, OUTPUTS.relation],
    talks: [TALK],
    outputColumns: ["known"],
    more: () => ({ known: PREFILLS.triples.map((each) => ({ ...each, note: "CANARY-note" })) }),
  });
  const heard = listen(page);
  const itemId = await openTalk(page, taskId, "第一則");

  await expect(answerBlock(page, UNIFIED).getByTestId("dialogue-thread-row")).toHaveCount(2);
  await expectNothingOf(page, taskId, itemId, "known", await heard());
});

/** Saves the draft's basic settings without a use for `column`, as its leader may. */
async function takeUseAway(leader: Page, taskId: string, column: string): Promise<void> {
  const { revision, ...stored } = await readSettings(leader, taskId);
  const { [column]: _, ...fieldRoles } = stored.fieldRoles as Record<string, string>;
  const { name, categories, inputType, outputTypes, listTitle, threadFields } = stored;
  const response = await leader
    .context()
    .request.put(`${await apiOrigin(leader)}${settingsApi(taskId, "task-basic-info")}`, {
      headers: { "X-CSRF-Token": await csrfOf(leader) },
      data: {
        revision,
        acknowledgeResets: false,
        name,
        categories,
        inputType,
        outputTypes,
        listTitle,
        threadFields,
        fieldRoles,
      },
    });
  await dataOf(response);
}

/** A question that is a text and one that is a dialogue, each with one more column. */
const INPUTS = [
  { name: "a text", words: SENTENCE },
  { name: "a dialogue", words: "第一則" },
] as const;

/** Makes the task of one of {@link INPUTS} and signs its annotator in. */
async function withColumn(
  browser: Browser,
  leader: Page,
  name: (typeof INPUTS)[number]["name"],
  column: string,
  task: Omit<AnsweringTask, "name" | "records"> = { outputs: [OUTPUTS.entity] },
): Promise<{ page: Page; taskId: string }> {
  const more = () => ({ [column]: KNOWN });
  if (name === "a dialogue") return asAnnotator(browser, leader, { ...task, talks: [TALK], more });
  const { task: made, team } = await answeringTask(leader, {
    ...task,
    name: "一段文字",
    records: questions(3, more),
  });
  const { page } = await signedInPerson(browser, team.annotators[0]!);
  return { page, taskId: made.id };
}

for (const { name, words } of INPUTS) {
  test(`[04-02-S133] 預填只讀宣告的欄位: one that is only called entities, over ${name}`, async ({
    browser,
    page: leader,
  }) => {
    const { page, taskId } = await withColumn(browser, leader, name, "entities");
    const heard = listen(page);
    const itemId = await openTalk(page, taskId, words);

    await expectNothingOf(page, taskId, itemId, "entities", await heard());
  });

  test(`[04-02-S135] 宣告欄位沒有用途也不預填: over ${name}`, async ({ browser, page: leader }) => {
    const { page, taskId } = await withColumn(browser, leader, name, "known", {
      outputs: [OUTPUTS.entity],
      declared: { [OUTPUTS.entity.type]: "known" },
      beforeRound: (task) => takeUseAway(leader, task.id, "known"),
    });
    // It is still declared; only its use is gone.
    const heard = listen(page);
    const itemId = await openTalk(page, taskId, words);

    await expectNothingOf(page, taskId, itemId, "known", await heard());
  });
}

test("[04-02-S330] 字串輸入由輸出欄位預填實體", async ({ browser, page: leader }) => {
  const { task, team } = await answeringTask(leader, {
    name: "一段文字",
    outputs: [OUTPUTS.entity, OUTPUTS.relation],
    outputColumns: ["known"],
    records: questions(3, () => ({ known: PREFILLS.spans })),
  });
  const { page } = await signedInPerson(browser, team.annotators[0]!);
  await openTalk(page, task.id, SENTENCE);
  const block = answerBlock(page, UNIFIED);

  await expect(block.getByTestId("sequence-span")).toHaveText(["台積電"]);
  await expect(markRows(block)).toHaveText(["ORG台積電(1, 4)刪除"]);
});

test.describe("定位不到的實體", () => {
  const unplaced: DialogueTask = {
    outputs: [OUTPUTS.entity],
    declared: { [OUTPUTS.entity.type]: "known" },
    talks: ["甲", "乙"].map((name) => [
      { who: "Lin", turn_no: "1", reply_to: null, say: `${name}：台北和高雄` },
      { who: "客服", turn_no: "2", reply_to: null, say: "台北到高雄" },
      { who: "Lin", turn_no: "3", reply_to: null, say: "高雄回台北" },
    ]),
    more: () => ({
      known: [
        { label: "LOC", text: "台北", utterance: "2" },
        { label: "LOC", text: "高雄" },
      ],
    }),
  };
  /** The two as they came, and what is stored of them. */
  const stored = [
    { label: "LOC", text: "台北", utterance: 2 },
    { label: "LOC", text: "高雄" },
  ];

  /** Opens an item nobody saved and finds the two in the list, not drawn. */
  async function openUntouched(browser: Browser, leader: Page) {
    const { page, taskId } = await asAnnotator(browser, leader, unplaced);
    const itemId = await openTalk(page, taskId, "台北和高雄");
    const block = answerBlock(page, ENTITY);
    await expect(dialogueMarkRows(block)).toHaveText(["LOC台北(#2)刪除", "LOC高雄刪除"]);
    await expect(block.getByTestId("sequence-span")).toHaveCount(0);
    await expect(markNotes(block)).toHaveText("有 2 個標記無法定位到單一發言位置，未標示");
    return { page, taskId, itemId, block };
  }

  test("[04-02-S440] 定位不到的實體照樣存", async ({ browser, page: leader }) => {
    const { page, taskId, itemId, block } = await openUntouched(browser, leader);
    await saveButton(page).click();
    await expect(saveState(page)).toHaveText(SAVED_AT);

    const { answer } = await readItem(page, taskId, itemId);
    expect(answer.status).toBe("saved");
    expect(answer.outputs![0]!.value).toEqual({ spans: stored });
    await page.reload();
    await expect(dialogueMarkRows(block)).toHaveText(["LOC台北(#2)刪除", "LOC高雄刪除"]);
  });

  test("[04-02-S467] 定位不到的實體照樣送出: an item nobody saved before", async ({
    browser,
    page: leader,
  }) => {
    const { page, taskId, itemId } = await openUntouched(browser, leader);
    await expect(saveState(page)).toHaveText("尚未儲存");
    await submitButton(page).click();
    await expect(progressText(page)).toContainText(/^1 \//);

    const { answer } = await readItem(page, taskId, itemId);
    expect(answer.status).toBe("submitted");
    expect(answer.outputs![0]!.value).toEqual({ spans: stored });
  });
});

test("[04-02-S447] 沒設定對話串欄位時用無法判定送出", async ({ browser, page: leader }) => {
  const { page, taskId } = await asAnnotator(browser, leader, {
    outputs: [OUTPUTS.sequence],
    // One more item, so that she stays in the workspace once this one is submitted.
    talks: [TALK, TALK],
    thread: null,
  });
  const itemId = await openTalk(page, taskId, "第一則");
  const block = answerBlock(page, SEQUENCE);
  await expect(block.getByRole("note")).toHaveText(
    "還沒設定對話串欄位，不能在這裡標記。請勾選「無法判定 (Bypass)」並在理由寫明，再回報專案負責人。",
  );
  await bypassTick(block).click();
  await reasonBox(block).fill("還沒設定對話串欄位");
  await submitButton(page).click();
  await expect(progressText(page)).toContainText(/^1 \//);

  const { answer } = await readItem(page, taskId, itemId);
  expect(answer).toMatchObject({
    status: "submitted",
    outputs: [{ value: null, bypassed: true, bypassReason: "還沒設定對話串欄位" }],
  });
});

test("[03-02-S280] 預標記以發言編號寫屬於哪一則", async ({ browser, page: leader }) => {
  const talk = (name: string, numbers: readonly (string | number | undefined)[]) =>
    numbers.map((turn_no, index) => ({
      who: "Lin",
      turn_no,
      reply_to: null,
      say: ["甲乙丙丁戊", "今天天氣很好", name][index]!,
    }));
  const task = (cases: readonly { talk: TalkTurn[]; utterance: string }[]): DialogueTask => ({
    outputs: [OUTPUTS.sequence],
    outputColumns: ["known"],
    talks: cases.map((each) => each.talk),
    // Each record is there twice, so the index goes round.
    more: (index) => ({
      known: [{ start: 2, end: 4, label: "LOC", utterance: cases[index]!.utterance }],
    }),
  });
  const block = (page: Page) => answerBlock(page, SEQUENCE);
  const numbered = await asAnnotator(
    browser,
    leader,
    task([
      { talk: talk("第一種", ["a1", "a2", "a3"]), utterance: "a2" },
      { talk: talk("第三種", [1, 2, 3]), utterance: "2" },
      { talk: talk("第四種", ["a2", "a2", "a3"]), utterance: "a2" },
      { talk: talk("第五種", ["a1", "a2", "a3"]), utterance: "CANARY-a9" },
    ]),
  );
  const bare = await asAnnotator(browser, leader, {
    ...task([{ talk: talk("第二種", [undefined, undefined, undefined]), utterance: "2" }]),
    thread: { ...THREAD, turnId: null },
  });

  for (const [name, { page, taskId }] of [
    ["第一種", numbered],
    ["第二種", bare],
    ["第三種", numbered],
  ] as const)
    await test.step(`${name}: marks the second turn`, async () => {
      await openTalk(page, taskId, name);
      await expect(block(page).getByTestId("sequence-span")).toHaveText(["天氣"]);
      await expect(turnText(block(page), 2).getByTestId("sequence-span")).toHaveCount(1);
      await expect(block(page).getByTestId("prefill-error-list")).toHaveCount(0);
    });
  for (const name of ["第四種", "第五種"])
    await test.step(`${name}: is left out, and says so`, async () => {
      const { page, taskId } = numbered;
      const itemId = await openTalk(page, taskId, name);
      await expect(block(page).getByTestId("prefill-error-list")).toHaveText(
        "預標記 offset (2, 4) 沒有記是哪一則發言，已略過該筆。",
      );
      await expect(block(page).getByTestId("sequence-span")).toHaveCount(0);
      const item = await readItem(page, taskId, itemId);
      expect(item.prefills[0]!.value.value).toMatchObject([{ utterance: null }]);
      expect(JSON.stringify(item)).not.toContain("CANARY-");
      expect(await page.content()).not.toContain("CANARY-");
    });
});
