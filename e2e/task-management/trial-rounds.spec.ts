/**
 * Trial rounds from the overview, in a real browser against the real backend
 * and Vite dev server (trial-rounds tasks 10.7; design D9). Every round is
 * really published, from the screen or through the API; the end of a round and
 * its IAA status are written by shared/task_db.py until #781. Waits are
 * web-first assertions or expect.poll; there is no fixed sleep.
 */
import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import {
  detailUrl,
  header,
  metrics,
  nextStep,
  openDetail,
  overview,
  selectTab,
} from "../shared/task-detail-page.ts";
import {
  DESKTOP,
  PHONE,
  boxOf,
  expectNoSideScroll,
  member,
  toast,
} from "../shared/task-list-page.ts";
import { rowButton } from "../shared/task-members.ts";
import { SINGLE_OUTPUT, createConfiguredTask } from "../shared/task-settings.ts";
import { setTaskMember, type TestTask } from "../shared/tasks.ts";
import { endRound } from "../shared/round-end.ts";
import {
  addTeam,
  createReadyTask,
  setRoundIaa,
  publishRound,
  readOverview,
  type RoundIaa,
} from "../shared/trial-rounds.ts";

const FINDINGS = "測試用的前一輪發現";
const CHANGES = "測試用的指引異動";

/** A project leader on `viewport` with a draft ready to publish, 10 of 100 records a round. */
async function leaderWithTask(page: Page, viewport = DESKTOP): Promise<TestTask> {
  await page.setViewportSize(viewport);
  await signIn(page, member("試標回合旅程"));
  return createReadyTask(page, 10);
}

/** Publishes `count` rounds through the API, each ended but the last. */
async function publishRounds(page: Page, task: TestTask, count: number): Promise<void> {
  for (let round = 1; round <= count; round += 1) {
    await publishRound(page, task.id);
    if (round < count) await endRound(page, task.id);
  }
}

/** The round table. */
function table(page: Page): Locator {
  return page.getByTestId("trial-round-table");
}

/** Every row's cells, as shown. */
function rows(page: Page): Promise<string[][]> {
  return page
    .getByTestId("trial-round-row")
    .evaluateAll((all) =>
      all.map((row) => [...row.querySelectorAll("td")].map((cell) => cell.textContent)),
    );
}

/** Counts, from now on, the publications `page` sends. */
function countPublications(page: Page): () => number {
  let sent = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/task-publications")) sent += 1;
  });
  return () => sent;
}

/** Waits for the notice `text` and for focus on the card's title, as after every success. */
async function expectPublished(page: Page, text: string): Promise<void> {
  await expect(toast(page).filter({ hasText: text })).toHaveCount(1);
  await expect(nextStep(page).getByRole("heading", { level: 3 })).toBeFocused();
}

test("主要旅程: publish R1, fill in the notes for R2, start the official run, all from the overview", async ({
  page,
}) => {
  const task = await leaderWithTask(page);
  await openDetail(page, task.id, task.name);
  const sent = countPublications(page);

  await nextStep(page).getByRole("button", { name: "新增試標回合 R1" }).dblclick();

  await expectPublished(page, "已建立試標回合");
  expect(sent()).toBe(1);
  await expect(page).toHaveURL(detailUrl(task.id));
  await expect(header(page).getByText("試標階段 · 第 1 回合", { exact: true })).toBeVisible();
  await expect(metrics(page).first()).toHaveText("目前回合R1");
  expect(await rows(page)).toEqual([["R1", "10", "2", "—", "—", "進行中", ""]]);
  await expect(nextStep(page).getByRole("button", { name: "新增試標回合 R2" })).toBeDisabled();

  await endRound(page, task.id);
  await page.reload();
  await nextStep(page).getByRole("button", { name: "新增試標回合 R2" }).click();
  const notes = page.getByRole("dialog", { name: "新增試標回合 R2：本輪修訂紀錄" });
  await expect(notes.getByRole("textbox", { name: /前一輪發現摘要/ })).toBeFocused();
  await notes.getByRole("textbox", { name: /前一輪發現摘要/ }).fill(FINDINGS);
  await notes.getByRole("textbox", { name: /指引異動摘要/ }).fill(CHANGES);
  await notes.getByRole("button", { name: "建立 R2" }).click();

  await expect(notes).toHaveCount(0);
  await expectPublished(page, "已建立試標回合");
  await expect(header(page).getByText("試標階段 · 第 2 回合", { exact: true })).toBeVisible();
  expect((await rows(page)).map((cells) => cells[0])).toEqual(["R1", "R2"]);

  await endRound(page, task.id);
  await page.reload();
  await nextStep(page).getByRole("button", { name: "開始正式標記" }).click();

  await expectPublished(page, "已啟動正式標記");
  await expect(header(page).getByText("正式標記中", { exact: true })).toBeVisible();
  await expect(page.getByTestId("overview-decision")).toContainText("正式標記進行中，共 80 筆");
  await expect(metrics(page).last()).toHaveText("正式標記池80");
  expect(sent()).toBe(3);
  const shown = `${page.url()}${await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))}`;
  expect(shown).not.toContain(FINDINGS);
});

