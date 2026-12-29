/**
 * A reviewer opens review units and moves between them, in a real browser with
 * a real back end (annotation-review-unit task 9.2; spec 04-02 §開啟一個審核單位,
 * §左欄依樣本分組, §右欄; 07-01 §側邊導覽列): the address, the breadcrumb, the
 * names in the left column, both groups of instructions, and who has to annotate
 * an item himself first. What the platform keeps back is looked for everywhere
 * (Hard Rule 6). Waits are web-first assertions or expect.poll.
 */
import type { Locator, Page } from "@playwright/test";

import { markDeleted, type TestAccount } from "../shared/accounts.ts";
import { OUTPUTS, SENTENCE } from "../shared/annotation-answering.ts";
import {
  closeButton,
  fileRow,
  guidePdf,
  guidelineWindow,
} from "../shared/annotation-guidelines.ts";
import { DESKTOP, TABLET, listAddress, signedInPerson } from "../shared/annotation-list-page.ts";
import {
  LANGUAGES,
  expectUnit,
  giveUnit,
  openUnit,
  readUnits,
  reviewCards,
  reviewTask,
  sendReview,
  storeGuides,
  unitCrumb,
  unitAddress,
  unitAt,
  unitRow,
  unitRows,
  type Language,
} from "../shared/annotation-review.ts";
import { addRole, answersTo, withBypass } from "../shared/annotation-submission.ts";
import { crumb, guidelineColumn, nextButton } from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { entry, press } from "../shared/tab-history.ts";
import { mainNav, member } from "../shared/task-list-page.ts";
import { expectActive, expectTitles, tab, urlIs } from "../shared/workspace-tabs.ts";

test.describe.configure({ timeout: 60_000 });

const LABELS = [OUTPUTS.singleLabel] as const;
const STATE = { "zh-TW": "待審", en: "Pending review" } as const;
const DELETED = { "zh-TW": "已刪除的使用者", en: "Deleted user" } as const;
/** The widths with a left column. */
const WIDTHS = [
  ["768", TABLET],
  ["1440", DESKTOP],
] as const;
const UNIT = { "zh-TW": "審核單位", en: "Review unit" } as const;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("審核單位負責人"));
});

/** Whether all of an element's text is inside every box that could cut it, up to its row. */
function isWhole(part: Locator): Promise<boolean> {
  return part.evaluate((element) => {
    const { left, right } = element.getBoundingClientRect();
    for (let box: Element | null = element; box !== null; box = box.parentElement) {
      const outer = box.getBoundingClientRect();
      if (box.scrollWidth > box.clientWidth && getComputedStyle(box).display !== "inline")
        return false;
      if (left < outer.left - 0.5 || right > outer.right + 0.5) return false;
      if (box.tagName === "BUTTON") return right > left;
    }
    return false;
  });
}

/** The breadcrumb's third level for a unit. */
const place = (unit: Awaited<ReturnType<typeof readUnits>>[number], language: Language = "zh-TW") =>
  `${UNIT[language]} ${unit.sample.sampleId} · ${unit.annotator.name ?? ""}`;

test("[04-02-S19] 麵包屑跟著換筆重畫: the third level is the unit he moved to", async ({
  browser,
  page: leader,
}) => {
  const { page, task, units } = await reviewTask(browser, leader, {
    name: "麵包屑",
    outputs: LABELS,
  });
  await openUnit(page, task.id, unitAt(units, 1));
  await expect(unitCrumb(page)).toHaveText(place(unitAt(units, 1)));

  await unitRow(page, unitAt(units, 3).unitId).click();

  await expectUnit(page, unitAt(units, 3));
  await expect(unitCrumb(page)).toHaveText(place(unitAt(units, 3)));
  expect(place(unitAt(units, 3))).not.toBe(place(unitAt(units, 1)));
});

