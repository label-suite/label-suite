/**
 * The answers at four widths, and what becomes of them (annotation-answering
 * 10.6; spec 04-02 §工作區的外殼, §題目怎麼呈現, §這一頁讀得到什麼; ui-design
 * §版面與控制項對照, §答案放在哪裡), in a real browser against the real back end.
 * Waits are web-first assertions or expect.poll; there is no fixed sleep.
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
  type AnsweringTask,
} from "../shared/annotation-answering.ts";
import {
  DESKTOP,
  PHONE,
  TABLET,
  listAddress,
  listTable,
  openAnnotationList,
  signedInPerson,
} from "../shared/annotation-list-page.ts";
import {
  GUIDELINE_TEXT,
  NOT_SAVED_NOTE,
  TRIPLE_STEPS,
  annotationCard,
  answerBlock,
  bypassTick,
  dragOver,
  expectPlace,
  guidelineColumn,
  markRows,
  markedText,
  pressIn,
  questionCard,
  questionText,
  readOwnItems,
  readableTask,
  sampleColumn,
  tripleRows,
  workspaceAddress,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { member } from "../shared/task-list-page.ts";

const NARROW = { width: 1024, height: 768 };
const WIDTHS = [
  ["375", PHONE],
  ["768", TABLET],
  ["1024", NARROW],
  ["1440", DESKTOP],
] as const;
/** Forty letters without a place to break at. */
const LONG = "ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMN";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("作答版面負責人"));
});

/** Makes the task and opens its first item as an annotator. */
async function openTask(
  browser: Browser,
  leaderPage: Page,
  task: AnsweringTask,
  size: { width: number; height: number } = DESKTOP,
): Promise<Page> {
  const { task: made, team } = await answeringTask(leaderPage, task);
  const { page } = await signedInPerson(browser, team.annotators[0]!, size);
  const [item] = await readOwnItems(page, { taskId: made.id });
  await page.goto(workspaceAddress({ taskId: made.id }, item!.datasetItemId));
  await expect(annotationCard(page)).toBeVisible();
  return page;
}

/** Neither the page scrolls sideways nor does anything stand out of the card. */
async function expectInside(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const root = document.documentElement;
        const card = document.querySelector("[data-testid=ws-annotation-card]");
        if (card === null) return ["no card"];
        const { left, right } = card.getBoundingClientRect();
        const outside = [...card.querySelectorAll("*")].filter((each) => {
          const box = each.getBoundingClientRect();
          return box.width > 0 && (box.right > right + 1 || box.left < left - 1);
        });
        return [
          ...(root.scrollWidth > root.clientWidth + 1 ? ["the page scrolls sideways"] : []),
          ...outside.map((each) => `${each.tagName} ${each.textContent.slice(0, 20)}`),
        ];
      }),
    )
    .toEqual([]);
}

test("[04-02-S01] 桌機三欄就位: a row of the list opens the list, the question with its answers and the guidelines side by side", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  const person = await signedInPerson(browser, team.annotators[0]!);
  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  await listTable(person.page)
    .getByRole("link", { name: /^編輯 / })
    .nth(2)
    .click();

  await expectPlace(person.page, 3, 10);
  await expect(sampleColumn(person.page)).toBeInViewport();
  await expect(questionText(person.page)).toBeInViewport();
  const guide = guidelineColumn(person.page);
  await expect(guide).toBeInViewport();
  await expect(guide).toContainText(task.name);
  await expect(guide.getByTestId("ws-instructions-text")).toHaveText(GUIDELINE_TEXT);
  const [list, question, right] = await Promise.all(
    [sampleColumn(person.page), questionCard(person.page), guide].map(
      async (part) => (await part.boundingBox())!,
    ),
  );
  // Side by side: each one ends before the next begins, and all three share a height.
  for (const [one, following] of [
    [list!, question!],
    [question!, right!],
  ] as const) {
    expect(one.width).toBeGreaterThan(0);
    expect(one.x + one.width).toBeLessThanOrEqual(following.x);
    expect(one.y).toBeLessThan(following.y + following.height);
    expect(following.y).toBeLessThan(one.y + one.height);
  }
  // No page header: the one title is for screen readers.
  const title = await person.page.getByRole("heading", { level: 1 }).boundingBox();
  expect(title!.height).toBeLessThanOrEqual(1);
  await expect(person.page.getByText(NOT_SAVED_NOTE)).toBeVisible();
  // The answers stand under the question, and can be used.
  const block = answerBlock(person.page, "單一標籤");
  const label = block.getByRole("button", { name: "退款", exact: true });
  await expect(label).toBeInViewport();
  await label.click();
  await expect(label).toHaveAttribute("aria-pressed", "true");
  await expect(person.page.getByRole("button", { name: /儲存草稿|送出標記/ })).toHaveCount(0);
});

