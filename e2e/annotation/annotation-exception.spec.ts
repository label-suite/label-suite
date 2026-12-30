/**
 * Project leaders settle what an arbiter ruled 「兩者皆非」 on, in a real browser with
 * a real back end (final-exceptions task 9.1; spec 04-02 §最終例外池是最後一道出口,
 * §例外處置畫面的外殼): the four decisions to the last item, answers of his own with
 * entities and relations, two leaders at once, a tab that is left before its answer
 * comes, a phone, the keyboard alone, and what the others may see. Which decisions are
 * let through and what they make of the answers is proved by the backend's tests.
 * Requests are only ever delayed or dropped, never answered by a journey. Waits are web-first
 * assertions or expect.poll; there is no fixed sleep.
 */
import type { Browser, Locator, Page } from "@playwright/test";

import { createAccount } from "../shared/accounts.ts";
import { OUTPUTS, PREFILLS, SENTENCE, questions } from "../shared/annotation-answering.ts";
import type { Corrections } from "../shared/annotation-arbitration.ts";
import {
  actionButton,
  actionButtons,
  confirmButton,
  customAnswer,
  decideOn,
  dispositionReason,
  disputedTask,
  exceptionAddress,
  exceptionCard,
  exceptionInAddress,
  exceptionName,
  expectAtPool,
  expectException,
  leaveExceptions,
  moveButton,
  openException,
  queueRows,
  readExceptions,
  resolve,
  summary,
  type DisputedTask,
  type ExceptionTask,
} from "../shared/annotation-exception.ts";
import {
  DESKTOP,
  PHONE,
  TABLET,
  listTable,
  openListed,
  signedInPerson,
} from "../shared/annotation-list-page.ts";
import {
  LANGUAGES,
  finalCard,
  readUnit,
  unitAddress,
  unitAt,
  type Language,
} from "../shared/annotation-review.ts";
import { addSecondLeader, answersTo, readAnswer } from "../shared/annotation-submission.ts";
import {
  TRIPLE_STEPS,
  annotationCard,
  bypassTick,
  dragOver,
  drawerHandle,
  guidelineDrawer,
  markRows,
  pressIn,
  questionText,
  sampleColumn,
  tripleRows,
  workspaceAddress,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { expectNoSideScroll, mainNav, member, tabBar, toast } from "../shared/task-list-page.ts";
import { apiOrigin, useOrigin } from "../shared/task-settings.ts";
import { closeTab } from "../shared/workspace-tabs.ts";

// Making a task's team triples it.
test.describe.configure({ timeout: 90_000 });

const { singleLabel, freeText, entity, relation } = OUTPUTS;
const WIDE = { width: 1470, height: 900 };
/** The widest phone the prototype draws. */
const NARROW = { width: 390, height: 844 };
const TAIPEI = { text: "台北", start: 14, end: 16, label: "LOC" };
/** The one relation of the annotator's answer. */
const TRIPLE = {
  subject: { text: "台積電", start: 1, end: 4 },
  relation: { text: "董事長", start: 4, end: 7 },
  object: { text: "魏哲家", start: 7, end: 10 },
};
/** What the reviewer sends instead: another label or text, another entity for the two there are, and another type. */
const CORRECTED = {
  label: { single_label: { paths: [["positive"]] } },
  text: { free_text: { text: "審核員改的摘要" } },
  entities: { entity_recognition: { spans: [TAIPEI] } },
  relation: {
    relation_identification: { triples: [{ ...TRIPLE, type: "located_in" }] },
  },
} as const satisfies Record<string, Corrections>;

const WORDS = {
  "zh-TW": {
    done: "已完成處置",
    changed: "這個審核單位的處置在你開啟之後有變動，這次沒有存入。請重新載入後再處置。",
    entities: "用到的實體在你開啟之後有變動，這次沒有存入。清單已經更新，請看過再確認一次。",
    leaves: "用到的實體不在最終答案裡，一起不列入",
    first: "內容有變動，重新載入後再確認。",
    handled: "這一項已經處置過了，換到另一項。",
    previous: "上一項",
    next: "下一項",
    progress: (n: number) => `待處置例外 ${String(n)} 項`,
  },
  en: {
    done: "Disposition recorded",
    changed:
      "Something in this review unit changed after you opened it, so nothing was saved. Reload and decide again.",
    entities:
      "The entities used here changed after you opened this, so nothing was saved. The list is up to date now; check it and confirm again.",
    leaves: "left out because an entity it uses is not in the final answer",
    first: "Something changed. Reload before you confirm.",
    handled: "This exception was already handled. Here is another one.",
    previous: "Previous exception",
    next: "Next exception",
    progress: (n: number) => `${String(n)} exceptions awaiting disposition`,
  },
} as const satisfies Record<Language, Record<string, unknown>>;
/** What the annotator may never read: the dispute, how it was settled and why. */
const TELLING = /爭議|仲裁|裁定|例外|排除|CANARY/;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("例外旅程負責人"));
});

