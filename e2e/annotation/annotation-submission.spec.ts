/**
 * An annotator saves and submits her work (annotation-submission task 9.2; spec
 * 04-02 §儲存草稿與提交, §自動儲存狀態, §提交之後往哪): one whole way as a person
 * goes it, then each thing only a real browser and a real platform show
 * together: a reload, two windows, the way back to the list. Waits are web-first
 * assertions or expect.poll; there is no fixed sleep.
 */
import type { Browser, Page } from "@playwright/test";

import {
  EVIDENCE,
  OUTPUTS,
  PAIR,
  SENTENCE,
  SIX_OUTPUTS,
  answeringTask,
  questions,
} from "../shared/annotation-answering.ts";
import {
  DESKTOP,
  PHONE,
  infoCard,
  listAddress,
  listTable,
  openAnnotationList,
  pageBar,
  readTaskCard,
  signedInPerson,
  type PublishedTask,
} from "../shared/annotation-list-page.ts";
import { FREE_TEXT, answersTo, readAnswer } from "../shared/annotation-submission.ts";
import { LABELS, doWork, labelAnswer } from "../shared/annotation-work.ts";
import {
  SAVED_AT,
  TRIPLE_STEPS,
  actionNote,
  actionRow,
  annotationCard,
  answerBlock,
  bypassTick,
  currentRow,
  dragOver,
  expectPlace,
  markRows,
  markedText,
  nextButton,
  openToAnswer,
  pressIn,
  previousButton,
  progressText,
  readOwnItems,
  readableTask,
  reasonBox,
  rowAt,
  sampleInAddress,
  saveButton,
  saveState,
  slideTo,
  submitButton,
  tripleRows,
  workspaceAddress,
  type OwnItem,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { mainNav, member, toast } from "../shared/task-list-page.ts";
import { closeTab, expectTitles, urlIs } from "../shared/workspace-tabs.ts";

const NEVER = "尚未儲存";
const CHANGED = "尚未儲存的變更";
const N1 = "這一筆已經送出。要修改的話，改好之後再按一次「送出標記」。";
const CONFLICT =
  "這一筆在其他分頁已有較新的儲存，這次沒有存入。請重新載入，比對後再手動合併你的修改。";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("送出標記負責人"));
});

const block = (page: Page) => answerBlock(page, LABELS.block);
const label = (page: Page, name: string) => block(page).getByRole("button", { name, exact: true });

/** Chooses a label of the one block, as the first thing or in the place of another. */
async function choose(page: Page, name: string): Promise<void> {
  await label(page, name).click();
  await expect(label(page, name)).toHaveAttribute("aria-pressed", "true");
}

/** An annotator with five items of her own, and another one whose five stay open. */
interface Five extends PublishedTask {
  page: Page;
  items: OwnItem[];
}

async function fiveItems(browser: Browser, leaderPage: Page): Promise<Five> {
  const made = await readableTask(leaderPage, { samples: 5 });
  const { page } = await signedInPerson(browser, made.team.annotators[0]!);
  const items = await readOwnItems(page, { taskId: made.task.id });
  expect(items).toHaveLength(5);
  return { ...made, page, items };
}

const idAt = (items: readonly OwnItem[], position: number) => items[position - 1]!.datasetItemId;

/** The states of her items, as the platform has them. */
async function statesOf(page: Page, taskId: string): Promise<string[]> {
  return (await readOwnItems(page, { taskId })).map(({ status }) => status);
}

