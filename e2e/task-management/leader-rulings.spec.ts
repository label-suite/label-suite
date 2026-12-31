/**
 * A project leader rules on what no arbiter may rule on, and finds what was ruled
 * 「兩者皆非」 below it, in a real browser with a real back end (leader-rulings task
 * 9.1; spec 03-03 §負責人裁定, §最終例外池). Each journey makes its own task and its own
 * people. Every answer is made up and says nothing about a ground truth (Hard Rule 6).
 * Waits are web-first assertions or expect.poll; there is no fixed sleep.
 */
import type { Browser, Locator, Page } from "@playwright/test";

import { arbitrationCard, openDispute, sendCorrected } from "../shared/annotation-arbitration.ts";
import { OUTPUTS, SENTENCE } from "../shared/annotation-answering.ts";
import {
  actionButton,
  confirmButton,
  decideOn,
  disputedTask,
  expectAtPool,
  exceptionName,
  leaveExceptions,
} from "../shared/annotation-exception.ts";
import { signedInPerson } from "../shared/annotation-list-page.ts";
import { fulfillError, gate } from "../shared/api-stubs.ts";
import {
  finalCard,
  readUnit,
  readUnits,
  reviewTask,
  unitAddress,
  unitAt,
  type ReviewTask,
  type ReviewedTask,
} from "../shared/annotation-review.ts";
import { answersTo, submitAnswer } from "../shared/annotation-submission.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import {
  alsoAnnotates,
  chooseRulings,
  closedUnits,
  confirmRuling,
  expectOpened,
  linesOf,
  named,
  openRulings,
  openedUnit,
  poolCard,
  poolRows,
  progressAddress,
  resolveLink,
  rulingCard,
  rulingChoice,
  rulingItems,
  shareOfLastLine,
  unitLine,
} from "../shared/leader-rulings.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { expectNoSideScroll, member, toast } from "../shared/task-list-page.ts";
import { apiOrigin, useOrigin } from "../shared/task-settings.ts";
import { openMembers, rowButton } from "../shared/task-members.ts";
import { setTaskMember } from "../shared/tasks.ts";
import { moveItems } from "../shared/trial-rounds.ts";

// Making a task's team triples it.
test.describe.configure({ timeout: 90_000 });

const { singleLabel, entity } = OUTPUTS;
const WIDE = { width: 1470, height: 900 };
const TABLET = { width: 768, height: 1024 };
const PHONE = { width: 375, height: 812 };
/** Another label than the annotator's: one item. */
const LABEL = { single_label: { paths: [["positive"]] } };
const TAIPEI = { text: "台北", start: 14, end: 16, label: "LOC" };
/** Another entity instead of the two there are: three items. */
const THREE = { entity_recognition: { spans: [TAIPEI] } };
/** One more entity than the two there are: one item. */
const ONE = {
  entity_recognition: {
    spans: [
      { text: "台積電", start: 1, end: 4, label: "ORG" },
      { text: "魏哲家", start: 7, end: 10, label: "PER" },
      TAIPEI,
    ],
  },
};
/** A question of far more lines than the frame shows. */
const LONG = { message: `${SENTENCE}${"\n這一段很長，要在自己的框裡捲動才讀得完。".repeat(20)}` };

const leaders = new WeakMap<Page, ReturnType<typeof member>>();

test.beforeEach(async ({ page }) => {
  const leader = member("裁定旅程負責人");
  leaders.set(page, leader);
  await page.setViewportSize(WIDE);
  await signIn(page, leader);
});

const told = (page: Page) => toast(page).locator("[data-slot=toast-text]");

/** A task whose first annotator alone has submitted, and nobody arbitrates unless it says so. */
async function reviewed(
  browser: Browser,
  leader: Page,
  { records, items = 2, ...task }: Partial<ReviewTask> = {},
): Promise<ReviewedTask> {
  return reviewTask(browser, leader, {
    ...{ name: "負責人裁定", outputs: [singleLabel], submitting: 1, items },
    ...task,
    records: records ?? named(items + 1),
  });
}

/** What a unit is called on the screen. */
const nameOf = ({ sample, annotator }: ReviewedTask["units"][number]) =>
  `${sample.sampleId} · ${annotator.name}`;