test("配對任務的小標: two columns of one width at 1440 and 1024, one below the other at 768 and 375", async ({
  browser,
  page: leaderPage,
}) => {
  const page = await openTask(browser, leaderPage, {
    name: "配對",
    outputs: [OUTPUTS.singleLabel],
    itemNames: ["前提", ""],
    records: questions(2, undefined, PAIR),
  });
  const segments = questionCard(page).getByTestId("preview-segment");

  for (const [name, size] of WIDTHS) {
    await page.setViewportSize(size);
    await expect(segments.getByTestId("preview-item-name")).toHaveText(["前提", "hypothesis"]);
    await expect(questionText(page)).toHaveText([PAIR.premise, PAIR.hypothesis]);
    const sideBySide = size.width >= 1024;
    await expect
      .poll(async () => {
        const [first, second] = [
          await segments.nth(0).boundingBox(),
          await segments.nth(1).boundingBox(),
        ];
        if (first === null || second === null) return "not drawn";
        if (Math.abs(first.width - second.width) > 1) return "not one width";
        if (Math.abs(first.y - second.y) <= 1 && second.x > first.x + first.width)
          return "side by side";
        if (Math.abs(first.x - second.x) <= 1 && second.y >= first.y + first.height)
          return "one below the other";
        return "neither";
      }, `at ${name}`)
      .toBe(sideBySide ? "side by side" : "one below the other");
    await expectInside(page);
  }
});

for (const [name, size] of WIDTHS) {
  test(`八種都按得到: at ${name} six types in one task, and nothing scrolls sideways`, async ({
    browser,
    page: leaderPage,
  }) => {
    const page = await openTask(
      browser,
      leaderPage,
      { name: "六種", outputs: SIX_OUTPUTS, records: questions(2, () => ({ source: EVIDENCE })) },
      size,
    );
    await expectInside(page);

    await pressIn(answerBlock(page, "單一標籤"), "neutral");
    const unified = answerBlock(page, "整合預覽");
    await dragOver(markedText(unified), 1, 4);
    await pressIn(unified, "ORG");
    await expect(markRows(unified)).toHaveCount(1);
    await pressIn(unified, "ORG");
    for (const [step, [from, to]] of [
      [TRIPLE_STEPS[0], [1, 4]],
      [TRIPLE_STEPS[1], [4, 7]],
      [TRIPLE_STEPS[2], [1, 4]],
    ] as const) {
      await dragOver(markedText(unified), from, to);
      await pressIn(unified, step);
    }
    await pressIn(unified, "新增");
    await expect(tripleRows(unified)).toHaveCount(1);
    await answerBlock(page, "單維度").getByRole("spinbutton").fill("4");
    await expect(answerBlock(page, "單維度").getByRole("slider")).toHaveValue("4");
    const sequence = answerBlock(page, "序列標註");
    await dragOver(markedText(sequence), 7, 10);
    await pressIn(sequence, "PER");
    await expect(markRows(sequence)).toHaveCount(1);
    const text = answerBlock(page, "自由文字");
    await text.getByRole("textbox", { name: "請用一句話摘要" }).fill("很好😀");
    await expect(text).toContainText("3 / 20");
    await bypassTick(text).click();
    await expect(bypassTick(text)).toHaveAttribute("aria-pressed", "true");
    await expectInside(page);
  });
}

