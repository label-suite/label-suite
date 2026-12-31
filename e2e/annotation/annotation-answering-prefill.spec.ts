/**
 * What an item starts with, in a real browser against the real back end
 * (annotation-answering 10.5; spec 04-02 §預填, §整合預覽的宣告預填欄位有另一道守門):
 * a column prefills only when the whole dataset has a value in it, an empty
 * list is a value, nothing says why something is not prefilled, and nothing
 * protected is anywhere near an annotator. Whether an item counts as answered is
 * not shown yet, so it is proved beside `answer-check.ts`. Waits are web-first
 * assertions; there is no fixed sleep.
 */
import type { Browser, Locator, Page, Response } from "@playwright/test";

import {
  EVIDENCE,
  OUTPUTS,
  PREFILLS,
  SENTENCE,
  answeringTask,
  questions,
  readItem,
  type AnsweringTask,
  type ItemContent,
} from "../shared/annotation-answering.ts";
import { DESKTOP, signedInPerson } from "../shared/annotation-list-page.ts";
import {
  annotationCard,
  answerBlock,
  bypassTick,
  markRows,
  pressIn,
  readOwnItems,
  tripleRows,
  workspaceAddress,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { member } from "../shared/task-list-page.ts";
import { moveItems } from "../shared/trial-rounds.ts";

const NO_ENTITIES = "這筆資料沒有可以連的實體，請勾選「無法判定 (Bypass)」。";
const NO_ENTITIES_EN =
  'This item has no entities to connect. Select "Unable to determine (Bypass)".';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("預填負責人"));
});

/**
 * Makes the task and opens, as an annotator, the first item of hers whose
 * question ends with `ending`. With `elsewhere` she has no item that ends so.
 */
async function openItem(
  browser: Browser,
  leaderPage: Page,
  task: AnsweringTask,
  ending: string,
  elsewhere?: string,
): Promise<{ page: Page; taskId: string; itemId: string }> {
  const { task: made, team } = await answeringTask(leaderPage, task);
  const mine = team.annotators[0]!;
  const { page } = await signedInPerson(browser, mine);
  const items: ItemContent[] = [];
  for (const { datasetItemId } of await readOwnItems(page, { taskId: made.id })) {
    items.push(await readItem(page, made.id, datasetItemId));
  }
  const having = (words: string) =>
    items.filter(({ fields }) =>
      fields.some(({ role, text }) => role === "input" && text.endsWith(words)),
    );
  if (elsewhere !== undefined) {
    const others = having(elsewhere).map(({ datasetItemId }) => datasetItemId);
    if (others.length > 0) moveItems(made.id, mine, others);
  }
  const itemId = having(ending)[0]!.datasetItemId;
  await page.goto(workspaceAddress({ taskId: made.id }, itemId));
  await expect(annotationCard(page)).toBeVisible();
  return { page, taskId: made.id, itemId };
}

/** Three records whose questions end with a word; the round lists two of them. */
function threeRecords(
  words: readonly [string, string, string],
  columns: (word: string) => Record<string, unknown>,
): Record<string, unknown>[] {
  return words.map((word) => ({ message: `${SENTENCE}${word}`, ...columns(word) }));
}

/** The entities drawn in the text of a block. */
function drawn(block: Locator): Locator {
  return block.getByTestId("sequence-span");
}

/** Nothing on the card says that, or why, something was not brought in. */
async function expectSilence(page: Page): Promise<void> {
  await expect(annotationCard(page).getByTestId("prefill-error-list")).toHaveCount(0);
  await expect(annotationCard(page).getByRole("alert")).toHaveCount(0);
  await expect(annotationCard(page)).not.toContainText(/預填|未帶入|沒有值/);
}

test.describe("[04-02-S106] 純模式不給編實體", () => {
  const cases = [
    { name: "every record has entities", words: ["有", "有", "有"], opened: "有", entities: 2 },
    { name: "this one has an empty list", words: ["有", "空", "空"], opened: "空", entities: 0 },
    { name: "another record has no value", words: ["有", "有", "無"], opened: "有", entities: 0 },
    { name: "another one has an empty list", words: ["有", "有", "空"], opened: "有", entities: 2 },
  ] as const;

  for (const { name, words, opened, entities } of cases) {
    test(name, async ({ browser, page: leaderPage }) => {
      const valueOf = (word: string) =>
        word === "有" ? PREFILLS.triples : word === "空" ? [] : null;
      const { page } = await openItem(
        browser,
        leaderPage,
        {
          name: "關係識別",
          outputs: [OUTPUTS.relation],
          outputColumns: ["known"],
          records: threeRecords(words, (word) => ({ known: valueOf(word) })),
        },
        opened,
      );

      for (const language of ["zh-TW", "en"] as const) {
        if (language === "en") await switchLanguage(page, language);
        const sentence = language === "en" ? NO_ENTITIES_EN : NO_ENTITIES;
        const block = annotationCard(page);
        await expect(block.getByRole("button", { name: "E1/Arg1", exact: true })).toBeVisible();
        await expect(drawn(block)).toHaveText(entities === 0 ? [] : ["台積電", "魏哲家"]);
        await expect(tripleRows(block)).toHaveCount(entities === 0 ? 0 : 1);
        await expect(block.getByText(sentence, { exact: true })).toHaveCount(
          entities === 0 ? 1 : 0,
        );
        // No entity types, no list of entities, and nothing to add or delete one with.
        await expect(
          block.getByText(/^(實體類型|已標記實體|Entity Type|Entity List)$/),
        ).toHaveCount(0);
        await expect(block.getByRole("button", { name: /^(PER|ORG|LOC)$/ })).toHaveCount(0);
        await expect(markRows(block)).toHaveCount(0);
        await expect(block.getByRole("alert")).toHaveCount(0);
      }
    });
  }
});