// A request that is still held must not outlive its journey.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

const told = (page: Page) => toast(page).locator("[data-slot=toast-text]");
const reloadButton = (page: Page) => page.getByTestId("ws-exception-pool-reload");
const textsOnPage = (page: Page) => page.getByTestId("ws-content-scroll").getByText(SENTENCE);

async function speak(page: Page, language: Language): Promise<void> {
  if ((await page.locator("html").getAttribute("lang")) !== language)
    await switchLanguage(page, language);
}

/** A task with one unit whose every item is left to the project leader. */
async function oneUnit(
  browser: Browser,
  leader: Page,
  corrections: Corrections,
  task: Omit<ExceptionTask, "name">,
): Promise<DisputedTask> {
  const made = await disputedTask(browser, leader, { name: "例外", items: 1, ...task });
  await leaveExceptions(made, unitAt(made.units, 1), corrections);
  return made;
}

/** Another project leader of the task, in a browser of his own. */
async function secondLeader(browser: Browser, leader: Page, { task }: DisputedTask): Promise<Page> {
  const account = createAccount({ name: "另一位負責人" });
  addSecondLeader(task.id, account);
  const { page } = await signedInPerson(browser, account);
  useOrigin(page, await apiOrigin(leader));
  return page;
}

/** Selects and labels an entity in the controls of his own answer. */
async function markEntity(own: Locator, [start, end]: readonly [number, number], label: string) {
  await dragOver(own.getByRole("textbox").first(), start, end);
  await pressIn(own, label);
}

/** Fills the parts of a relation, as many as there are places. */
async function fillParts(own: Locator, places: readonly (readonly [number, number])[]) {
  for (const [index, [start, end]] of places.entries()) {
    await dragOver(own.getByRole("textbox").first(), start, end);
    await pressIn(own, TRIPLE_STEPS[index]!);
  }
}

test("從網址進來處置到最後一項: adopts, writes his own and excludes, and the unit is settled", async ({
  browser,
  page,
}) => {
  const made = await disputedTask(browser, page, {
    ...{ name: "處置到底", runType: "official_run", outputs: [singleLabel, freeText] },
  });
  const [first, second] = [unitAt(made.units, 1), unitAt(made.units, 2)];
  await leaveExceptions(made, first, { ...CORRECTED.label, ...CORRECTED.text });
  await leaveExceptions(made, second, CORRECTED.label);
  const left = await readExceptions(page, made);
  expect(left.map(({ unitId }) => unitId)).toEqual([first.unitId, first.unitId, second.unitId]);

  await test.step("without an exception in the address the first one opens", async () => {
    await page.goto(exceptionAddress(made));
    await expectException(page, left[0]!);
    await expect(queueRows(page)).toHaveCount(3);
    await expect(page.getByTestId("ws-progress-text")).toHaveText(WORDS["zh-TW"].progress(3));
    await expect(confirmButton(page)).toHaveAttribute("aria-disabled", "true");
  });

  await test.step("the annotator's answer: the next one of the same unit", async () => {
    await decideOn(page, "annotator");
    await expect(summary(page)).toContainText("neutral");
    await confirmButton(page).click();
    await expect(told(page)).toHaveText(WORDS["zh-TW"].done);
    await expectException(page, left[1]!);
    await expect(exceptionName(page)).toBeFocused();
    await expect(queueRows(page)).toHaveCount(2);
  });

  await test.step("an answer of his own: the next unit", async () => {
    await decideOn(page, "custom");
    await expect(customAnswer(page).getByRole("textbox")).toHaveValue("");
    await customAnswer(page).getByRole("textbox").fill("負責人寫的摘要");
    await dispositionReason(page).fill("CANARY 處置理由");
    await expect(summary(page)).toContainText("負責人寫的摘要");
    await confirmButton(page).click();
    await expectException(page, left[2]!);
  });

  await test.step("left out of the dataset, the last one: back to the task", async () => {
    await decideOn(page, "exclude");
    await confirmButton(page).click();
    await expectAtPool(page, made.task.id);
    await expect(told(page)).toHaveText(WORDS["zh-TW"].done);
    expect(await readExceptions(page, made)).toEqual([]);
  });

  await test.step("the reviewer reads what became of it", async () => {
    const { reviewer, task, runType } = made;
    await reviewer.goto(unitAddress(task.id, first, "", runType));
    const result = finalCard(reviewer).getByTestId("ws-finalized-result");
    await expect(result).toContainText("負責人寫的摘要");
    await expect(result).toContainText("neutral");
    await reviewer.goto(unitAddress(task.id, second, "", runType));
    await expect(result).toContainText("排除於資料集");
    await expect(finalCard(reviewer)).not.toContainText("CANARY");
  });
});