test("八種都按得到: the tree and several scores at all four widths", async ({
  browser,
  page: leaderPage,
}) => {
  const page = await openTask(browser, leaderPage, {
    name: "兩種",
    outputs: [OUTPUTS.multiLabel, OUTPUTS.multiDimension],
    records: questions(2),
  });
  const tree = answerBlock(page, "多標籤");
  const scores = answerBlock(page, "多維度");

  for (const [index, [, size]] of WIDTHS.entries()) {
    await page.setViewportSize(size);
    await tree.getByTestId("taxonomy-selector-trigger").click();
    const refused = index === 3;
    const option = page
      .getByTestId("taxonomy-preview-option")
      .filter({ hasText: ["joy", "sadness", "surprise", "neutral"][index]! });
    // Over the limit of three it is drawn as disabled, but a click still says why.
    await option.click({ force: refused });
    if (refused) {
      await expect(
        page.getByText("已達最多可選數量（3），請先移除一個再選", { exact: true }).last(),
      ).toBeInViewport();
    }
    await page.keyboard.press("Escape");
    await expect(tree.getByTestId("taxonomy-selected-path")).toHaveCount(Math.min(index + 1, 3));
    await scores
      .getByRole("spinbutton")
      .nth(1)
      .fill(String(index + 2));
    await expect(scores.getByRole("slider").nth(1)).toHaveValue(String(index + 2));
    await expectInside(page);
  }
});

test("很長的名稱在手機: forty letters stay in the card, and what they name can be deleted", async ({
  browser,
  page: leaderPage,
}) => {
  const long = [{ name: LONG, color: "#10B981" }];
  const page = await openTask(
    browser,
    leaderPage,
    {
      name: "長名稱",
      outputs: [
        {
          ...OUTPUTS.multiLabel,
          config: {
            ...OUTPUTS.multiLabel.config,
            label_options: [{ id: "long", ...long[0], children: [] }],
          },
        },
        { ...OUTPUTS.entity, config: { ...OUTPUTS.entity.config, entities: long } },
        { ...OUTPUTS.relation, config: { ...OUTPUTS.relation.config, relation_types: [LONG] } },
      ],
      records: questions(2),
    },
    PHONE,
  );
  const tree = answerBlock(page, "多標籤");
  const unified = answerBlock(page, "整合預覽");

  await tree.getByTestId("taxonomy-selector-trigger").click();
  await page.getByTestId("taxonomy-preview-option").click();
  await page.keyboard.press("Escape");
  await dragOver(markedText(unified), 1, 4);
  await pressIn(unified, LONG);
  await pressIn(unified, LONG);
  for (const step of TRIPLE_STEPS) {
    await dragOver(markedText(unified), 1, 4);
    await pressIn(unified, step);
  }
  await pressIn(unified, "新增");
  await expectInside(page);
  await pressIn(unified, "類型");
  await page.getByRole("button", { name: LONG, exact: true }).last().click();
  await expect(tripleRows(unified)).toContainText(LONG);
  await expectInside(page);

  await tripleRows(unified).getByRole("button", { name: "刪除" }).click();
  await expect(tripleRows(unified)).toHaveCount(0);
  await markRows(unified).getByRole("button", { name: "刪除" }).click();
  await expect(markRows(unified)).toHaveCount(0);
});

test("作答留到什麼時候: another language keeps it, a reload clears it as the sentence says", async ({
  browser,
  page: leaderPage,
}) => {
  const page = await openTask(browser, leaderPage, {
    name: "留著與清掉",
    outputs: [OUTPUTS.singleLabel, OUTPUTS.sequence],
    records: questions(2),
  });
  const chosen = annotationCard(page).getByRole("button", { name: "negative", exact: true });
  const marks = annotationCard(page).getByTestId("sequence-span");
  await expect(page.getByText(NOT_SAVED_NOTE)).toBeVisible();
  const address = page.url();
  await dragOver(annotationCard(page).getByTestId("sequence-source-text"), 1, 4);
  await pressIn(annotationCard(page), "ORG");
  await chosen.click();
  await expect(marks).toHaveText(["台積電"]);

  await switchLanguage(page, "en");
  await expect(page.getByText("You can try answering for now", { exact: false })).toBeVisible();
  await expect(annotationCard(page).getByRole("heading", { name: "Marked spans" })).toBeVisible();
  await expect(chosen).toHaveAttribute("aria-pressed", "true");
  await expect(marks).toHaveText(["台積電"]);
  await switchLanguage(page, "zh-TW");
  await expect(chosen).toHaveAttribute("aria-pressed", "true");

  // Nobody asks whether to leave: nothing was promised.
  let asked = false;
  page.on("dialog", (dialog) => {
    asked = true;
    void dialog.accept();
  });
  await page.reload();
  await expect(page.getByText(NOT_SAVED_NOTE)).toBeVisible();
  await expect(chosen).toHaveAttribute("aria-pressed", "false");
  await expect(marks).toHaveCount(0);
  await expect(page.getByText(SENTENCE).first()).toBeVisible();
  expect(page.url()).toBe(address);
  expect(asked).toBe(false);
});