test("[04-02-S25][04-02-S26] 翻筆不堆瀏覽器歷程；重新整理停在同一筆", async ({
  browser,
  page: leader,
}) => {
  const { page, task, units } = await reviewTask(browser, leader, {
    name: "歷程",
    outputs: LABELS,
  });
  const review = `審核 ${task.name}`;
  const titles = ["儀表板", review, "標記清單"];
  // No list has a link to a unit yet (#776), so its tab is there first. Then, in one document, he
  // is on the list, on the dashboard and, from there, in the workspace.
  await openUnit(page, task.id, unitAt(units, 1));
  await page.goto(listAddress({ taskId: task.id, role: "reviewer" }));
  await expectTitles(page, titles);
  await mainNav(page).getByRole("link", { name: "儀表板" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "儀表板" })).toBeVisible();
  await tab(page, review).click();
  await expectUnit(page, unitAt(units, 1));
  const { idx, tabId } = await entry(page);
  for (const position of [2, 3, 4]) {
    await nextButton(page).click();
    await expectUnit(page, unitAt(units, position));
  }
  // No unit left an entry of its own, so one step back leaves them all.
  expect(await entry(page)).toEqual({ idx, tabId });

  await press(page, "back");

  await expect(page).toHaveURL(urlIs(unitAddress(task.id, unitAt(units, 4))));
  await expectUnit(page, unitAt(units, 4));
  await expectActive(page, review);
  await expectTitles(page, titles);

  await unitRow(page, unitAt(units, 3).unitId).click();
  await expectUnit(page, unitAt(units, 3));
  await page.reload();
  await expectUnit(page, unitAt(units, 3));
  await expect(unitCrumb(page)).toHaveText(place(unitAt(units, 3)));
});

/** What a row of the left column says without its place: the annotator, then the state. */
async function rowTexts(page: Page): Promise<string[]> {
  return unitRows(page).evaluateAll((rows) =>
    rows.map((row) => {
      const text = (row as HTMLElement).innerText.split("\n").map((line) => line.trim());
      return text
        .filter((line) => line !== "")
        .slice(1)
        .join("|");
    }),
  );
}

test("[04-02-S240] 項目不重複識別碼: a name and a state, and a code only where one name is two people", async ({
  browser,
  page: leader,
}) => {
  const { page, task, team, units } = await reviewTask(browser, leader, {
    name: "同名的標記員",
    outputs: LABELS,
    items: 6,
    team: { names: ["王小明", "王小明", "陳大文"] },
  });
  /** The units of each item, by the names of its two annotators. */
  const items = [...new Set(units.map(({ sample }) => sample.datasetItemId))];
  const groups = items.map((id) => units.filter(({ sample }) => sample.datasetItemId === id));
  const named = groups.filter((group) =>
    group.every(({ annotator }) => annotator.name === "王小明"),
  );
  const different = groups.filter((group) => !named.includes(group));
  expect(named.length, "the two of one name share two items").toBeGreaterThanOrEqual(2);
  expect(different.length).toBeGreaterThanOrEqual(1);
  const [first, second] = [named[0]!, named[1]!];

  const textOf = async (unitId: string) =>
    (await rowTexts(page))[units.findIndex((each) => each.unitId === unitId)];
  /** Which of the two a unit is about: a code stands for a person, whatever the item. */
  const codeOf = async (unit: (typeof units)[number]) => {
    const text = (await textOf(unit.unitId)) ?? "";
    const [, code] = /^王小明\|#([A-Z0-9]{6})\|/.exec(text) ?? [];
    if (code === undefined) throw new Error(`no code in ${text}`);
    return code;
  };
  const expectNothingElse = async (language: Language) => {
    const states = STATE[language].toUpperCase();
    for (const text of await rowTexts(page)) {
      expect(text.toUpperCase()).toMatch(new RegExp(`^[^|]+\\|(#[A-Z0-9]{6}\\|)?${states}$`));
    }
    const shown = (await page.getByTestId("ws-unit-list").textContent()) ?? "";
    for (const { email, id } of team.annotators) {
      expect(shown).not.toContain(email);
      expect(shown).not.toContain(id);
    }
    for (const { sample } of units) expect(shown).not.toContain(sample.datasetItemId);
  };

  for (const language of LANGUAGES) {
    await test.step(language, async () => {
      await openUnit(page, task.id, first[0]!);
      if (language === "en") await switchLanguage(page, language);
      await expect(unitRows(page).first()).toContainText(STATE[language]);
      await expectNothingElse(language);
      // (1)
      for (const each of different[0]!) {
        expect(await textOf(each.unitId)).toMatch(new RegExp(`^${each.annotator.name!}\\|`));
      }
      // (2)
      const codes = [await codeOf(first[0]!), await codeOf(first[1]!)];
      expect(codes[0]).not.toBe(codes[1]);
      // (4)
      for (const each of second) {
        await unitRow(page, each.unitId).click();
        await expectUnit(page, each);
        const same = first.findIndex(
          ({ annotator }) => annotator.annotatorId === each.annotator.annotatorId,
        );
        await expect(unitCrumb(page)).toHaveText(`${place(each, language)} #${codes[same]!}`);
        expect(await codeOf(each)).toBe(codes[same]);
      }
      // (5)
      await page.reload();
      await expectUnit(page, second[1]!);
      expect([await codeOf(first[0]!), await codeOf(first[1]!)]).toEqual(codes);
      if (language === "en") await switchLanguage(page, "zh-TW");
    });
  }

  await test.step("(3) one of them has no account any more", async () => {
    markDeleted(team.annotators[2]!.email);
    const gone = different[0]!.find(({ annotator }) => annotator.name === "陳大文")!;
    await openUnit(page, task.id, gone);
    for (const language of LANGUAGES) {
      if (language === "en") await switchLanguage(page, language);
      const words = new RegExp(`^${DELETED[language]}\\|#[A-Z0-9]{6}\\|`);
      await expect.poll(() => textOf(gone.unitId)).toMatch(words);
      await expectNothingElse(language);
      await expect(unitCrumb(page)).toContainText(`${DELETED[language]} #`);
      for (const [width, size] of WIDTHS) {
        await page.setViewportSize(size);
        await expect(async () => {
          const code = unitRow(page, gone.unitId).getByTestId("ws-unit-code");
          expect(await isWhole(code), `the whole code at ${width}`).toBe(true);
        }).toPass({ timeout: 5_000 });
      }
      await expect(page.getByTestId("ws-root")).not.toContainText("陳大文");
    }
  });
});