test("實體的自訂答案一併收尾同一類的項目, and a relation is drawn between what is settled", async ({
  browser,
  page,
}) => {
  const made = await oneUnit(
    browser,
    page,
    {
      ...CORRECTED.entities,
      ...CORRECTED.relation,
    },
    { runType: "official_run", outputs: [entity, relation] },
  );
  const left = await readExceptions(page, made);
  const entities = left.filter(({ outputType }) => outputType === entity.type);
  const relations = left.filter(({ outputType }) => outputType === relation.type);
  expect([entities.length, relations.length]).toEqual([3, 2]);
  const own = customAnswer(page);

  await test.step("a relation has nothing to connect while no entity is settled", async () => {
    await openException(page, made, relations[0]!);
    await decideOn(page, "custom");
    await expect(own).toContainText("還沒有定案的實體可以連");
  });

  await test.step("his own entities settle all three", async () => {
    await openException(page, made, entities[0]!);
    await decideOn(page, "custom");
    await markEntity(own, [1, 4], "ORG");
    await markEntity(own, [14, 16], "LOC");
    await expect(markRows(own)).toHaveCount(2);
    await expect(summary(page)).toContainText("並一併收尾同一個審核單位的另外 2 項");
    await confirmButton(page).click();
    await expectException(page, relations[0]!);
    await expect(queueRows(page)).toHaveCount(2);
  });

  await test.step("half of a relation stays when he looks at another decision", async () => {
    await decideOn(page, "custom");
    await fillParts(own, [
      [1, 4],
      [4, 7],
    ]);
    await decideOn(page, "annotator");
    await expect(own).toHaveCount(0);
    await decideOn(page, "custom");
    await expect(own.getByText(/^E1：.*台積電/)).toBeVisible();
    await expect(own.getByText(/^Rel：.*董事長/)).toBeVisible();
    await dragOver(own.getByRole("textbox").first(), 14, 16);
    await pressIn(own, TRIPLE_STEPS[2]);
    await pressIn(own, "新增");
    await expect(tripleRows(own)).toHaveCount(1);
  });

  await test.step("confirmed, it stands in the final answer", async () => {
    await expect(summary(page)).toContainText(/定稿值：台積電.*→ 董事長.*→ 台北/);
    await confirmButton(page).click();
    await expectAtPool(page, made.task.id);
    const { unitId } = unitAt(made.units, 1);
    const { finalCard: card } = await readUnit(made.reviewer, made.task.id, unitId, made.runType);
    expect(JSON.stringify(card)).toContain("董事長");
  });
});

test("只有關係的任務也寫得了自己的答案: between the dataset's entities, and 「無法判定」 asks for no reason", async ({
  browser,
  page,
}) => {
  const made = await disputedTask(browser, page, {
    ...{ name: "只有關係", runType: "official_run", outputs: [relation] },
    outputColumns: ["known"],
    records: questions(4, () => ({ known: PREFILLS.triples })),
  });
  for (const unit of made.units) await leaveExceptions(made, unit, CORRECTED.relation);
  const left = await readExceptions(page, made);
  // The annotator's relation and the reviewer's, of each of the two units.
  expect(left).toHaveLength(4);
  const own = customAnswer(page);
  await openException(page, made, left[0]!);
  await decideOn(page, "custom");
  await expect(tripleRows(own)).toHaveCount(0);
  await fillParts(own, [
    [7, 10],
    [10, 12],
    [1, 4],
  ]);
  await pressIn(own, "新增");
  await expect(summary(page)).toContainText(/定稿值：魏哲家.*→ 今天.*→ 台積電/);
  await confirmButton(page).click();

  await expectException(page, left[2]!);
  await decideOn(page, "custom");
  await bypassTick(own).click();
  await expect(summary(page)).toContainText("無法判定");
  await confirmButton(page).click();
  await expectAtPool(page, made.task.id);
  const { finalCard: card } = await readUnit(
    made.reviewer,
    made.task.id,
    unitAt(made.units, 1).unitId,
    made.runType,
  );
  expect(JSON.stringify(card)).toContain("今天");
});

