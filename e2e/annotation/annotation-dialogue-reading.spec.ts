/**
 * Reading a dialogue turn by turn, against the real back end (dialogue-answering
 * task 10.2; spec 04-02 §對話串資料的整合預覽 第 1–5, 9–11, 18 條): what stands in
 * a row, who replies to whom, what never reaches the annotator, and that
 * nothing is cut off or runs over the side. Waits are web-first assertions.
 */
import type { Browser, Locator, Page, Response } from "@playwright/test";

import { OUTPUTS } from "../shared/annotation-answering.ts";
import {
  LONG_TALK,
  THREAD,
  UNNAMED_PART,
  dialogueTask,
  openTalk,
  turnRow,
  turnText,
  type DialogueTask,
} from "../shared/annotation-dialogue.ts";
import { DESKTOP, signedInPerson } from "../shared/annotation-list-page.ts";
import {
  annotationCard,
  answerBlock,
  dialogueMarkRows,
  dragOver,
  pressIn,
  questionCard,
  standStill,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { member } from "../shared/task-list-page.ts";

const ENTITY = "實體辨識";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("對話串負責人"));
});

/** Makes the task and signs its first annotator in. */
async function asAnnotator(
  browser: Browser,
  leaderPage: Page,
  task: Partial<DialogueTask>,
): Promise<{ page: Page; taskId: string }> {
  const { task: made, team } = await dialogueTask(leaderPage, {
    outputs: [OUTPUTS.entity],
    talks: [LONG_TALK],
    ...task,
  });
  const { page } = await signedInPerson(browser, team.annotators[0]!);
  return { page, taskId: made.id };
}

/** Collects every answer of the platform until the function it returns is called. */
function listen(page: Page): () => Promise<string> {
  const answers: Promise<string>[] = [];
  const collect = (response: Response) => {
    if (!response.url().includes("/api/v1/")) return;
    answers.push(
      response.text().then(
        (body) => `${response.url()} ${JSON.stringify(response.headers())} ${body}`,
        () => response.url(),
      ),
    );
  };
  page.on("response", collect);
  return async () => {
    page.off("response", collect);
    return (await Promise.all(answers)).join("\n");
  };
}

/** To whom a turn says it replies; null for nobody, in which case it is not indented either. */
async function replyOf(block: Locator, place: number): Promise<string | null> {
  const tag = turnRow(block, place).getByTestId("dialogue-reply-tag");
  const said = (await tag.count()) === 0 ? null : await tag.textContent();
  const indent = await turnRow(block, place).evaluate((row) =>
    Number.parseFloat(getComputedStyle(row).paddingLeft),
  );
  expect(indent, `the indent of turn ${String(place)}`).toBe(said === null ? 0 : 32);
  return said;
}

/** Whether the whole page can be moved sideways. */
const runsOver = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

test("[04-02-S119] 對話串一則一列: and the part no setting names is in nothing the browser gets", async ({
  browser,
  page: leader,
}) => {
  const { page, taskId } = await asAnnotator(browser, leader, {});
  const heard = listen(page);
  await openTalk(page, taskId, "第3則");
  const block = answerBlock(page, ENTITY);
  const row = turnRow(block, 2);

  await expect(row.getByTestId("dialogue-avatar")).toHaveText("L");
  await expect(row.getByTestId("dialogue-speaker")).toHaveText("Lin");
  await expect(row.getByTestId("dialogue-utt-id")).toHaveText("#2");
  expect(await turnText(block, 2).evaluate((text) => (text as HTMLElement).innerText)).toBe(
    LONG_TALK[1]!.say,
  );
  const [head, text] = [
    await row.getByTestId("dialogue-utt-id").boundingBox(),
    await turnText(block, 2).boundingBox(),
  ];
  expect(text!.y, "the text under the line with the name").toBeGreaterThanOrEqual(
    head!.y + head!.height - 1,
  );
  const line = (await turnText(block, 3).boundingBox())!.height;
  expect(text!.height, "two lines").toBeGreaterThan(line * 1.5);

  const places = {
    "the page": await page.content(),
    "the address": page.url(),
    "an answer": await heard(),
  };
  expect(places["an answer"], "the search finds what is there").toContain("第3則");
  for (const [where, said] of Object.entries(places))
    for (const secret of [UNNAMED_PART.name, UNNAMED_PART.value, "還有別的"])
      expect(said, `${secret} in ${where}`).not.toContain(secret);
});

