/**
 * Changing the source files of a draft (dataset-classify tasks 11.4; spec
 * task-dataset-replacement), in a real browser against the real backend and
 * Vite dev server. Every file is really imported. Only what a healthy run never
 * does is made at the network's edge: a connection that drops, with the
 * platform having finished or not, and one error of the platform's own. Waits
 * are web-first assertions; there is no fixed sleep.
 */
import type { Page } from "@playwright/test";

import { fulfillError } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn, signedInDevice } from "../shared/fixtures/roles.ts";
import {
  SAVE_FAILED,
  SAVE_UNKNOWN,
  addFiles,
  askImpact,
  boundDataset,
  confirmButton,
  datasetFile,
  editDataset,
  importedFile,
  messages,
  removeFile,
  saveDataset,
} from "../shared/task-dataset.ts";
import { DESKTOP, member, toast } from "../shared/task-list-page.ts";
import { completeClassification, roleOf } from "../shared/task-new-page.ts";
import {
  CONFLICT_LINE,
  ITEM_PAIR,
  SAVED_BASIC,
  SINGLE_OUTPUT,
  cardButton,
  countWrites,
  createDatasetTask,
  readSettings,
  rowOf,
  sectionCard,
  settingsApi,
} from "../shared/task-settings.ts";
import { createOldDraft, journeyTag, setTaskMember, type TestTask } from "../shared/tasks.ts";

test.describe.configure({ timeout: 120_000 });

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

const FIRST = "made-up.json";

/** A project leader signed in on `page`, with a draft of 100 imported records. */
async function leaderWithDataset(page: Page): Promise<TestTask> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("換資料集旅程"));
  return createDatasetTask(page, SINGLE_OUTPUT, messages(100, "原本"));
}

/** The total the basics show in view. */
async function expectTotal(page: Page, total: string): Promise<void> {
  await expect(
    rowOf(sectionCard(page, "基本資料"), "資料集").getByTestId("settings-row-value"),
  ).toHaveText(`${total} 筆`);
}

async function expectSaved(page: Page): Promise<void> {
  await expect(toast(page).filter({ hasText: SAVED_BASIC })).toHaveCount(1);
}

test("追加與移除: the kept file stays first, the totals follow, and each save is the next version", async ({
  page,
}) => {
  const task = await leaderWithDataset(page);
  await editDataset(page, task);
  await addFiles(page, datasetFile("more.json", messages(50, "追加")));

  const dialog = await askImpact(page);
  await expect(dialog.getByRole("row").nth(1)).toHaveText("每回合抽樣筆數每回合 12 筆每回合 18 筆");
  await confirmButton(dialog).click();
  await expectSaved(page);
  await expectTotal(page, "150");
  expect(await boundDataset(page, task.id)).toMatchObject({
    versionNo: 2,
    sources: [{ name: FIRST }, { name: "more.json" }],
  });

  await editDataset(page, task);
  await removeFile(page, FIRST);
  await expect(page.getByText("檔案已移除，欄位用途已重設，請重新確認。")).toBeVisible();
  await roleOf(page, "message").selectOption("input");
  await saveDataset(page);
  await expectTotal(page, "50");
  expect(await boundDataset(page, task.id)).toMatchObject({
    versionNo: 3,
    sources: [{ name: "more.json" }],
  });
});

test("換檔: every imported file replaced, another record source chosen, nothing sent until the impact is confirmed", async ({
  page,
}) => {
  const task = await leaderWithDataset(page);
  await editDataset(page, task);
  const source = page.getByRole("combobox", { name: "資料列來源" });
  await expect(source).toBeDisabled();
  await expect(source).toHaveAccessibleDescription("要換資料列來源，請先移除已匯入的檔案。");
  const saves = countWrites(page, task.id, "PUT", "task-dataset");

  await removeFile(page, FIRST);
  await addFiles(
    page,
    datasetFile("two.json", { long: messages(30, "長"), short: messages(20, "短") }),
  );
  await expect(source).toBeEnabled();
  await source.selectOption({ label: "short · 20 筆" });
  await expect(page.getByText("已換資料列來源，請重新分類。")).toBeVisible();
  await completeClassification(page);
  await roleOf(page, "message").selectOption("input");

  const dialog = await askImpact(page);
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(cardButton(page, "儲存")).toBeFocused();
  expect(saves()).toBe(0);

  await saveDataset(page);
  await expectSaved(page);
  await expectTotal(page, "20");
  expect(saves()).toBe(1);
});