test("[04-02-S379] 審核員兩組說明都看得到: each under whom it is for, with its file", async ({
  browser,
  page: leader,
}) => {
  const { page, task, units } = await reviewTask(browser, leader, {
    name: "兩組說明",
    outputs: LABELS,
    beforeRound: async ({ id }) => {
      await storeGuides(leader, id, {
        annotator: { text: "甲", file: guidePdf("a.pdf") },
        reviewer: { text: "乙", file: guidePdf("b.pdf") },
      });
    },
  });
  await openUnit(page, task.id, unitAt(units, 1));

  await expect(guidelineColumn(page).getByTestId("ws-guideline-group")).toHaveCount(2);
  for (const [name, text, file, group] of [
    ["提供給標記員", "甲", "a.pdf", "annotator"],
    ["提供給審核員", "乙", "b.pdf", "reviewer"],
  ] as const) {
    const area = guidelineColumn(page).getByRole("region", { name, exact: true });
    await expect(area.getByTestId("ws-instructions-text")).toHaveText(text);
    await expect(area.getByTestId("ws-guideline-file-name")).toHaveText([file]);
    const read = page.waitForResponse(/\/review-guideline-files\//);
    await fileRow(area, file).click();
    const answer = await read;
    expect(answer.status()).toBe(200);
    expect(new URL(answer.url()).pathname).toMatch(new RegExp(`/${group}/0$`));
    await expect(guidelineWindow(page)).toContainText(file);
    await closeButton(page).click();
    await expect(guidelineWindow(page)).toHaveCount(0);
  }
});

const OWN_FIRST = {
  "zh-TW": "先送出自己的標記，才能審核這一筆",
  en: "Submit your own annotation before reviewing this item",
} as const;

test("[04-02-S386] 自己沒送出就開不了審核單位: the list says why, whatever the unit is", async ({
  browser,
  page: leader,
}) => {
  const ANSWER = "CANARY 王的答案";
  const REASON = "CANARY 王的理由";
  const outputs = [OUTPUTS.singleLabel, OUTPUTS.freeText];
  let both: TestAccount | null = null;
  const {
    page: colleague,
    task,
    team,
  } = await reviewTask(browser, leader, {
    name: "自己先送出",
    outputs,
    items: 3,
    team: { names: ["王小明"], arbiter: true },
    beforeRound: async ({ id }, { arbiter }) => {
      both = arbiter;
      await addRole(leader, id, arbiter!, "annotator");
    },
    answers: () => withBypass(answersTo(outputs, ANSWER), "single_label", REASON),
  });
  const { page: his } = await signedInPerson(browser, both!);
  const units = [...(await readUnits(his, task.id)), ...(await readUnits(colleague, task.id))];
  expect(units).toHaveLength(3);
  giveUnit(task.id, unitAt(units, 1).unitId, both!);
  // The other two are his colleague's to review, whoever had them before.
  for (const [n, state] of [
    [2, "disputed"],
    [3, "finalized"],
  ] as const) {
    const { unitId } = unitAt(units, n);
    giveUnit(task.id, unitId, team.reviewer);
    await sendReview(colleague, task.id, unitId, state);
  }

  const received: string[] = [];
  const reading: Promise<void>[] = [];
  his.on("response", (response) => {
    if (!new URL(response.url()).pathname.startsWith("/api/")) return;
    reading.push(
      response.text().then(
        (text) => void received.push(text),
        () => undefined,
      ),
    );
  });
  for (const language of LANGUAGES) {
    if (language === "en") await switchLanguage(his, language);
    for (const [index, unit] of units.entries()) {
      await test.step(`(${String(index + 1)}) ${language}`, async () => {
        await his.goto(unitAddress(task.id, unit));
        await expect(his.getByTestId("list-own-annotation-first")).toHaveText(OWN_FIRST[language]);
        await expect(his).toHaveURL(/\/annotation\/annotation-list\?/);
        await expect(his.getByTestId("ws-root")).toHaveCount(0);
        await expect(his.locator("body")).not.toContainText("CANARY");
      });
    }
  }
  await Promise.all(reading);
  expect(received.length).toBeGreaterThan(0);
  expect(received.filter((body) => body.includes("CANARY"))).toEqual([]);
});

test("[07-01-S03][07-01-S104] 審核員看到審核作業；在標記模組裡點標記作業保留目前的任務 ((4) 審核員在標記工作區)", async ({
  browser,
  page: leader,
}) => {
  const { page, task, team, units } = await reviewTask(browser, leader, {
    name: "側欄與麵包屑",
    outputs: LABELS,
  });
  const unit = unitAt(units, 2);
  const view = `&reviewer_id=${team.reviewer.id}&status=pending&q=%E7%AF%84%E4%BE%8B&page=2&limit=50`;
  await page.goto(unitAddress(task.id, unit, view));
  await expectUnit(page, unit);
  const third = mainNav(page).getByRole("link", { name: "審核作業", exact: true });
  await expect(third).toBeVisible();
  await expect(crumb(page, 0)).toHaveText("審核作業");

  await third.click();

  const more = `&annotator_id=${unit.annotator.annotatorId}${view}`;
  await expect(page).toHaveURL(/\/annotation\/annotation-list\?/);
  const wanted = new URL(listAddress({ taskId: task.id, role: "reviewer", more }), page.url());
  const sorted = (address: string) => [...new URL(address).searchParams].sort();
  expect(sorted(page.url())).toEqual(sorted(wanted.href));
  await expect(page.getByRole("heading", { name: task.name })).toBeVisible();
});

test("受保護的欄位不在審核員看得到的地方: not on the page, in the address, in storage or in what is received", async ({
  browser,
  page: leader,
}) => {
  const outputs = [OUTPUTS.singleLabel, OUTPUTS.entity];
  const { page, task, units } = await reviewTask(browser, leader, {
    name: "受保護的欄位",
    outputs,
    records: Array.from({ length: 3 }, (_, index) => ({
      message: SENTENCE,
      kept_answer: `CANARY-ANSWER-${String(index)}`,
      pii_note: `CANARY-NOTE-${String(index)}`,
      "CANARY-SPLIT": index % 2 === 0 ? "test" : "train",
    })),
    kept: { answer: "kept_answer", other: "pii_note", split: "CANARY-SPLIT" },
  });
  const received: Promise<string>[] = [];
  page.on("response", (response) => {
    if (new URL(response.url()).pathname.startsWith("/api/"))
      received.push(response.text().catch(() => ""));
  });
  for (const unit of units) {
    await openUnit(page, task.id, unit);
    await expect(reviewCards(page)).toHaveCount(2);
    const seen = await page.evaluate(() =>
      JSON.stringify([
        document.documentElement.outerHTML,
        location.href,
        history.state,
        { ...localStorage },
        { ...sessionStorage },
      ]),
    );
    expect(seen).not.toContain("CANARY");
  }
  const bodies = await Promise.all(received);
  expect(bodies.length).toBeGreaterThan(0);
  expect(bodies.filter((body) => body.includes("CANARY"))).toEqual([]);
});