test.describe("有預填就以實際值初始化", () => {
  test("a label is chosen, and can be changed", async ({ browser, page: leaderPage }) => {
    const { page } = await openItem(
      browser,
      leaderPage,
      {
        name: "單選標籤",
        outputs: [OUTPUTS.singleLabel],
        outputColumns: ["y"],
        records: questions(3, () => ({ y: PREFILLS.label })),
      },
      SENTENCE,
    );
    const block = answerBlock(page, "單一標籤");
    const label = (name: string) => block.getByRole("button", { name, exact: true });

    await expect(label("positive")).toHaveAttribute("aria-pressed", "true");
    await expectSilence(page);
    await pressIn(block, "negative");
    await expect(label("negative")).toHaveAttribute("aria-pressed", "true");
    await expect(label("positive")).toHaveAttribute("aria-pressed", "false");
  });

  for (const { name, block: title, output, value } of [
    {
      name: "labels of a tree",
      block: "多標籤",
      output: OUTPUTS.multiLabel,
      value: PREFILLS.paths as unknown,
    },
    {
      name: "ranges",
      block: "序列標註",
      output: OUTPUTS.sequence,
      value: PREFILLS.spans as unknown,
    },
  ]) {
    test(`${name}: an item with an empty list starts blank, the others with theirs`, async ({
      browser,
      page: leaderPage,
    }) => {
      const { page, taskId } = await openItem(
        browser,
        leaderPage,
        {
          name: "空清單",
          outputs: [output],
          outputColumns: ["y"],
          records: threeRecords(["有", "空", "空"], (word) => ({ y: word === "有" ? value : [] })),
        },
        "空",
      );
      const block = answerBlock(page, title);

      await expect(block).toBeVisible();
      await expect(drawn(block)).toHaveCount(0);
      await expect(block.getByTestId("taxonomy-selected-path")).toHaveCount(0);
      await expect(markRows(block)).toHaveCount(0);
      await expect(bypassTick(block)).toHaveAttribute("aria-pressed", "false");
      await expectSilence(page);
      // The column does prefill: an empty list is a value, so every item has its entry.
      for (const { datasetItemId } of await readOwnItems(page, { taskId })) {
        const { prefills, fields } = await readItem(page, taskId, datasetItemId);
        expect(prefills.map((each) => each.value.shape === "empty")).toEqual([
          fields[0]!.text.endsWith("空"),
        ]);
      }
    });
  }
});

/**
 * The two cases with declared entities cannot be made through the page: the
 * product refuses a background column in which a record has no value or an empty
 * list, and no page declares a prefill column. `answeringTask` therefore stores
 * the column's use together with the declaration, directly in the draft. The
 * dataset is one file here; two files are proved by the back end's
 * test_workspace_prefill.py.
 */