for (const language of LANGUAGES) {
  test(`兩位專案負責人同時處置同一個單位 (${language})`, async ({ browser, page }) => {
    const words = WORDS[language];
    const made = await oneUnit(
      browser,
      page,
      { ...CORRECTED.entities, ...CORRECTED.relation },
      { runType: "official_run", outputs: [entity, relation] },
    );
    const left = await readExceptions(page, made);
    const [one, two] = left.filter(({ outputType }) => outputType === entity.type);
    const [related] = left.filter(({ outputType }) => outputType === relation.type);
    const other = await secondLeader(browser, page, made);
    const own = customAnswer(page);

    await test.step("(1) the same output type: nothing is stored, and what he wrote is there", async () => {
      await openException(page, made, one!);
      await speak(page, language);
      await decideOn(page, "custom");
      await markEntity(own, [1, 4], "ORG");
      await openException(other, made, two!);
      await decideOn(other, "annotator");
      await confirmButton(other).click();
      await expectException(other, one!);

      await confirmButton(page).click();
      await expect(told(page)).toHaveText(words.changed);
      await expect(exceptionCard(page)).toContainText(words.first);
      await expect(confirmButton(page)).toHaveAttribute("aria-disabled", "true");
      await reloadButton(page).click();
      await expect(reloadButton(page)).toHaveCount(0);
      await expect(exceptionCard(page).getByRole("button", { pressed: true })).toHaveCount(0);
      // No decision and no reason, and still something he would lose: it is there after a move.
      await moveButton(page, "next").click();
      await expect.poll(() => exceptionInAddress(page)).not.toBe(one!.exceptionId);
      await moveButton(page, "previous").click();
      await expectException(page, one!);
      await decideOn(page, "custom");
      await expect(markRows(own)).toHaveCount(1);
    });

    await test.step("(2) the entities of his relation: what he drew stays and is marked", async () => {
      // One entity is settled by now, and he connects it with another one he is given later.
      await resolve(other, made, one!, "annotator");
      await openException(page, made, related!);
      await decideOn(page, "custom");
      await fillParts(own, [
        [1, 4],
        [4, 7],
        [7, 10],
      ]);
      await pressIn(own, language === "en" ? "Add" : "新增");
      await expect(tripleRows(own)).toHaveCount(1);
      await expect(tripleRows(own)).not.toContainText(words.leaves);
      const [last] = (await readExceptions(other, made)).filter(
        ({ outputType }) => outputType === entity.type,
      );
      await resolve(other, made, last!, "custom", { value: { spans: [TAIPEI] }, bypassed: false });

      await confirmButton(page).click();
      await expect(told(page)).toHaveText(words.entities);
      await expect(tripleRows(own)).toHaveCount(1);
      await expect(tripleRows(own)).toContainText(words.leaves);
      // Both relations are left, and his answer settles both.
      expect(await readExceptions(page, made)).toHaveLength(2);
      await confirmButton(page).click();
      await expectAtPool(page, made.task.id);
    });
  });
}

test("開到已經處置過的項: another one opens, and with none left the task does", async ({
  browser,
  page,
}) => {
  const made = await oneUnit(
    browser,
    page,
    { ...CORRECTED.label, ...CORRECTED.text },
    {
      ...{ runType: "dry_run", outputs: [singleLabel, freeText] },
    },
  );
  const [first, second] = await readExceptions(page, made);
  await resolve(page, made, first!, "annotator");
  await page.goto(exceptionAddress(made, first!.exceptionId));
  await expectException(page, second!);
  await expect(told(page)).toHaveText(WORDS["zh-TW"].handled);
  // The trial round offers no answer of his own.
  await expect(actionButtons(page)).toHaveCount(3);
  await resolve(page, made, second!, "exclude");
  await page.goto(exceptionAddress(made, first!.exceptionId));
  await expectAtPool(page, made.task.id);
  await expect(page.getByText("最終例外池已清空")).toHaveCount(1);
});