test("整條路: she answers, saves, closes the browser, comes back, changes it, submits, and goes on to the last one and the list", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page, { samples: 3 });
  const account = team.annotators[0]!;
  const context = { taskId: task.id };
  const first = await signedInPerson(browser, account);

  await test.step("she opens the first item from her list and saves a draft", async () => {
    await openAnnotationList(first.page, listAddress(context));
    await infoCard(first.page).getByRole("link", { name: "快速繼續" }).click();
    await expect(annotationCard(first.page)).toBeVisible();
    await rowAt(first.page, 1).click();
    await expectPlace(first.page, 1, 3);
    await expect(saveState(first.page)).toHaveText(NEVER);
    await choose(first.page, LABELS.first);
    await expect(saveState(first.page)).toHaveText(CHANGED);
    await saveButton(first.page).click();
    await expect(toast(first.page)).toContainText("已儲存");
    await expect(saveState(first.page)).toHaveText(SAVED_AT);
    await expect(rowAt(first.page, 1)).toContainText("已儲存");
    await expect(progressText(first.page)).toHaveText("0 / 3 已送出");
  });
  const savedAt = (await saveState(first.page).textContent()) ?? "";
  await first.context.close();

  const again = await signedInPerson(browser, account);
  await test.step("in another browser it is all there; she changes it and submits", async () => {
    const [item] = await readOwnItems(again.page, context);
    await openToAnswer(again.page, workspaceAddress(context, item!.datasetItemId));
    await expect(label(again.page, LABELS.first)).toHaveAttribute("aria-pressed", "true");
    await expect(saveState(again.page)).toHaveText(savedAt);
    await choose(again.page, LABELS.second);
    await submitButton(again.page).click();
    await expect(toast(again.page)).toContainText("標記已送出");
    await expectPlace(again.page, 2, 3);
    await expect(progressText(again.page)).toHaveText("1 / 3 已送出");
    await expect(rowAt(again.page, 1)).toContainText("已送出");
    const stored = await readAnswer(again.page, context, item!.datasetItemId);
    expect(stored).toMatchObject({ status: "submitted", outputs: labelAnswer(LABELS.second) });
  });

  await test.step("she cannot tell the second one, and answers the last one", async () => {
    await bypassTick(block(again.page)).click();
    await reasonBox(block(again.page)).fill("看不出來在說什麼");
    await submitButton(again.page).click();
    await expectPlace(again.page, 3, 3);
    await choose(again.page, LABELS.first);
    await submitButton(again.page).click();
  });

  await test.step("the list has the right numbers, and no workspace tab is left", async () => {
    await expect(again.page).toHaveURL(urlIs(listAddress(context)));
    await expect(toast(again.page)).toContainText("標記已送出");
    const card = infoCard(again.page);
    await expect(card.getByText(/^完成率 100\.0% · 今日完成 3 筆 · /)).toBeVisible();
    await expect(card.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    const rows = listTable(again.page).locator("tbody tr");
    await expect(rows).toHaveCount(3);
    // The state and, beside it, her last action.
    await expect(rows.locator("[data-status=submitted]")).toHaveText(Array(3).fill("已送出"));
    await expect(rows.getByTestId("list-summary-last-action")).toHaveText(Array(3).fill("已送出"));
    await expectTitles(again.page, ["儀表板", "標記清單"]);
    expect(await readTaskCard(again.page, context)).toMatchObject({
      workStats: { completionRate: 100, submittedToday: 3, allSubmitted: true },
    });
  });

  await test.step("the other annotator's items are as they were", async () => {
    const other = await signedInPerson(browser, team.annotators[1]!);
    expect(await statesOf(other.page, task.id)).toEqual(["pending", "pending", "pending"]);
  });
});

test("[04-02-S163] 存了草稿顯示時間", async ({ browser, page }) => {
  const own = await fiveItems(browser, page);
  await openToAnswer(own.page, workspaceAddress({ taskId: own.task.id }, idAt(own.items, 2)));
  await expect(saveState(own.page)).toHaveText(NEVER);
  await choose(own.page, LABELS.second);
  await saveButton(own.page).click();
  await expect(saveState(own.page)).toHaveText(SAVED_AT);
  const { savedAt } = await readAnswer(own.page, { taskId: own.task.id }, idAt(own.items, 2));
  const [month, day, time] = await own.page.evaluate((iso) => {
    const at = new Date(iso);
    const two = (n: number) => String(n).padStart(2, "0");
    return [
      two(at.getMonth() + 1),
      two(at.getDate()),
      `${two(at.getHours())}:${two(at.getMinutes())}`,
    ];
  }, savedAt ?? "");
  const words = `上次儲存於 ${month}/${day} ${time}`;
  await expect(saveState(own.page)).toHaveText(words);
});