test("成員改變後回到概覽: enabling the missing annotator makes R1 possible without a reload", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("試標回合旅程"));
  const task = await createConfiguredTask(page, SINGLE_OUTPUT);
  const { annotators } = await addTeam(page, task.id);
  const [away] = annotators;
  if (away === undefined) throw new Error("the team has no annotator");
  setTaskMember(task.id, away, { role: "annotator", status: "disabled" });
  await openDetail(page, task.id, task.name);
  const button = nextStep(page).getByRole("button", { name: "新增試標回合 R1" });
  await expect(button).toBeDisabled();
  await expect(button).toHaveAccessibleDescription(/標記員還差 1 位/);

  await selectTab(page, "成員管理");
  await rowButton(page, "啟用", away.name, "標記員").click();
  await expect(toast(page).filter({ hasText: "成員設定已更新" })).toHaveCount(1);
  await selectTab(page, "概覽");

  await expect(button).toBeEnabled();
  await expect(nextStep(page).getByRole("listitem").nth(1)).toHaveText(
    "已滿足 啟用中標記者 ≥ 2 目前 2 位",
  );
});

test.describe("the round table", () => {
  test("[03-03-S24] 試標回合表不畫連接線, wide and narrow, each date on one line", async ({
    page,
  }) => {
    const task = await leaderWithTask(page);
    await publishRounds(page, task, 3);
    await endRound(page, task.id);
    await openDetail(page, task.id, task.name);

    for (const viewport of [DESKTOP, PHONE]) {
      await page.setViewportSize(viewport);
      await expect(page.getByTestId("trial-round-row")).toHaveCount(3);
      const lines = await table(page)
        .locator("td, th")
        .evaluateAll((all) =>
          all.map((cell) => {
            const style = getComputedStyle(cell);
            const before = getComputedStyle(cell, "::before").content;
            const after = getComputedStyle(cell, "::after").content;
            return [style.borderLeftWidth, style.borderRightWidth, before, after].join(" ");
          }),
        );
      expect(new Set(lines)).toEqual(new Set(["0px 0px none none"]));
      const heights = await page
        .getByTestId("trial-round-row")
        .evaluateAll((all) => all.map((row) => row.getBoundingClientRect().height));
      expect(Math.max(...heights)).toBeLessThan(45);
      expect((await rows(page)).every((cells) => /^\d{4}-\d{2}-\d{2}$/.test(cells[6] ?? ""))).toBe(
        true,
      );
      await expectNoSideScroll(page);
    }
    // On the phone the table scrolls in its own box, from the keyboard too.
    const box = overview(page)
      .locator("[data-slot='data-table']")
      .filter({ has: page.getByTestId("trial-round-table") });
    expect((await boxOf(table(page))).width).toBeGreaterThan((await boxOf(box)).width);
    await box.focus();
    await expect(box).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => box.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
  });

  test("[03-03-S58] 進行中的回合也在表上", async ({ page }) => {
    const task = await leaderWithTask(page);
    await publishRounds(page, task, 2);

    await openDetail(page, task.id, task.name);

    await expect(page.getByTestId("trial-round-row")).toHaveCount(2);
    expect((await rows(page))[1]).toEqual(["R2", "10", "2", "—", "—", "進行中", ""]);
  });

  test("[03-03-S59] 回合表有七個欄位", async ({ page }) => {
    const task = await leaderWithTask(page);
    await publishRounds(page, task, 2);

    await openDetail(page, task.id, task.name);

    await expect(table(page).getByRole("columnheader")).toHaveText([
      "回合",
      "筆數",
      "標記者",
      "IAA",
      "Std",
      "結果",
      "完成時間",
    ]);
  });

  test("[03-03-S331] 回合結果分得出計算中與失敗, and only a computed round shows a value", async ({
    page,
  }) => {
    const task = await leaderWithTask(page);
    await publishRound(page, task.id);
    const cases: [RoundIaa, string[]][] = [
      ["pending", ["—", "—", "計算中"]],
      ["failed", ["—", "—", "計算失敗"]],
      ["uncomputable", ["無法計算", "無法計算", "無法判定"]],
      ["computed", ["0.82", "—", "已通過"]],
    ];
    await endRound(page, task.id);
    for (const [iaa, shown] of cases) {
      setRoundIaa(task.id, iaa);

      await openDetail(page, task.id, task.name);

      await expect(page.getByTestId("trial-round-row").locator("td")).toHaveText([
        "R1",
        "10",
        "2",
        ...shown,
        /^\d{4}-\d{2}-\d{2}$/,
      ]);
      await expect(overview(page)).not.toContainText("0.00");
    }
  });
});

test("390 寬走一次 R1: the button is as wide as the card and nothing scrolls sideways", async ({
  page,
}) => {
  const task = await leaderWithTask(page, PHONE);
  await openDetail(page, task.id, task.name);
  const button = nextStep(page).getByRole("button", { name: "新增試標回合 R1" });
  const list = await boxOf(nextStep(page).getByRole("list").first());
  expect((await boxOf(button)).width).toBeCloseTo(list.width, 0);

  await button.click();

  await expectPublished(page, "已建立試標回合");
  await expectNoSideScroll(page);
});

test("英文走一次 R1", async ({ page }) => {
  const task = await leaderWithTask(page);
  await openDetail(page, task.id, task.name);
  await page.getByRole("banner").getByTestId("lang-toggle").click();
  const card = nextStep(page);
  await expect(card.getByRole("listitem").first()).toHaveText(
    "Met Official pool has items left 90 left",
  );

  await card.getByRole("button", { name: "Add trial round R1" }).click();

  await expectPublished(page, "Trial round created");
  await expect(header(page).getByText("Trial stage · Round 1", { exact: true })).toBeVisible();
  expect((await readOverview(page, task.id)).currentRoundNo).toBe(1);
});