/** Holds what is sent to settle an exception, before the platform gets it or before its answer comes back. */
async function holdConfirming(
  page: Page,
  where: "request" | "answer",
): Promise<{ sent: Promise<void>; release: () => void }> {
  let release: () => void = () => undefined;
  let isSent: () => void = () => undefined;
  const open = new Promise<void>((done) => (release = done));
  const sent = new Promise<void>((done) => (isSent = done));
  await page.route(
    "**/exception-resolution?*",
    async (route) => {
      if (where === "request") {
        isSent();
        await open;
        await route.continue();
        return;
      }
      const response = await route.fetch();
      isSent();
      await open;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  return { sent, release };
}

for (const where of ["request", "answer"] as const) {
  test(`回應之前切走又切回來, held at the ${where}: he is led on, and after the last one back to the task`, async ({
    browser,
    page,
  }) => {
    const made = await oneUnit(
      browser,
      page,
      { ...CORRECTED.label, ...CORRECTED.text },
      {
        ...{ runType: "official_run", outputs: [singleLabel, freeText] },
      },
    );
    const [first, second] = await readExceptions(page, made);
    const tab = tabBar(page).getByRole("tab", { name: /例外處置/ });
    const leave = async () => {
      await mainNav(page).getByRole("link", { name: "儀表板" }).click();
      await expect(page).toHaveURL(/\/dashboard\/dashboard/);
      await expect(exceptionCard(page)).toHaveCount(0);
    };
    await openException(page, made, first!);
    for (const [exception, isLast] of [
      [first!, false],
      [second!, true],
    ] as const) {
      await expectException(page, exception);
      await decideOn(page, "annotator");
      const { sent, release } = await holdConfirming(page, where);
      await confirmButton(page).click();
      await sent;
      await leave();
      await tab.click();
      await expect.poll(() => exceptionInAddress(page)).toBe(exception.exceptionId);
      release();
      if (isLast) await expectAtPool(page, made.task.id);
      else await expectException(page, second!);
      await expect(told(page).filter({ hasText: WORDS["zh-TW"].done })).not.toHaveCount(0);
    }
    expect(await readExceptions(page, made)).toEqual([]);
  });
}

test("回應之前關掉頁籤再打開: what was sent stands, and he is not left with what is settled", async ({
  browser,
  page,
}) => {
  const made = await oneUnit(
    browser,
    page,
    { ...CORRECTED.label, ...CORRECTED.text },
    {
      ...{ runType: "official_run", outputs: [singleLabel, freeText] },
    },
  );
  const [first, second] = await readExceptions(page, made);
  await openException(page, made, first!);
  await decideOn(page, "annotator");
  const { sent, release } = await holdConfirming(page, "request");
  await confirmButton(page).click();
  await sent;
  await closeTab(page, `例外處置 ${made.task.name}`);
  // It is not known to be stored yet, so it may be lost for all he knows.
  await page.getByRole("alertdialog").getByRole("button", { name: "放棄變更" }).click();
  await expect(exceptionCard(page)).toHaveCount(0);
  await page.keyboard.press("Alt+Shift+T");
  await expectException(page, first!);
  release();
  await expect(told(page).filter({ hasText: WORDS["zh-TW"].done })).not.toHaveCount(0);
  await expect(queueRows(page)).toHaveCount(1);
  await expect(reloadButton(page)).toBeVisible();
  await reloadButton(page).click();
  await expectException(page, second!);
});

test("手機上別人先處置了前面的項也走得下去: the open one is found again on another page of the list", async ({
  browser,
  page,
}) => {
  const COUNT = 120;
  const OPEN = 71;
  const SETTLED = 30;
  const letters = Array.from({ length: COUNT }, (_, at) => String.fromCodePoint(0x4e00 + at * 7));
  const spans = letters.map((text, at) => ({ text, start: at, end: at + 1, label: "ORG" }));
  const made = await oneUnit(
    browser,
    page,
    { entity_recognition: { spans: [{ ...spans[0]!, text: "尾", start: COUNT, end: COUNT + 1 }] } },
    {
      ...{ runType: "official_run", outputs: [entity] },
      records: questions(3, () => ({}), { message: `${letters.join("")}尾` }),
      answers: () => [
        { outputType: entity.type, value: { spans }, bypassed: false, bypassReason: "" },
      ],
    },
  );
  const left = await readExceptions(page, made);
  const [open, after] = [left[OPEN - 1]!, left[OPEN]!];
  await page.setViewportSize(NARROW);
  await openException(page, made, open);
  await expect(moveButton(page, "next")).toBeEnabled();
  await decideOn(page, "custom");
  await markEntity(customAnswer(page), [0, 1], "ORG");
  const other = await secondLeader(browser, page, made);
  for (const each of left.slice(0, SETTLED)) await resolve(other, made, each, "annotator");

  // Where the open one is by then cannot be found out at first: the request gets no answer.
  const itsRead = `**/exception-items/${open.exceptionId}?*`;
  await page.route(itsRead, (route) => route.abort());
  // An answer of his own would replace what the other settled, so it is not stored and all is read again.
  await confirmButton(page).click();
  await expect(told(page)).toHaveText(WORDS["zh-TW"].changed);
  await expect(page.getByTestId("ws-progress-text")).toHaveText(
    WORDS["zh-TW"].progress(COUNT + 1 - SETTLED),
  );
  await expect(page.getByTestId("ws-sample-column")).toBeHidden();
  await expect(moveButton(page, "next")).toHaveAttribute("aria-disabled", "true");
  const failure = page.getByTestId("ws-content-scroll").getByTestId("ws-load-error");
  await expect(failure).toContainText("清單載入失敗");
  // He is at the end of the card, and the way on is in sight there.
  await expect(failure.getByRole("button", { name: "重試" })).toBeInViewport({ ratio: 1 });
  await expectNoSideScroll(page);
  await expect(markRows(customAnswer(page))).toHaveCount(1);
  await page.unroute(itsRead);

  // It was on the second page of the list and is on the first now; until that is read nothing moves.
  const found = page.waitForResponse((response) => {
    const { pathname, searchParams } = new URL(response.url());
    return pathname.endsWith("/exception-items") && searchParams.get("offset") === "0";
  });
  await failure.getByRole("button", { name: "重試" }).click();
  await found;
  await expect(moveButton(page, "previous")).toBeEnabled();
  await expect(moveButton(page, "next")).toBeEnabled();
  await moveButton(page, "next").click();
  await expectException(page, after);
  await moveButton(page, "previous").click();
  await expectException(page, open);
});

for (const language of LANGUAGES) {
  test(`[04-02-S494] 手機用上一項與下一項換 (${language})`, async ({ browser, page }) => {
    const words = WORDS[language];
    const made = await oneUnit(browser, page, CORRECTED.entities, {
      ...{ runType: "official_run", outputs: [entity] },
    });
    const left = await readExceptions(page, made);
    expect(left).toHaveLength(3);
    await page.setViewportSize(PHONE);
    await openException(page, made, left[1]!);
    await speak(page, language);

    await expect(page.getByTestId("ws-sample-column")).toBeHidden();
    await expect(sampleColumn(page)).toHaveCount(0);
    await expect(moveButton(page, "previous")).toHaveAccessibleName(words.previous);
    await expect(moveButton(page, "next")).toHaveAccessibleName(words.next);
    await expect(drawerHandle(page)).toBeVisible();
    await drawerHandle(page).click();
    await expect(guidelineDrawer(page)).toBeInViewport();
    await drawerHandle(page).click();

    await moveButton(page, "next").click();
    await expectException(page, left[2]!);
    await expect(moveButton(page, "next")).toHaveAttribute("aria-disabled", "true");
    await expect(moveButton(page, "previous")).not.toHaveAttribute("aria-disabled", "true");
  });
}

/** Where each of the four decisions stands on the screen. */
async function placesOf(page: Page): Promise<{ x: number; y: number }[]> {
  await expect(actionButtons(page)).toHaveCount(4);
  const boxes = await Promise.all(
    (await actionButtons(page).all()).map((each) => each.boundingBox()),
  );
  return boxes.map((box) => ({ x: box!.x, y: box!.y }));
}

/** Expects none of the four to have moved, down or aside. */
async function expectUnmoved(page: Page, before: readonly { x: number; y: number }[]) {
  for (const [index, { x, y }] of (await placesOf(page)).entries()) {
    expect(Math.abs(x - before[index]!.x), `x of decision ${String(index)}`).toBeLessThanOrEqual(1);
    expect(Math.abs(y - before[index]!.y), `y of decision ${String(index)}`).toBeLessThanOrEqual(1);
  }
}

test("[04-02-S495] 例外處置的題目文字只出現一次", async ({ browser, page }) => {
  const made = await oneUnit(
    browser,
    page,
    { ...CORRECTED.label, ...CORRECTED.entities },
    {
      ...{ runType: "official_run", outputs: [singleLabel, entity] },
    },
  );
  const left = await readExceptions(page, made);
  const label = left.find(({ outputType }) => outputType === singleLabel.type)!;
  const mark = left.find(({ outputType }) => outputType === entity.type)!;

  await test.step("(1) nothing chosen: in the question card", async () => {
    await openException(page, made, label);
    await expect(textsOnPage(page)).toHaveCount(1);
    await expect(questionText(page)).toHaveText(SENTENCE);
  });
  await test.step("(2) an answer of his own to the label: still there", async () => {
    await decideOn(page, "custom");
    await expect(customAnswer(page)).toBeVisible();
    await expect(textsOnPage(page)).toHaveCount(1);
    await expect(questionText(page)).toHaveText(SENTENCE);
  });
  await test.step("(3) to the entities: in the control, where it can be marked", async () => {
    await openException(page, made, mark);
    await expect(questionText(page)).toHaveText(SENTENCE);
    const button = actionButton(page, "custom");
    // Brings it into sight as the press would, and only then looks where it is.
    await button.click({ trial: true });
    const before = await placesOf(page);
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(customAnswer(page).getByRole("textbox").first()).toBeVisible();
    await expectUnmoved(page, before);
    await expect(questionText(page)).toHaveCount(0);
    await expect(textsOnPage(page)).toHaveCount(1);
    await markEntity(customAnswer(page), [1, 4], "ORG");
    await expect(markRows(customAnswer(page))).toHaveCount(1);
  });
});

test("選自訂答案時畫面不跳: a long and a short text, two widths, with the mouse and the keyboard", async ({
  browser,
  page,
}) => {
  const LONG = `${SENTENCE}${"。這一段很長，要捲動才看得到下面的處置".repeat(40)}`;
  const made = await disputedTask(browser, page, {
    ...{ name: "不跳", runType: "official_run", outputs: [entity] },
    records: Array.from({ length: 6 }, (_, n) => ({ message: n % 2 === 0 ? LONG : SENTENCE })),
    items: 4,
  });
  for (const unit of made.units) await leaveExceptions(made, unit, CORRECTED.entities);
  const left = await readExceptions(page, made);
  const lengths = new Map<string, number>();
  for (const { exceptionId } of left) {
    await openException(page, made, { exceptionId });
    const text = (await questionText(page).first().textContent()) ?? "";
    if (!lengths.has(text))
      lengths.set(
        text,
        left.findIndex((each) => each.exceptionId === exceptionId),
      );
  }
  const heights = new Map<string, number>();
  const heightOf = () =>
    page.evaluate(() => {
      const inner = document.querySelector('[data-testid="ws-content-scroll"]');
      return Math.max(inner?.scrollHeight ?? 0, document.documentElement.scrollHeight);
    });

  for (const size of [WIDE, PHONE]) {
    await page.setViewportSize(size);
    for (const index of lengths.values()) {
      const exception = left[index]!;
      for (const from of ["top", "just in sight"] as const) {
        for (const by of ["mouse", "keyboard"] as const) {
          await test.step(`${String(size.width)}, item ${String(index)}, ${from}, ${by}`, async () => {
            await openException(page, made, exception);
            heights.set("fresh", await heightOf());
            const [custom, adopt] = [actionButton(page, "custom"), actionButton(page, "annotator")];
            if (from === "just in sight") await custom.scrollIntoViewIfNeeded();
            // Where the top does not show them, the press itself brings them into sight.
            for (const button of [custom, adopt]) {
              if (by === "mouse") await button.click({ trial: true });
              else await button.focus();
              const before = await placesOf(page);
              if (by === "mouse") await button.click();
              else await page.keyboard.press("Enter");
              await expect(button).toHaveAttribute("aria-pressed", "true");
              await expect(customAnswer(page)).toHaveCount(button === custom ? 1 : 0);
              await expectUnmoved(page, before);
              await expect(button).toBeFocused();
            }
          });
        }
      }
    }
    await test.step(`${String(size.width)}: another item has no room left over`, async () => {
      const [from, to] = [left[0]!, left[1]!];
      await openException(page, made, to);
      const fresh = await heightOf();
      await openException(page, made, from);
      await decideOn(page, "custom");
      await decideOn(page, "annotator");
      await moveButton(page, "next").click();
      await expectException(page, to);
      await expect.poll(heightOf).toBe(fresh);
    });
  }
});

test("三種寬度都處置得完: long values, in both themes and both languages", async ({
  browser,
  page,
}) => {
  const LONG = "很長的摘要，在手機上一行放不下，所以要折行而不撐寬卡片。".repeat(8);
  const text = { ...freeText, config: { ...freeText.config, max_length: null } };
  const outputs = [singleLabel, text];
  const made = await disputedTask(browser, page, {
    ...{ name: "三種寬度", runType: "official_run", outputs, items: 3 },
    answers: () => answersTo(outputs, LONG),
  });
  for (const unit of made.units)
    await leaveExceptions(made, unit, { free_text: { text: `${LONG}（改過）` } }, undefined, {
      ...{ review: LONG, ruling: LONG },
    });
  const left = await readExceptions(page, made);
  for (const [index, size] of [WIDE, TABLET, NARROW].entries()) {
    await test.step(String(size.width), async () => {
      await page.setViewportSize(size);
      await openException(page, made, left[index]!);
      const card = (await exceptionCard(page).boundingBox())!;
      for (const language of LANGUAGES) {
        await speak(page, language);
        for (const theme of ["light", "dark"]) {
          await page.evaluate((name) => (document.documentElement.dataset.theme = name), theme);
          for (const button of [...(await actionButtons(page).all()), confirmButton(page)]) {
            await button.scrollIntoViewIfNeeded();
            const box = (await button.boundingBox())!;
            expect(box.x).toBeGreaterThanOrEqual(card.x);
            expect(box.x + box.width).toBeLessThanOrEqual(card.x + card.width);
            const cut = await button.evaluate((each) => each.scrollWidth - each.clientWidth);
            expect(cut).toBeLessThanOrEqual(0);
          }
          await expectNoSideScroll(page);
        }
      }
      await speak(page, "zh-TW");
      await decideOn(page, "custom");
      await customAnswer(page).getByRole("textbox").fill(LONG);
      await expectNoSideScroll(page);
      await confirmButton(page).click();
      if (index < 2) await expectException(page, left[index + 1]!);
      else await expectAtPool(page, made.task.id);
    });
  }
});

test("只用鍵盤處置: moves, decides, says why and confirms", async ({ browser, page }) => {
  const made = await oneUnit(
    browser,
    page,
    { ...CORRECTED.label, ...CORRECTED.text },
    {
      ...{ runType: "official_run", outputs: [singleLabel, freeText] },
    },
  );
  const [first, second] = await readExceptions(page, made);
  await openException(page, made, first!);
  await expect(moveButton(page, "next")).toBeEnabled();
  await page.keyboard.press("Alt+ArrowRight");
  await expectException(page, second!);
  await expect(exceptionName(page)).toBeFocused();
  await page.keyboard.press("Alt+ArrowLeft");
  await expectException(page, first!);
  await expect(exceptionName(page)).toBeFocused();

  /** From where he is: how many stops there are is not the point. */
  const tabTo = async (target: Locator) => {
    await expect(async () => {
      await page.keyboard.press("Tab");
      await expect(target).toBeFocused({ timeout: 50 });
    }).toPass({ timeout: 20_000, intervals: [0] });
  };
  await tabTo(actionButton(page, "reviewer"));
  await page.keyboard.press("Space");
  await expect(actionButton(page, "reviewer")).toHaveAttribute("aria-pressed", "true");
  await tabTo(dispositionReason(page));
  await page.keyboard.type("鍵盤寫的理由");
  // It cannot be undone, so nothing but the button confirms.
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(summary(page)).toContainText("positive");
  await expect(queueRows(page)).toHaveCount(2);
  await tabTo(confirmButton(page));
  await page.keyboard.press("Enter");
  await expectException(page, second!);
  await expect(exceptionName(page)).toBeFocused();
  expect(await readExceptions(page, made)).toHaveLength(1);
});

test("別人看不出有例外: an annotator and a reviewer it is not assigned to, before and after", async ({
  browser,
  page: leader,
}) => {
  const both = [singleLabel, freeText];
  for (const runType of ["dry_run", "official_run"] as const) {
    await test.step(runType, async () => {
      const made = await disputedTask(browser, leader, {
        ...{ name: "旁人看到的", runType, outputs: both, items: 1, others: ["沒有參與的審核員"] },
      });
      const unit = unitAt(made.units, 1);
      await leaveExceptions(
        made,
        unit,
        { ...CORRECTED.label, ...CORRECTED.text },
        (outputType) => (outputType === singleLabel.type ? "neither" : "annotator"),
        { review: "CANARY 審核理由", ruling: "CANARY 裁定理由" },
      );
      const account = made.team.annotators.find(({ name }) => name === unit.annotator.name)!;
      const { page: hers } = await signedInPerson(browser, account);
      const context = { taskId: made.task.id, runType };
      const itemId = unit.sample.datasetItemId;

      /** What her list and her item say. */
      const seen = async () => {
        await openListed(hers, context);
        const list = await listTable(hers).innerText();
        await hers.goto(workspaceAddress(context, itemId));
        await expect(annotationCard(hers)).toBeVisible();
        await expect(textsOnPage(hers).first()).toBeVisible();
        await expect(hers.getByTestId("ws-lock-notice")).toBeVisible();
        const workspace = await hers.getByTestId("ws-content-scroll").innerText();
        const { outputs, lock } = await readAnswer(hers, context, itemId);
        for (const words of [list, workspace]) expect(words).not.toMatch(TELLING);
        return { list, workspace, outputs, lock };
      };
      const [stranger] = made.others;
      const openStranger = async (state: string) => {
        await stranger!.goto(unitAddress(made.task.id, unit, "", runType));
        await expect(stranger!.getByTestId("ws-unit-state-pill")).toContainText(state);
      };

      const before = await seen();
      await openStranger("爭議中");
      await expect(stranger!.locator("body")).toContainText("待專案負責人處置");
      await expect(stranger!.locator("body")).not.toContainText("CANARY");
      const [exception] = await readExceptions(leader, made);
      await openException(leader, made, exception!);
      await dispositionReason(leader).fill("CANARY 處置理由");
      await decideOn(leader, "exclude");
      await confirmButton(leader).click();
      await expectAtPool(leader, made.task.id);

      const after = await seen();
      expect(after.outputs).toEqual(before.outputs);
      expect(after.list).toBe(before.list);
      if (runType === "dry_run") expect(after).toEqual(before);
      else {
        expect(before.workspace).toContain("審核中");
        expect(after.workspace).toContain("已定稿");
      }
      await openStranger("已定稿");
      await expect(finalCard(stranger!)).toContainText("排除於資料集");
      await expect(stranger!.locator("body")).not.toContainText("CANARY");
      // Neither of them can open what the project leader has.
      for (const page of [hers, stranger!]) {
        await page.goto(exceptionAddress(made));
        await expect(page.getByText("找不到這個任務")).toBeVisible();
        await expect(exceptionCard(page)).toHaveCount(0);
      }
    });
  }
});