test("[04-02-S164] 重新整理後時間還在", async ({ browser, page }) => {
  const own = await fiveItems(browser, page);
  await openToAnswer(own.page, workspaceAddress({ taskId: own.task.id }, idAt(own.items, 2)));
  await choose(own.page, LABELS.second);
  await saveButton(own.page).click();
  await expect(saveState(own.page)).toHaveText(SAVED_AT);
  const words = await saveState(own.page).innerText();

  await own.page.reload();

  await expect(label(own.page, LABELS.second)).toHaveAttribute("aria-pressed", "true");
  await expect(saveState(own.page)).toHaveText(words);
});

test("[04-02-S165] 切換樣本不產生已儲存: the second has its own state, the first keeps its row and its change", async ({
  browser,
  page,
}) => {
  const own = await fiveItems(browser, page);
  await openToAnswer(own.page, workspaceAddress({ taskId: own.task.id }, idAt(own.items, 1)));
  await choose(own.page, LABELS.first);
  await nextButton(own.page).click();
  await expectPlace(own.page, 2, 5);

  await expect(saveState(own.page)).toHaveText(NEVER);
  await expect(rowAt(own.page, 1)).toContainText("待標記");
  expect(await statesOf(own.page, own.task.id)).toEqual(Array(5).fill("pending"));
  await previousButton(own.page).click();
  await expect(saveState(own.page)).toHaveText(CHANGED);
  await expect(label(own.page, LABELS.first)).toHaveAttribute("aria-pressed", "true");
});

test("[04-02-S169] 版本衝突擋覆寫: the same item changed in two browser tabs, saved one after the other", async ({
  browser,
  page,
}) => {
  const own = await fiveItems(browser, page);
  const address = workspaceAddress({ taskId: own.task.id }, idAt(own.items, 1));
  const other = await own.page.context().newPage();
  await openToAnswer(own.page, address);
  await openToAnswer(other, address);
  await choose(own.page, LABELS.first);
  await choose(other, LABELS.second);
  await saveButton(own.page).click();
  await expect(saveState(own.page)).toHaveText(SAVED_AT);

  await saveButton(other).click();

  await expect(toast(other)).toContainText(CONFLICT);
  await expect(saveState(other)).toHaveText(CHANGED);
  await expect(label(other, LABELS.second)).toHaveAttribute("aria-pressed", "true");
  const stored = await readAnswer(own.page, { taskId: own.task.id }, idAt(own.items, 1));
  expect(stored.outputs).toEqual(labelAnswer(LABELS.first));
});

test("[04-02-S170] 提交後載入下一筆: from the second to the fourth, for the third is submitted", async ({
  browser,
  page,
}) => {
  const own = await fiveItems(browser, page);
  const context = { taskId: own.task.id };
  await doWork(own.page, context, 1, { items: [idAt(own.items, 3)] });
  await openToAnswer(own.page, workspaceAddress(context, idAt(own.items, 2)));
  await choose(own.page, LABELS.first);
  await submitButton(own.page).click();

  await expectPlace(own.page, 4, 5);
  await expect.poll(() => sampleInAddress(own.page)).toBe(idAt(own.items, 4));
  await expect(progressText(own.page)).toHaveText("2 / 5 已送出");
  await expect(own.page.getByRole("heading", { name: "原始文本" })).toBeFocused();
});

test("[04-02-S324] 送出清單最後一筆後從頭找: from the fifth to the second", async ({
  browser,
  page,
}) => {
  const own = await fiveItems(browser, page);
  const context = { taskId: own.task.id };
  await doWork(own.page, context, 3, { items: [1, 3, 4].map((n) => idAt(own.items, n)) });
  await openToAnswer(own.page, workspaceAddress(context, idAt(own.items, 5)));
  await choose(own.page, LABELS.first);
  await submitButton(own.page).click();

  await expectPlace(own.page, 2, 5);
  await expect(currentRow(own.page)).toContainText("待標記");
});

/** The four view states and both identities, as she came from the list with them. */
function viewOf({ team }: PublishedTask, states: string): string {
  return `&annotator_id=${team.annotators[0]!.id}&reviewer_id=${team.reviewer.id}${states}`;
}