test("[03-03-S368] 沒有資料集的草稿可以補上: the note, the files classified, and the first version bound", async ({
  page,
}) => {
  const leader = member("補上資料集旅程");
  const task = createOldDraft(leader, `舊草稿 ${journeyTag()}`);
  await page.setViewportSize(DESKTOP);
  await signIn(page, leader);
  await editDataset(page, task);
  await expect(page.getByText(/^這個任務還沒有資料集。上傳檔案/)).toBeVisible();

  await cardButton(page, "儲存").click();
  await expect(page.getByTestId("dataset-error")).toHaveText("至少要有一個資料集。");
  await expect(page.getByTestId("dataset-drop-zone")).toBeFocused();

  const records = Array.from({ length: 40 }, (_, index) => ({ text: `第 ${String(index)} 句` }));
  await addFiles(page, datasetFile("first.json", records));
  await expect(roleOf(page, "text")).toHaveValue("input");
  await expect(
    page.getByText("新檔案沒有「label」，原本的用途已拿掉。其他欄位的用途都保留。"),
  ).toBeVisible();
  await saveDataset(page);

  await expectSaved(page);
  await expectTotal(page, "40");
  expect(await boundDataset(page, task.id)).toMatchObject({ versionNo: 1, itemCount: 40 });
});

test("換資料集後項目對名稱照新的輸入欄位", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("項目對換檔旅程"));
  const pairs = (first: string, second: string) =>
    Array.from({ length: 20 }, (_, index) => ({
      [first]: `甲 ${String(index)}`,
      [second]: `乙 ${String(index)}`,
    }));
  const task = await createDatasetTask(page, ITEM_PAIR, pairs("question", "answer"));
  await editDataset(page, task);
  await removeFile(page, FIRST);
  await addFiles(page, datasetFile("pairs.json", pairs("sentence1", "sentence2")));
  await roleOf(page, "sentence1").selectOption("input");
  await roleOf(page, "sentence2").selectOption("input");
  await saveDataset(page);
  await expectSaved(page);

  const settings = await readSettings(page, task.id);
  expect(JSON.stringify(settings.config)).not.toMatch(/問句|答句/);
  await page.getByRole("tab", { name: "標記設定", exact: true }).click();
  await page.getByRole("button", { name: "編輯標記設定" }).click();
  await expect(page.getByTestId("preview-item-name")).toHaveText(["sentence1", "sentence2"]);
});

test("兩個人同時換檔: one takes effect, the other is told and keeps the files", async ({
  page,
  browser,
}) => {
  const task = await leaderWithDataset(page);
  const second = member("另一位負責人");
  setTaskMember(task.id, second, { role: "project_leader", status: "active" });
  const { page: other, context } = await signedInDevice(browser, second, { viewport: DESKTOP });

  const dialogs = [];
  for (const [who, name] of [
    [page, "mine.json"],
    [other, "theirs.json"],
  ] as const) {
    await editDataset(who, task);
    await addFiles(who, datasetFile(name, messages(30, name)));
    dialogs.push(await askImpact(who));
  }
  await Promise.all(dialogs.map((dialog) => confirmButton(dialog).click()));

  const conflict = (who: Page) => who.getByRole("alert").filter({ hasText: CONFLICT_LINE });
  await expect(conflict(page).or(toast(page).filter({ hasText: SAVED_BASIC }))).toHaveCount(1);
  await expect(conflict(other).or(toast(other).filter({ hasText: SAVED_BASIC }))).toHaveCount(1);
  const lost = [page, other];
  const refused: Page[] = [];
  for (const who of lost) if ((await conflict(who).count()) === 1) refused.push(who);
  expect(refused).toHaveLength(1);
  const [late] = refused;
  if (late === undefined) throw new Error("nobody was refused");
  await expect(late.getByTestId("dataset-file-row")).toHaveCount(1);
  await expect(cardButton(late, "儲存")).toHaveAttribute("aria-disabled", "true");

  const winner = late === page ? "theirs.json" : "mine.json";
  expect(await boundDataset(page, task.id)).toMatchObject({
    versionNo: 2,
    sources: [{ name: FIRST }, { name: winner }],
  });
  await context.close();
});