test("沒有仲裁者時裁定到定稿: the reviewer reads the ruling, and has neither block", async ({
  browser,
  page,
}) => {
  const made = await reviewed(browser, page);
  const { task, page: reviewer } = made;
  const unit = unitAt(made.units, 1);
  await sendCorrected(reviewer, task.id, unit.unitId, LABEL, { reason: "審核員的理由" });

  await openRulings(page, task.id, unit.unitId);
  await expect(rulingCard(page).getByRole("heading", { level: 2 })).toHaveText(
    "負責人裁定 · 1 項待裁定",
  );
  await expect(rulingCard(page).getByTestId("leader-ruling-subtitle")).toHaveText(
    "本任務未指定仲裁者，爭議項目由專案負責人裁定；裁定理由選填。",
  );
  await expect(openedUnit(page)).toContainText(SENTENCE);
  await expect(openedUnit(page)).toContainText("審核員的理由");
  await chooseRulings(page, ["reviewer"]);
  await confirmRuling(page).click();

  await expect(told(page)).toHaveText(`已完成裁定：${nameOf(unit)}`);
  await expect(rulingCard(page).getByRole("heading", { level: 2 })).toHaveText(
    "負責人裁定 · 0 項待裁定",
  );
  await expect(poolCard(page)).toContainText("最終例外池已清空");
  expect((await readUnit(reviewer, task.id, unit.unitId)).state).toBe("finalized");

  await reviewer.goto(unitAddress(task.id, unit));
  await expect(finalCard(reviewer)).toContainText("負責人裁定採用審核員答案（無指定仲裁者）");
  await expect(finalCard(reviewer)).toContainText("positive");
  // The way he can read there is whole: its first node is not cut off.
  await reviewer.getByTestId("ws-flow-trigger").click();
  const way = reviewer.getByRole("region", { name: "審核單位狀態" });
  await expect(way).toContainText("負責人裁定後");
  await expect(way.getByText("待審")).toBeInViewport({ ratio: 1 });
  expect(await way.evaluate((each) => each.scrollWidth - each.clientWidth)).toBe(0);
  await reviewer.goto(progressAddress(task.id));
  await expect(reviewer.getByRole("tab", { name: "標記進度" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(rulingCard(reviewer)).toHaveCount(0);
  await expect(poolCard(reviewer)).toHaveCount(0);
});

test("[03-03-S520] 一次只打開一個要裁定的單位: his own annotation first, what he chose is there again, in both languages", async ({
  browser,
  page,
}) => {
  const made = await reviewed(browser, page, {
    ...{ outputs: [entity], items: 3, records: named(4, LONG) },
  });
  const { task, team, page: reviewer } = made;
  const [first, second, third] = [1, 2, 3].map((at) => unitAt(made.units, at));
  const leader = leaders.get(page)!;
  alsoAnnotates(task.id, leader);
  // The other annotator has submitted nothing, so her share of the item can go to him.
  moveItems(task.id, team.annotators[1]!, [first!.sample.datasetItemId], leader);
  await sendCorrected(reviewer, task.id, first!.unitId, ONE);
  await sendCorrected(reviewer, task.id, second!.unitId, THREE);
  await sendCorrected(reviewer, task.id, third!.unitId, ONE);

  await openRulings(page, task.id, second!.unitId);
  await expect(openedUnit(page)).toHaveCount(1);
  await expect(closedUnits(page)).toHaveCount(2);
  await expect(rulingItems(page)).toHaveCount(3);
  await expect(unitLine(page, third!.unitId)).toHaveText(`${nameOf(third!)}1 項待裁定`);
  await expect(openedUnit(page).getByTestId("leader-ruling-reviewer")).toHaveText(
    `審核員：${team.reviewer.name}`,
  );

  await test.step("the question is cut in the middle of a line, and scrolls in its own frame", async () => {
    for (const size of [PHONE, WIDE])
      for (const language of ["en", "zh-TW"] as const) {
        await page.setViewportSize(size);
        await switchLanguage(page, language);
        const share = await shareOfLastLine(openedUnit(page).getByTestId("leader-ruling-question"));
        expect(share, `${String(size.width)} ${language}`).toBeGreaterThan(0.2);
        expect(share, `${String(size.width)} ${language}`).toBeLessThan(0.8);
      }
    const frame = openedUnit(page).getByRole("region", { name: "題目" });
    const { shown, all } = await frame.evaluate((each) => ({
      shown: each.clientHeight,
      all: each.scrollHeight,
    }));
    expect(all).toBeGreaterThan(shown * 2);
    await frame.focus();
    await page.keyboard.press("End");
    await expect.poll(() => frame.evaluate((each) => each.scrollTop)).toBeGreaterThan(0);
  });

  await test.step("the third one opens without a question, and the second says what he chose", async () => {
    await chooseRulings(page, ["reviewer"]);
    await rulingItems(page).first().getByRole("textbox").fill("我的理由");
    await unitLine(page, third!.unitId).click();
    await expectOpened(page, third!.unitId);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(openedUnit(page)).toHaveCount(1);
    await expect(unitLine(page, second!.unitId)).toHaveText(
      `${nameOf(second!)}已選 1 項3 項待裁定`,
    );
    await switchLanguage(page, "en");
    await expect(unitLine(page, second!.unitId)).toHaveText(
      `${nameOf(second!)}1 chosen3 awaiting a ruling`,
    );
    await expect(unitLine(page, first!.unitId)).toHaveText(`${nameOf(first!)}1 awaiting a ruling`);
    await switchLanguage(page, "zh-TW");
  });

  await test.step("open again, the choice and the reason are there; confirmed, the third one opens", async () => {
    await unitLine(page, second!.unitId).click();
    await expectOpened(page, second!.unitId);
    await expect(rulingChoice(page, 0, "reviewer")).toHaveAttribute("aria-pressed", "true");
    await expect(rulingItems(page).first().getByRole("textbox")).toHaveValue("我的理由");
    await chooseRulings(page, ["reviewer", "reviewer", "reviewer"]);
    await confirmRuling(page).click();
    await expect(told(page)).toHaveText(`已完成裁定：${nameOf(second!)}`);
    await expectOpened(page, third!.unitId);
    await expect(unitLine(page, second!.unitId)).toHaveCount(0);
  });

  await test.step("the first one says why he cannot, and nothing of the answers", async () => {
    await unitLine(page, first!.unitId).click();
    await expect(confirmRuling(page)).toHaveAttribute("aria-disabled", "true");
    await expect(confirmRuling(page)).toHaveAccessibleDescription(
      "先送出自己的標記，才能裁定這一筆",
    );
    await expect(rulingItems(page)).toHaveCount(0);
  });
});

test("仲裁者是當事人時由負責人裁定: only the unit he annotated himself", async ({
  browser,
  page,
}) => {
  const made = await reviewed(browser, page, { team: { arbiter: true } });
  const { task, team, page: reviewer } = made;
  const arbiterAccount = team.arbiter!;
  const [one, two] = [unitAt(made.units, 1), unitAt(made.units, 2)];
  alsoAnnotates(task.id, arbiterAccount);
  moveItems(task.id, team.annotators[1]!, [one.sample.datasetItemId], arbiterAccount);
  const { page: arbiter } = await signedInPerson(browser, arbiterAccount);
  useOrigin(arbiter, await apiOrigin(page));
  const context = { taskId: task.id };
  await submitAnswer(arbiter, context, one.sample.datasetItemId, answersTo([singleLabel]));
  const his = (await readUnits(reviewer, task.id)).find(
    ({ annotator }) => annotator.name === arbiterAccount.name,
  )!;
  await sendCorrected(reviewer, task.id, his.unitId, LABEL);
  await sendCorrected(reviewer, task.id, two.unitId, LABEL);

  await openRulings(page, task.id, his.unitId);
  await expect(closedUnits(page)).toHaveCount(0);
  await expect(rulingCard(page).getByTestId("leader-ruling-subtitle")).toHaveText(
    "沒有仲裁者可以裁定的爭議項目，由專案負責人裁定；裁定理由選填。",
  );
  await chooseRulings(page, ["annotator"]);
  await confirmRuling(page).click();

  await expect(told(page)).toHaveText(`已完成裁定：${nameOf(his)}`);
  // An arbiter may rule on everything that is left, so the block has nothing to say.
  await expect(rulingCard(page)).toHaveCount(0);
  await expect(poolCard(page)).toBeVisible();
  await openDispute(arbiter, task.id, two);
  await expect(arbitrationCard(arbiter)).toBeVisible();
});

test("一項兩者皆非經例外池收尾: from the pool into it and back, and then for good", async ({
  browser,
  page,
}) => {
  const made = await reviewed(browser, page);
  const { task, page: reviewer } = made;
  const unit = unitAt(made.units, 1);
  await sendCorrected(reviewer, task.id, unit.unitId, LABEL);
  await openRulings(page, task.id, unit.unitId);
  await rulingItems(page).first().getByRole("textbox").fill("兩邊都不對");
  await chooseRulings(page, ["neither"]);
  await confirmRuling(page).click();

  await expect(poolRows(page)).toHaveCount(1);
  await expect(poolRows(page)).toContainText("負責人裁定（無指定仲裁者） · 兩邊都不對");
  await expect(poolCard(page).getByRole("heading", { level: 2 })).toHaveText(
    "最終例外池 · 1 項待處置",
  );

  await test.step("[04-02-S496] (2) the reviewer reads that something is left to the pool", async () => {
    await reviewer.goto(unitAddress(task.id, unit));
    await reviewer.getByTestId("ws-flow-trigger").click();
    const drawer = reviewer.getByRole("dialog");
    await expect(drawer.getByTestId("ws-flow-route")).toHaveText(
      "此單位經由「修正或無法裁決」進入爭議，等待仲裁或例外池處置。",
    );
    await expect(drawer.locator('[data-testid=review-track-branch][data-state="done"]')).toHaveText(
      ["修正或無法裁決"],
    );
  });

  await test.step("in with the keyboard, and back without deciding: the focus is at each title", async () => {
    await resolveLink(page).focus();
    await page.keyboard.press("Enter");
    await expect(exceptionName(page)).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await page
      .getByRole("navigation", { name: "頁面路徑" })
      .getByRole("link", { name: task.name })
      .click();
    await expectAtPool(page, task.id);
    await expect(poolRows(page)).toHaveCount(1);
    await expect(resolveLink(page)).toBeInViewport();
    await expect(poolCard(page).getByRole("heading", { level: 2 })).toBeFocused();
  });

  await test.step("in again and settled: back at the empty pool", async () => {
    await resolveLink(page).click();
    await expect(actionButton(page, "annotator")).toBeEnabled();
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await page.reload();
    await expect(actionButton(page, "annotator")).toBeEnabled();
    await expect(page.locator("body")).toBeFocused();
    await decideOn(page, "annotator");
    await confirmButton(page).click();
    await expectAtPool(page, task.id);
    await expect(poolCard(page).getByRole("heading", { level: 2 })).toBeInViewport();
    await expect(poolCard(page)).toContainText("最終例外池已清空");
    await expect(poolRows(page)).toHaveCount(0);
  });
  expect((await readUnit(reviewer, task.id, unit.unitId)).state).toBe("finalized");
});

/** Expects the pool's title to have the focus, whole in the window and with nothing over it. */
async function expectPoolInView(page: Page): Promise<void> {
  const heading = poolCard(page).getByRole("heading", { level: 2 });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport({ ratio: 1 });
  const isSeen = () =>
    heading.evaluate((element) => {
      const { left, top, height } = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(left + 5, top + height / 2));
    });
  await expect.poll(isSeen).toBe(true);
}

for (const size of [WIDE, PHONE])
  test(`回最終例外池時標題在視窗裡 (${String(size.width)}): a unit above it comes late or not at all, and nobody is pulled back`, async ({
    browser,
    page,
  }) => {
    const made = await reviewed(browser, page, {
      ...{ outputs: [entity], records: named(3, LONG) },
    });
    const { task, page: reviewer } = made;
    const [first, second] = [unitAt(made.units, 1), unitAt(made.units, 2)];
    await sendCorrected(reviewer, task.id, first.unitId, ONE);
    await sendCorrected(reviewer, task.id, second.unitId, THREE);
    await openRulings(page, task.id, first.unitId);
    await chooseRulings(page, ["neither"]);
    await confirmRuling(page).click();
    await expect(poolRows(page)).toHaveCount(1);
    await expectOpened(page, second.unitId);
    await page.setViewportSize(size);
    const address = `${progressAddress(task.id)}#final-exception-pool`;
    const unitAddressOf = (url: URL) => url.pathname.endsWith(`/leader-rulings/${second.unitId}`);
    /** Opens the address in a page of its own state, with the unit above held back. */
    const arrive = async () => {
      const { opened, open } = gate();
      await page.route(unitAddressOf, async (route) => {
        await opened;
        await route.continue();
      });
      await page.goto("about:blank");
      await page.goto(address);
      await expect(poolRows(page)).toHaveCount(1);
      await expect(poolCard(page).getByRole("heading", { level: 2 })).toBeFocused();
      return async () => {
        open();
        await expect(rulingItems(page)).toHaveCount(3);
        await page.unrouteAll({ behavior: "wait" });
      };
    };

    await test.step("the unit comes late", async () => {
      const release = await arrive();
      await release();
      await expectPoolInView(page);
    });

    await test.step("he scrolls meanwhile: he stays where he went", async () => {
      const release = await arrive();
      await page.mouse.move(size.width / 2, 400);
      await page.mouse.wheel(0, -20_000);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      await release();
      await expect(openedUnit(page)).toBeVisible();
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    });

    await test.step("the unit cannot be read", async () => {
      await page.route(unitAddressOf, (route) => fulfillError(route, 500, "INTERNAL_ERROR"));
      await page.goto("about:blank");
      await page.goto(address);
      await expect(openedUnit(page).getByText("這個審核單位載入失敗")).toBeVisible();
      await expectPoolInView(page);
      await page.unrouteAll({ behavior: "wait" });
    });

    await test.step("back by the breadcrumb, and after the last item is settled", async () => {
      await resolveLink(page).click();
      await expect(exceptionName(page)).toBeVisible();
      await page
        .getByRole("navigation", { name: "頁面路徑" })
        .getByRole("link", { name: task.name })
        .click();
      await expectAtPool(page, task.id);
      await expect(rulingItems(page)).toHaveCount(3);
      await expectPoolInView(page);
      await resolveLink(page).click();
      await decideOn(page, "annotator");
      await confirmButton(page).click();
      await expectAtPool(page, task.id);
      await expect(rulingItems(page)).toHaveCount(3);
      await expect(poolCard(page)).toContainText("最終例外池已清空");
      await expectPoolInView(page);
    });
  });

test("裁定時加了仲裁者: nothing is stored, he is told, and the arbiter has the unit in a browser of his own", async ({
  browser,
  page,
}) => {
  const made = await reviewed(browser, page, { team: { arbiter: true } });
  const { task, team, page: reviewer } = made;
  const unit = unitAt(made.units, 1);
  setTaskMember(task.id, team.arbiter!, { role: "reviewer", status: "disabled" });
  await sendCorrected(reviewer, task.id, unit.unitId, LABEL);
  await openRulings(page, task.id, unit.unitId);
  await chooseRulings(page, ["annotator"]);

  const { page: members } = await signedInPerson(browser, leaders.get(page)!);
  await openMembers(members, task);
  await rowButton(members, "啟用", team.arbiter!.name, "審核員").click();
  await expect(rowButton(members, "停用", team.arbiter!.name, "審核員")).toBeVisible();
  const { page: arbiter } = await signedInPerson(browser, team.arbiter!);
  useOrigin(arbiter, await apiOrigin(page));
  await openDispute(arbiter, task.id, unit);
  await confirmRuling(page).click();

  await expect(told(page)).toHaveText(`現在有仲裁者可以裁定「${nameOf(unit)}」，這次沒有存入。`);
  await expect(rulingCard(page)).toHaveCount(0);
  expect((await readUnit(reviewer, task.id, unit.unitId)).state).toBe("disputed");
  await expect(arbitrationCard(arbiter)).toBeVisible();
});

/** Expects each of the three names of a row to stand on one line; returns the annotator's. */
async function expectWholeNames(row: Locator): Promise<string> {
  const cells = row.getByRole("cell");
  const annotator = (await cells.nth(1).textContent()) ?? "";
  expect(await linesOf(cells.nth(1), annotator), "the annotator").toBe(1);
  expect(await linesOf(cells.nth(2), "陳怡"), "the reviewer").toBe(1);
  expect(await linesOf(cells.nth(4), "李雅婷"), "the arbiter").toBe(1);
  return annotator;
}

test("[03-03-S288] 例外池逐筆欄位: two annotators of one name, in both languages, each name in one line", async ({
  browser,
  page,
}) => {
  test.slow();
  const made = await disputedTask(browser, page, {
    ...{ name: "例外池", runType: "dry_run", items: 1 },
    outputs: [singleLabel],
    records: named(2),
    team: { names: ["王小明", "王小明"], reviewerNames: ["陳怡", "李雅婷"] },
  });
  // Both names at one sample: only an item of a trial round has two annotators.
  expect(new Set(made.units.map(({ sample }) => sample.sampleId)).size).toBe(1);
  expect(made.units).toHaveLength(2);
  for (const unit of made.units)
    await leaveExceptions(made, unit, LABEL, undefined, { ruling: "兩邊都不對" });
  await page.goto(progressAddress(made.task.id));
  await expect(poolRows(page)).toHaveCount(2);
  const table = poolCard(page).getByRole("table");
  const heading = poolCard(page).getByRole("heading", { level: 2 });
  const note = poolCard(page).getByTestId("final-exception-subtitle");

  await test.step("Chinese", async () => {
    await expect(heading).toHaveText("最終例外池 · 2 項待處置");
    await expect(note).toHaveText(
      "裁定為「兩者皆非」且尚未收尾的爭議項，逐筆進入處置畫面決定最終結果。例外池清空前，回合不會結束，任務也無法標記完成。",
    );
    const names: string[] = [];
    for (const row of await poolRows(page).all()) {
      const cells = row.getByRole("cell");
      await expect(cells).toHaveText([
        /^med-2026-\d{3}/,
        /^王小明 #[0-9A-Za-z]+$/,
        "陳怡",
        "單一標籤",
        "李雅婷 · 兩邊都不對",
        /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/,
        "進入處置",
      ]);
      names.push(await expectWholeNames(row));
    }
    expect(new Set(names).size).toBe(2);
  });

  await test.step("English", async () => {
    await switchLanguage(page, "en");
    await expect(heading).toHaveText("Final exception pool · 2 pending");
    await expect(note).toHaveText(
      'Disputed items ruled "Neither", still unresolved. Resolve each one to settle its final outcome; until the pool is empty the round does not end and the task cannot be marked complete.',
    );
    await expect(table.getByRole("columnheader")).toHaveText([
      "Sample ID",
      "Annotator",
      "Reviewer",
      "Disputed output type",
      "Decision source & reason",
      "Entered pool at",
      "Actions",
    ]);
    for (const row of await poolRows(page).all()) {
      await expect(row.getByRole("cell")).toHaveText([
        /^med-2026-\d{3}/,
        /^王小明 #[0-9A-Za-z]+$/,
        "陳怡",
        "Single Label",
        "李雅婷 · 兩邊都不對",
        /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/,
        "Resolve",
      ]);
      await expectWholeNames(row);
    }
  });
});

test("[03-03-S522] 手機不必橫捲就能進入處置, and the sample's id is not broken", async ({
  browser,
  page,
}) => {
  const made = await reviewed(browser, page, { items: 1 });
  const { task, page: reviewer } = made;
  const unit = unitAt(made.units, 1);
  await sendCorrected(reviewer, task.id, unit.unitId, LABEL);
  await openRulings(page, task.id, unit.unitId);
  await chooseRulings(page, ["neither"]);
  await confirmRuling(page).click();
  await expect(poolRows(page)).toHaveCount(1);

  await page.setViewportSize(PHONE);
  await page.goto(progressAddress(task.id));
  await expect(poolRows(page)).toHaveCount(1);
  const row = poolRows(page);
  const link = resolveLink(page);
  // Before anything is scrolled: under the id, and wholly inside what is seen of the table.
  await expect(link).toBeVisible();
  const { sampleId } = unit.sample;
  expect(await linesOf(row, sampleId)).toBe(1);
  const place = await link.evaluate((button, id) => {
    let frame = button.parentElement;
    while (frame !== null && getComputedStyle(frame).overflowX !== "auto")
      frame = frame.parentElement;
    if (frame === null) throw new Error("the table has no frame that scrolls");
    const [cell] = [...frame.querySelectorAll("td")].filter((td) => td.textContent.startsWith(id));
    if (cell === undefined) throw new Error("the id is not there");
    const range = document.createRange();
    range.selectNode(cell.firstChild ?? cell);
    const [box, seen, name] = [button, frame, range].map((each) => each.getBoundingClientRect());
    return {
      scrolled: frame.scrollLeft,
      isUnder: box!.top >= name!.bottom && box!.left < name!.right,
      isWhole: box!.left >= seen!.left && box!.right <= seen!.right,
    };
  }, sampleId);
  expect(place).toEqual({ scrolled: 0, isUnder: true, isWhole: true });
  await expectNoSideScroll(page);
  await link.click();
  await expect(exceptionName(page)).toBeVisible();
});

test("裁定在上、例外池在下, and 三種寬度與鍵盤", async ({ browser, page }) => {
  test.slow();
  const made = await reviewed(browser, page, {
    ...{ outputs: [entity], items: 3, records: named(4, LONG) },
  });
  const { task, page: reviewer } = made;
  for (const { unitId } of made.units) await sendCorrected(reviewer, task.id, unitId, THREE);
  const [first, second] = [unitAt(made.units, 1), unitAt(made.units, 2)];
  await openRulings(page, task.id, first.unitId);
  await chooseRulings(page, ["neither", "annotator", "annotator"]);
  await confirmRuling(page).click();
  await expectOpened(page, second.unitId);
  await expect(poolRows(page)).toHaveCount(1);

  for (const size of [WIDE, TABLET, PHONE]) {
    await test.step(`nothing sticks out at ${String(size.width)}, in both themes`, async () => {
      await page.setViewportSize(size);
      // The sidebar leaves a moment after the window got narrow; until then the block is squeezed.
      await expect
        .poll(async () => (await rulingCard(page).boundingBox())!.width / size.width)
        .toBeGreaterThan(0.5);
      const above = (await rulingCard(page).boundingBox())!;
      const below = (await poolCard(page).boundingBox())!;
      expect(below.y).toBeGreaterThanOrEqual(above.y + above.height);
      for (const theme of ["light", "dark"]) {
        await page.evaluate((name) => (document.documentElement.dataset.theme = name), theme);
        await expectNoSideScroll(page);
        for (const choice of ["annotator", "reviewer", "neither"] as const) {
          const box = (await rulingChoice(page, 0, choice).boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(above.x);
          expect(box.x + box.width).toBeLessThanOrEqual(above.x + above.width);
        }
      }
    });
  }

  await test.step("the keyboard alone: he opens, chooses, is led to what he left out, and confirms", async () => {
    await page.setViewportSize(WIDE);
    const line = unitLine(page, second.unitId);
    await line.focus();
    await page.keyboard.press("Enter");
    await expect(line).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Enter");
    await expectOpened(page, second.unitId);
    await expect(line).toBeFocused();
    const reason = rulingItems(page).first().getByRole("textbox");
    await page.keyboard.press("Tab");
    await expect(openedUnit(page).getByRole("region", { name: "題目" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(reason).toBeFocused();
    await page.keyboard.type("鍵盤寫的理由");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Space");
    await expect(rulingChoice(page, 0, "annotator")).toHaveAttribute("aria-pressed", "true");
    await confirmRuling(page).focus();
    await page.keyboard.press("Enter");
    await expect(told(page)).toHaveText("請完成所有爭議項目的裁定");
    await expect(rulingChoice(page, 1, "annotator")).toBeFocused();
    await page.keyboard.press("Enter");
    await rulingChoice(page, 2, "annotator").focus();
    await page.keyboard.press("Enter");
    await confirmRuling(page).focus();
    await page.keyboard.press("Enter");
    await expect(told(page)).toHaveText(`已完成裁定：${nameOf(second)}`);
  });
});