test("[04-02-S171] 全部提交後返回清單，狀態都在: the last of her five, while others have theirs open", async ({
  browser,
  page,
}) => {
  const own = await fiveItems(browser, page);
  const context = { taskId: own.task.id };
  await doWork(own.page, context, 4);
  const more = viewOf(own, "&status=submitted&q=%E7%AF%84%E4%BE%8B&limit=50&page=1");
  await openToAnswer(own.page, workspaceAddress({ ...context, more }, idAt(own.items, 5)));
  await choose(own.page, LABELS.first);
  await submitButton(own.page).click();

  await expect(own.page).toHaveURL(/\/annotation\/annotation-list\?/);
  const query = new URL(own.page.url()).searchParams;
  expect(Object.fromEntries(query)).toMatchObject({
    task_id: own.task.id,
    annotator_id: own.team.annotators[0]!.id,
    reviewer_id: own.team.reviewer.id,
    status: "submitted",
    q: "範例",
    limit: "50",
  });
  expect(query.has("sample_id")).toBe(false);
  await expectTitles(own.page, ["儀表板", "標記清單"]);
  expect(await statesOf(own.page, own.task.id)).toEqual(Array(5).fill("submitted"));
});

test("[04-02-S172] 返回清單時狀態都在: the second page, a filter and a search come back after the last submission", async ({
  browser,
  page,
}) => {
  const made = await readableTask(page, { samples: 22 });
  const person = await signedInPerson(browser, made.team.annotators[0]!);
  const context = { taskId: made.task.id };
  await doWork(person.page, context, 21);
  const more = viewOf(made, "&status=submitted&q=%E7%AF%84%E4%BE%8B&page=2");
  const items = await readOwnItems(person.page, context);
  await openToAnswer(person.page, workspaceAddress({ ...context, more }, idAt(items, 22)));
  await choose(person.page, LABELS.first);
  await submitButton(person.page).click();

  await expect(person.page).toHaveURL(urlIs(listAddress({ ...context, more })));
  await expect(pageBar(person.page).getByText("共 22 筆 · 第 2 / 2 頁")).toBeVisible();
  const rows = listTable(person.page).locator("tbody tr");
  await expect(rows).toHaveCount(2);
  await expect(rows.last().locator("[data-status=submitted]")).toHaveText("已送出");
});

test("[04-02-S288] 側欄返回不必另外轉發: the filter and the search are still there after a draft", async ({
  browser,
  page,
}) => {
  const own = await fiveItems(browser, page);
  const context = { taskId: own.task.id, more: "&status=pending&q=%E7%AF%84%E4%BE%8B" };
  await openAnnotationList(own.page, listAddress(context));
  await listTable(own.page)
    .locator(`a[href*="sample_id=${idAt(own.items, 1)}&"]`)
    .click();
  await expect(annotationCard(own.page)).toBeVisible();
  await choose(own.page, LABELS.first);
  await saveButton(own.page).click();
  await expect(saveState(own.page)).toHaveText(SAVED_AT);

  await mainNav(own.page).getByRole("link", { name: "標記作業" }).click();

  await expect(own.page).toHaveURL(urlIs(listAddress(context)));
  // It is not pending any more, and the list knows it at once.
  await expect(listTable(own.page).locator("tbody tr")).toHaveCount(4);
});

/**
 * Drags over a block's text and gives the range a type. The type stays chosen
 * for the next range, so it is taken back; else a drag for a relation marks.
 */
async function markRange(
  page: Page,
  name: string,
  [start, end]: readonly [number, number],
  type: string,
  segment = 0,
): Promise<void> {
  const marking = answerBlock(page, name);
  const before = await markRows(marking).count();
  const chip = marking.getByRole("button", { name: type, exact: true });
  const text = markedText(marking, segment);
  // The row at the bottom of the screen may lie over it, as it would for her.
  await text.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
  });
  await dragOver(text, start, end);
  await chip.click();
  await expect(markRows(marking)).toHaveCount(before + 1);
  if ((await chip.getAttribute("aria-pressed")) === "true") await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "false");
}