test("[04-02-S120] 所有發言都能標: all 25 are there, and the last one can be marked", async ({
  browser,
  page: leader,
}) => {
  const { page, taskId } = await asAnnotator(browser, leader, {});
  await openTalk(page, taskId, "第3則");
  const block = answerBlock(page, ENTITY);

  await expect(block.getByTestId("dialogue-thread-row")).toHaveCount(25);
  await expect(page.getByText(/載入更多|展開/)).toHaveCount(0);
  await dragOver(turnText(block, 25), 5, 8);
  await pressIn(block, "ORG");
  await expect(dialogueMarkRows(block)).toHaveText(["ORG台積電(#25: 5, 8)刪除"]);
});

test("誰回覆誰", async ({ browser, page: leader }) => {
  const turns = (...given: [number | string, number | string | null, string?, string?][]) =>
    given.map(([turn_no, reply_to, say = "好", who = "Lin"]) => ({ turn_no, reply_to, say, who }));
  const { page, taskId } = await asAnnotator(browser, leader, {
    talks: [
      LONG_TALK,
      turns([1, null, "甲案"], [2, null], [2, 2]),
      turns([1, null, "乙案"], [1, null], [3, 1]),
      turns([1, null, "丙案"], [2, null], [3, "1"]),
      turns([1, 3, "丁案"], [2, null], [3, 1]),
      turns([1, null, "戊案", "王小明"], [2, null, "@王小明 你好"], [3, 99]),
    ],
  });
  const block = answerBlock(page, ENTITY);
  const to = (number: string) => `跨發言 · 回應 #${number}`;

  await test.step("[04-02-S126] 回覆值指向自己就不顯示", async () => {
    await openTalk(page, taskId, "第3則");
    expect(await replyOf(block, 5)).toBeNull();
    expect(await replyOf(block, 6)).toBe(to("7"));
    expect(await replyOf(block, 7)).toBe(to("6"));
  });
  for (const [talk, said] of [
    ["甲案", null],
    ["乙案", to("1")],
    ["丙案", to("1")],
    ["丁案", to("1")],
  ] as const)
    await test.step(`[04-02-S448] 回覆對象照編號的文字認: ${talk}`, async () => {
      await openTalk(page, taskId, talk);
      expect(await replyOf(block, 3)).toBe(said);
    });
  await test.step("[04-02-S459] 不從文字推測回覆對象", async () => {
    await openTalk(page, taskId, "戊案");
    await expect(turnText(block, 2)).toHaveText("@王小明 你好");
    expect(await replyOf(block, 2)).toBeNull();
  });
  await test.step("[03-02-S47] 回覆對象留空就是根發言, and one nobody has is no different", async () => {
    expect(await replyOf(block, 1)).toBeNull();
    expect(await replyOf(block, 3)).toBeNull();
  });
});