test.describe("[04-02-S385] 少一筆就整欄不預填", () => {
  const entities = {
    outputs: [OUTPUTS.entity, OUTPUTS.relation],
    declared: { [OUTPUTS.entity.type]: "known" },
  };
  const cases: {
    name: string;
    title: string;
    odd: unknown;
    marks: string[];
    task: Omit<AnsweringTask, "records" | "name">;
    column: string;
    value: unknown;
  }[] = [
    {
      name: "a label, and one record has no value",
      title: "單一標籤",
      task: { outputs: [OUTPUTS.singleLabel], outputColumns: ["y"] },
      column: "y",
      value: PREFILLS.label,
      odd: null,
      marks: [],
    },
    {
      name: "declared entities, and one record has no value",
      title: "整合預覽",
      task: entities,
      column: "known",
      value: PREFILLS.spans,
      odd: null,
      marks: [],
    },
    {
      name: "declared entities, and one record has an empty list",
      title: "整合預覽",
      task: entities,
      column: "known",
      value: PREFILLS.spans,
      odd: [],
      marks: ["台積電"],
    },
  ];

  for (const { name, title, task, column, value, odd, marks } of cases) {
    test(name, async ({ browser, page: leaderPage }) => {
      const { page, taskId, itemId } = await openItem(
        browser,
        leaderPage,
        {
          ...task,
          name: "少一筆",
          records: threeRecords(["有", "有", "異"], (word) => ({
            [column]: word === "異" ? odd : value,
          })),
        },
        "有",
        "異",
      );
      const block = answerBlock(page, title);

      await expect(block).toBeVisible();
      await expect(block.getByRole("button", { pressed: true })).toHaveCount(0);
      await expect(drawn(block)).toHaveText(marks);
      await expectSilence(page);
      // The one that is different is not hers, and the answer gives no reason.
      const { prefills, answer, ...rest } = await readItem(page, taskId, itemId);
      expect(prefills).toHaveLength(marks.length);
      expect(Object.keys(rest).sort()).toEqual(["cycleNo", "datasetItemId", "fields", "roundNo"]);
      // Her own answer, of which there is none yet: it says nothing of the column either.
      expect(answer).toEqual({
        changeableAfterSubmission: true,
        lock: null,
        outputs: null,
        revision: expect.any(String),
        savedAt: null,
        status: "pending",
      });
    });
  }
});

test("宣告欄位用途是背景參考就載入: the declared column's entities, and nothing of another one", async ({
  browser,
  page: leaderPage,
}) => {
  const { page } = await openItem(
    browser,
    leaderPage,
    {
      name: "宣告欄位",
      outputs: [OUTPUTS.entity, OUTPUTS.relation],
      declared: { [OUTPUTS.entity.type]: "known" },
      roles: { entities: "unused" },
      records: questions(3, () => ({
        source: EVIDENCE,
        known: PREFILLS.spans,
        entities: [{ start: 7, end: 10, label: "PER", note: "CANARY-note" }],
      })),
    },
    SENTENCE,
  );
  const block = answerBlock(page, "整合預覽");

  await expect(drawn(block)).toHaveText(["台積電"]);
  await expect(markRows(block)).toHaveCount(1);
  await expect(markRows(block)).toContainText("(1, 4)");
  await expect(page.getByText(EVIDENCE)).toBeVisible();
  expect(await page.content()).not.toContain("CANARY-note");
  expect(await page.content()).not.toMatch(/>entities</);
});

test("受保護的資料不在預填裡: the page, the address, the storage and every answer to the browser", async ({
  browser,
  page: leaderPage,
}) => {
  // Each mark is in a name, in a value, or both; the public one shows that the search finds things.
  const secret = {
    "CANARY-name-answer": "CANARY-value-answer",
    "CANARY-name-other": "CANARY-value-other",
    "CANARY-name-unused": "CANARY-value-unused",
  };
  const { task: made, team } = await answeringTask(leaderPage, {
    name: "受保護的內容",
    outputs: [OUTPUTS.singleLabel, OUTPUTS.sequence],
    outputColumns: ["y"],
    records: questions(3, (index) => ({
      y: [{ start: 1, end: 4, label: index === 0 ? "ORG" : "PUBMARK-label" }],
      ...secret,
      // Only its name can be looked for: the platform takes known splits only.
      "CANARY-name-split": index === 0 ? "test" : "train",
    })),
    kept: {
      answer: "CANARY-name-answer",
      split: "CANARY-name-split",
      other: "CANARY-name-other",
    },
  });
  const { page } = await signedInPerson(browser, team.annotators[0]!);
  const [first, second] = await readOwnItems(page, { taskId: made.id });
  const answers: Promise<string>[] = [];
  const collect = (response: Response) => {
    if (response.url().includes("/api/v1/")) {
      answers.push(
        response.text().then(
          (body) => `${response.url()} ${JSON.stringify(response.headers())} ${body}`,
          () => response.url(),
        ),
      );
    }
  };
  page.on("response", collect);

  await page.goto(workspaceAddress({ taskId: made.id }, first!.datasetItemId));
  const block = answerBlock(page, "序列標註");
  await expect(block).toBeVisible();
  // She works on it, so whatever an answer could leave behind would be there.
  await pressIn(answerBlock(page, "單一標籤"), "neutral");
  await page.goto(workspaceAddress({ taskId: made.id }, second!.datasetItemId));
  await expect(block).toBeVisible();
  await expect(annotationCard(page)).toBeVisible();
  page.off("response", collect);

  const places = {
    "the page": await page.content(),
    "the address": page.url(),
    "the browser storage": await page.evaluate(() =>
      JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }]),
    ),
    "an answer": (await Promise.all(answers)).join("\n"),
  };
  expect(places["an answer"]).toContain("PUBMARK-label");
  for (const [where, text] of Object.entries(places)) {
    expect(text, `a protected mark in ${where}`).not.toContain("CANARY-");
  }
});