test("六種輸出類型: answered by hand, saved, reloaded, submitted, changed and submitted again", async ({
  browser,
  page,
}) => {
  const { task, team } = await answeringTask(page, {
    name: "六種都送出",
    outputs: SIX_OUTPUTS,
    records: questions(3, () => ({ source: EVIDENCE })),
  });
  const context = { taskId: task.id };
  const { page: own } = await signedInPerson(browser, team.annotators[0]!);
  const [item] = await readOwnItems(own, context);
  const itemId = item!.datasetItemId;
  await openToAnswer(own, workspaceAddress(context, itemId));
  await answerBlock(own, "單一標籤").getByRole("button", { name: "neutral", exact: true }).click();
  await slideTo(answerBlock(own, "單維度").getByRole("slider", { name: "score" }), 0.75);
  await markRange(own, "整合預覽", [1, 4], "ORG");
  await markRange(own, "整合預覽", [7, 10], "PER");
  const unified = answerBlock(own, "整合預覽");
  for (const [index, [start, end]] of (
    [
      [1, 4],
      [4, 7],
      [7, 10],
    ] as const
  ).entries()) {
    await dragOver(markedText(unified), start, end);
    await pressIn(unified, TRIPLE_STEPS[index]!);
  }
  await pressIn(unified, "新增");
  await expect(tripleRows(unified)).toHaveCount(1);
  await markRange(own, "序列標註", [1, 4], "ORG");
  await answerBlock(own, "自由文字").getByRole("textbox").fill(FREE_TEXT);
  await saveButton(own).click();
  await expect(saveState(own)).toHaveText(SAVED_AT);

  // The type of the relation is left out; everything else is the made-up answer.
  const expected = answersTo(SIX_OUTPUTS);
  const relation = expected.find(({ outputType }) => outputType === OUTPUTS.relation.type)!;
  const named = (start: number, end: number, name: string) => ({
    ...{ text: Array.from(SENTENCE).slice(start, end).join(""), start, end, label: name },
  });
  relation.value = {
    triples: [
      {
        subject: named(1, 4, "ORG"),
        relation: { text: Array.from(SENTENCE).slice(4, 7).join(""), start: 4, end: 7 },
        object: named(7, 10, "PER"),
      },
    ],
  };
  const draft = await readAnswer(own, context, itemId);
  expect(draft).toMatchObject({ status: "saved" });
  expect(draft.outputs).toEqual(expected);

  await own.reload();
  await expect(tripleRows(answerBlock(own, "整合預覽"))).toHaveCount(1);
  await expect(answerBlock(own, "自由文字").getByRole("textbox")).toHaveValue(FREE_TEXT);
  await expect(saveState(own)).toHaveText(SAVED_AT);
  await submitButton(own).click();
  await expectPlaceOf(own, 2);
  expect((await readAnswer(own, context, itemId)).outputs).toEqual(expected);

  await rowAt(own, 1).click();
  await expect(actionNote(own)).toHaveText(N1);
  await answerBlock(own, "自由文字").getByRole("textbox").fill("改過的一句");
  await submitButton(own).click();
  await expectPlaceOf(own, 2);
  await expect(progressText(own)).toHaveText("1 / 2 已送出");
  const changed = await readAnswer(own, context, itemId);
  expect(changed.outputs).toEqual(
    expected.map((each) =>
      each.outputType === OUTPUTS.freeText.type ? { ...each, value: { text: "改過的一句" } } : each,
    ),
  );
});

/** The row that is open; the question is in a control, so there is no question card to look at. */
async function expectPlaceOf(page: Page, position: number): Promise<void> {
  await expect(currentRow(page).getByTestId("ws-sample-position")).toHaveText(String(position));
  await expect(annotationCard(page)).toBeVisible();
}