for (const thread of [THREAD, null])
  test(`[04-02-S131] 只渲染輸入欄位: ${thread === null ? "no dialogue fields are set" : "a dialogue"}`, async ({
    browser,
    page: leader,
  }) => {
    const secrets = {
      "CANARY-name-output": "CANARY-value-output",
      "CANARY-name-unused": "CANARY-value-unused",
      "CANARY-name-answer": "CANARY-value-answer",
      "CANARY-name-other": "CANARY-value-other",
    };
    const { page, taskId } = await asAnnotator(browser, leader, {
      thread,
      talks: [LONG_TALK.slice(0, 3)],
      more: () => ({ source: "這一段是背景參考", ...secrets }),
      outputColumns: ["CANARY-name-output"],
      kept: { answer: "CANARY-name-answer", other: "CANARY-name-other" },
    });
    const heard = listen(page);
    await openTalk(page, taskId, "第3則");
    const block = answerBlock(page, ENTITY);

    await expect(block).toContainText("第3則");
    await expect(block).not.toContainText("背景參考");
    await expect(questionCard(page)).toContainText("這一段是背景參考");
    await expect(questionCard(page)).not.toContainText("第3則");
    const answers = await heard();
    expect(answers).toContain("這一段是背景參考");
    // Without the fields the whole public column is shown, its unnamed part among it.
    const known = (said: string) =>
      thread === null ? said.replaceAll(UNNAMED_PART.value, "") : said;
    expect(known(await page.content())).not.toContain("CANARY-");
    expect(known(answers)).not.toContain("CANARY-");
  });

test("很長的名字與編號: they wrap, the avatar stays round, and no width can be moved sideways", async ({
  browser,
  page: leader,
}) => {
  const long = "a".repeat(40);
  const { page, taskId } = await asAnnotator(browser, leader, {
    talks: [[{ who: long, turn_no: long, say: `很長的${long}` }, ...LONG_TALK.slice(1, 7)]],
  });
  await openTalk(page, taskId, "很長的");
  const block = answerBlock(page, ENTITY);
  for (const width of [375, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    const box = await turnRow(block, 1).getByTestId("dialogue-avatar").boundingBox();
    expect([box!.width, box!.height], `the avatar at ${String(width)}`).toEqual([28, 28]);
    expect(await runsOver(page), `sideways at ${String(width)}`).toBe(false);
    for (const part of ["dialogue-speaker", "dialogue-utt-id", "dialogue-text"]) {
      const cut = await turnRow(block, 1)
        .getByTestId(part)
        .evaluate((element) => {
          const card = element.closest("[data-testid=dialogue-block]")!.getBoundingClientRect();
          return Array.from(element.getClientRects()).some(({ right }) => right > card.right);
        });
      expect(cut, `${part} at ${String(width)}`).toBe(false);
    }
  }
  await page.setViewportSize({ width: 375, height: 800 });
  const speaker = await turnRow(block, 1).getByTestId("dialogue-speaker").boundingBox();
  const line = await turnRow(block, 2).getByTestId("dialogue-speaker").boundingBox();
  expect(speaker!.height, "the name on more than one line").toBeGreaterThan(line!.height * 1.5);
});

test("預估高度: as high as a row with one line, and the last row stands still once it is in sight", async ({
  browser,
  page: leader,
}) => {
  const talk = Array.from({ length: 400 }, (_, index) => ({
    who: "Lin",
    turn_no: index + 1,
    reply_to: null,
    say: `第${String(index + 1)}則`,
  }));
  const { page, taskId } = await asAnnotator(browser, leader, { talks: [talk] });
  await openTalk(page, taskId, "第3則");
  const block = answerBlock(page, ENTITY);
  await expect(annotationCard(page)).toBeVisible();

  const { real, guessed } = await turnRow(block, 3).evaluate((row) => {
    const style = getComputedStyle(row);
    const padding = Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
    const guess = /([\d.]+)px/.exec(style.getPropertyValue("contain-intrinsic-block-size"));
    return {
      real: row.getBoundingClientRect().height - padding,
      guessed: Number.parseFloat(guess?.[1] ?? "NaN"),
    };
  });
  expect(Math.abs(real - guessed), `${String(real)} and ${String(guessed)}`).toBeLessThanOrEqual(2);

  const last = turnRow(block, 400);
  await last.scrollIntoViewIfNeeded();
  const top = (await last.boundingBox())!.y;
  await standStill(last);
  expect(Math.abs((await last.boundingBox())!.y - top)).toBeLessThanOrEqual(2);
  await expect(last).toBeInViewport({ ratio: 1 });
});