test.describe("when the result does not arrive", () => {
  /** Drops the first save's connection, after the platform finished it when `finished`. */
  async function dropFirstSave(page: Page, task: TestTask, finished: boolean): Promise<void> {
    let dropped = false;
    await page.route(
      (url) => url.pathname === settingsApi(task.id, "task-dataset"),
      async (route) => {
        if (route.request().method() !== "PUT" || dropped) {
          await route.fallback();
          return;
        }
        dropped = true;
        if (finished) await route.fetch();
        await route.abort("connectionreset");
      },
    );
  }

  test("斷線而平台其實成立: back in view with the notice, one request, one new version", async ({
    page,
  }) => {
    const task = await leaderWithDataset(page);
    await dropFirstSave(page, task, true);
    const saves = countWrites(page, task.id, "PUT", "task-dataset");
    await editDataset(page, task);
    await addFiles(page, datasetFile("more.json", messages(20, "追加")));

    await saveDataset(page);

    await expectSaved(page);
    await expectTotal(page, "120");
    expect(saves()).toBe(1);
    expect(await boundDataset(page, task.id)).toMatchObject({ versionNo: 2 });
  });

  test("斷線而平台沒有成立: it says that it may still be working; the next press saves once", async ({
    page,
  }) => {
    const task = await leaderWithDataset(page);
    await dropFirstSave(page, task, false);
    await editDataset(page, task);
    await addFiles(page, datasetFile("more.json", messages(20, "追加")));
    await saveDataset(page);

    await expect(page.getByRole("status").filter({ hasText: SAVE_UNKNOWN })).toHaveCount(1);
    await expect(page.getByText(SAVE_FAILED)).toHaveCount(0);
    await expect(cardButton(page, "儲存")).toBeFocused();
    await expect(importedFile(page, FIRST)).toHaveCount(1);
    await expect(page.getByTestId("dataset-file-row")).toHaveCount(1);

    await saveDataset(page);
    await expectSaved(page);
    expect(await boundDataset(page, task.id)).toMatchObject({ versionNo: 2, itemCount: 120 });
  });

  test("換檔案失敗時不影響任務: the platform's own error, then the same files saved", async ({
    page,
  }) => {
    const task = await leaderWithDataset(page);
    let failed = false;
    await page.route(
      (url) => url.pathname === settingsApi(task.id, "task-dataset"),
      async (route) => {
        if (route.request().method() !== "PUT" || failed) {
          await route.fallback();
          return;
        }
        failed = true;
        await fulfillError(route, 500, "INTERNAL_ERROR");
      },
    );
    await editDataset(page, task);
    await addFiles(page, datasetFile("more.json", messages(20, "追加")));
    await saveDataset(page);

    await expect(page.getByRole("alert").filter({ hasText: SAVE_FAILED })).toHaveCount(1);
    expect(await boundDataset(page, task.id)).toMatchObject({ versionNo: 1, itemCount: 100 });

    await saveDataset(page);
    await expectSaved(page);
    await expectTotal(page, "120");
  });
});