test("配對與另外兩種: marks in both texts, a tree and two scores, bypassed once and answered after all", async ({
  browser,
  page,
}) => {
  const outputs = [OUTPUTS.multiLabel, OUTPUTS.multiDimension, OUTPUTS.sequence];
  const { task, team } = await answeringTask(page, {
    name: "配對都送出",
    outputs,
    records: questions(3, undefined, PAIR),
    itemNames: ["前提", "假設"],
  });
  const context = { taskId: task.id };
  const { page: own } = await signedInPerson(browser, team.annotators[0]!);
  const [item] = await readOwnItems(own, context);
  const itemId = item!.datasetItemId;
  await openToAnswer(own, workspaceAddress(context, itemId));
  await own.getByTestId("taxonomy-selector-trigger").click();
  const tree = own.getByRole("dialog", { name: /選擇階層標籤$/ });
  await tree.getByText("neutral", { exact: true }).click();
  await own.keyboard.press("Escape");
  await expect(tree).toBeHidden();
  const scores = answerBlock(own, "多維度");
  await bypassTick(scores).click();
  await reasonBox(scores).fill("先看別的");
  await markRange(own, "序列標註", [0, 3], "LOC");
  // The emoji of the second text is two characters long.
  await markRange(own, "序列標註", [2, 4], "PER", 1);
  await saveButton(own).click();
  await expect(saveState(own)).toHaveText(SAVED_AT);
  const second = Array.from(PAIR.hypothesis).slice(2, 4).join("");
  const spans = [
    { text: PAIR.premise.slice(0, 3), label: "LOC", start: 0, end: 3, segment: 0 },
    { text: second, label: "PER", start: 2, end: 4, segment: 1 },
  ];
  const stored = await readAnswer(own, context, itemId);
  expect(stored.outputs).toEqual([
    {
      outputType: OUTPUTS.multiLabel.type,
      value: { paths: [["neutral"]] },
      bypassed: false,
      bypassReason: "",
    },
    {
      outputType: OUTPUTS.multiDimension.type,
      value: null,
      bypassed: true,
      bypassReason: "先看別的",
    },
    { outputType: OUTPUTS.sequence.type, value: { spans }, bypassed: false, bypassReason: "" },
  ]);

  await own.reload();
  await expect(reasonBox(answerBlock(own, "多維度"))).toHaveValue("先看別的");
  await bypassTick(answerBlock(own, "多維度")).click();
  await expect(reasonBox(answerBlock(own, "多維度"))).toHaveCount(0);
  const [first, last] = [0, 1].map((n) =>
    answerBlock(own, "多維度").getByRole("spinbutton").nth(n),
  );
  await first!.fill("7");
  await last!.fill("4");
  await last!.press("Tab");
  await submitButton(own).click();
  await expectPlaceOf(own, 2);
  const submitted = await readAnswer(own, context, itemId);
  expect(submitted.status).toBe("submitted");
  expect(submitted.outputs?.[1]).toEqual(answersTo([OUTPUTS.multiDimension])[0]);
  // Closing the tab with nothing unsaved asks nothing.
  await closeTab(own, `標記 ${task.name}`);
  await expectTitles(own, ["儀表板"]);
});

test("打字的欄位看得到: on a phone whose keyboard is open the last reason is between the two bars while it is written", async ({
  browser,
  page,
}) => {
  const { task, team } = await answeringTask(page, {
    name: "手機的理由",
    outputs: [OUTPUTS.singleLabel, OUTPUTS.entity, OUTPUTS.freeText],
    records: questions(2),
  });
  const { page: own } = await signedInPerson(browser, team.annotators[0]!, PHONE);
  const [item] = await readOwnItems(own, { taskId: task.id });
  await openToAnswer(own, workspaceAddress({ taskId: task.id }, item!.datasetItemId));
  const last = answerBlock(own, "自由文字");
  await bypassTick(last).click();
  // The keyboard takes the lower part of the screen; no journey can open a real one.
  await own.setViewportSize({ width: PHONE.width, height: PHONE.height - 300 });
  await reasonBox(last).focus();
  await reasonBox(last).pressSequentially("看不出來");

  const row = await actionRow(own).boundingBox();
  const navigation = await own.getByTestId("ws-sample-nav").boundingBox();
  const field = await reasonBox(last).boundingBox();
  if (row === null || navigation === null || field === null) throw new Error("not drawn");
  expect(field.y + field.height).toBeLessThanOrEqual(row.y);
  expect(field.y).toBeGreaterThanOrEqual(navigation.y + navigation.height);
});
