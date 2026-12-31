/**
 * What reaches a browser of an imported dataset, and what stays in it
 * (dataset-classify tasks 11.5), against the real backend. A draft's one file
 * has a marked name and marked protected columns; every answer each person's
 * browser receives is kept and searched, so a name that is only not drawn is
 * found too. The marks are made up and stand for no real answer (Hard Rule 6).
 */
import type { Browser, Page } from "@playwright/test";

import { followAnswers, followed } from "../shared/answer-log.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn, signedInDevice } from "../shared/fixtures/roles.ts";
import {
  addProtectedFile,
  chooseKinds,
  datasetFile,
  editDataset,
  importedFile,
  saveDataset,
} from "../shared/task-dataset.ts";
import { ALL_TABS, detailHref, detailTab, selectTab } from "../shared/task-detail-page.ts";
import { DESKTOP, member, openList, rowOf, toast } from "../shared/task-list-page.ts";
import { action, completeClassification, fillStepOne, openNew } from "../shared/task-new-page.ts";
import {
  SAVED_BASIC,
  SECTIONS,
  SINGLE_OUTPUT,
  cardButton,
  chooseSection,
  createDatasetTask,
  openSettings,
  startEdit,
} from "../shared/task-settings.ts";
import { setTaskMember, type TestTask } from "../shared/tasks.ts";

test.describe.configure({ timeout: 120_000 });

const FILE = "CANARY-FILE-7731.json";
const GOLD = "CANARY-GOLD-4402";
const ADDED = "CANARY-FILE-ADDED.json";
const PERSONAL = "CANARY-PERSON-9025";
const COLUMNS = { answer: "CANARY-COL-GOLD", split: "CANARY-COL-SPLIT", other: "CANARY-COL-NAME" };

/** What no browser may receive, whoever asks: the protected columns' names and values. */
const PROTECTED = [GOLD, PERSONAL, ...Object.values(COLUMNS)];

/** The same columns' kinds, as the classification's selects name them. */
const KINDS = {
  [COLUMNS.answer]: "受保護：標準答案",
  [COLUMNS.split]: "受保護：資料切分",
  [COLUMNS.other]: "受保護：個資或其他",
};

/** Twenty records; a tenth is the test set, and every one has an answer and a name. */
const RECORDS = Array.from({ length: 20 }, (_, index) => ({
  message: `第 ${String(index + 1)} 則範例訊息`,
  channel: "chat",
  [COLUMNS.answer]: `${GOLD}-${String(index)}`,
  [COLUMNS.split]: index < 2 ? "test" : "train",
  [COLUMNS.other]: `${PERSONAL}-${String(index)}`,
}));

const PAYLOAD = {
  ...SINGLE_OUTPUT,
  fieldRoles: { message: "input", channel: "evidence" },
} as const;

// The routes that read the answers are waited for even when the journey fails.
test.afterEach(async ({ page }) => {
  await page.context().unrouteAll({ behavior: "wait" });
  for (const context of followed.splice(0)) {
    if (context === page.context()) continue;
    await context.unrouteAll({ behavior: "wait" });
    await context.close();
  }
});

async function leaderWithMarks(page: Page): Promise<TestTask> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("資料集存取旅程"));
  return createDatasetTask(page, PAYLOAD, RECORDS, COLUMNS, FILE);
}

/** Someone else on the task, or not on it at all, on a device of their own. */
async function otherPerson(
  browser: Browser,
  task: TestTask,
  role: "reviewer" | "annotator" | null,
) {
  const account = member("其他人");
  if (role !== null) setTaskMember(task.id, account, { role, status: "active" });
  return signedInDevice(browser, account, { viewport: DESKTOP });
}

/** Walks the settings tab in view, every section. */
async function walkSettings(page: Page, task: TestTask): Promise<void> {
  await openSettings(page, task);
  for (const section of SECTIONS.slice(1)) await chooseSection(page, section);
}

function expectNoneOf(text: string, marks: readonly string[]): void {
  for (const mark of marks) expect(text.includes(mark), `${mark} was found`).toBe(false);
}

test("[05-03-S68] 檔名與大小只有負責人編輯時讀得到: in the basics' edit only, in no other answer of four people", async ({
  page,
  browser,
}) => {
  const task = await leaderWithMarks(page);
  const answers = await followAnswers(page.context(), GOLD);
  await walkSettings(page, task);
  await startEdit(page, "審核設定");
  await cardButton(page, "取消").click();
  await chooseSection(page, "標記設定");
  await startEdit(page, "標記設定");
  await expect(page.getByRole("region", { name: "標記預覽" })).toContainText("第 1 則範例訊息");
  await cardButton(page, "取消").click();
  const seen = await answers.read(
    `/tasks/${task.id}`,
    "/task-settings-detail",
    "/task-settings-options",
    "/task-label-preview",
  );
  expectNoneOf(seen, [FILE, "byteSize", ...PROTECTED]);

  await editDataset(page, task);
  await expect(importedFile(page, FILE)).toHaveCount(1);
  await expect(importedFile(page, FILE)).toContainText(/\d+(\.\d)? (B|KB)/);
  const editing = await answers.read("/task-dataset");
  expect(editing).toContain(FILE);
  expectNoneOf(editing, PROTECTED);
  await cardButton(page, "取消").click();

  for (const role of ["reviewer", "annotator", null] as const) {
    const { context, page: other } = await otherPerson(browser, task, role);
    const received = await followAnswers(context, GOLD);
    if (role === "reviewer") {
      await walkSettings(other, task);
      await received.read("/task-settings-detail");
    } else {
      await other.goto(detailHref(task.id, "&tab=settings"));
      await expect(other.getByRole("main")).toBeVisible();
    }
    await received.read(`/tasks/${task.id}`);
    await openList(other);
    await expect(rowOf(other, task.name)).toHaveCount(role === null ? 0 : 1);
    const text = await received.read("/api/v1/tasks");
    expectNoneOf(text + (await other.locator("body").innerText()), [
      FILE,
      "byteSize",
      ...PROTECTED,
    ]);
  }
});

/** Everything a browser keeps by itself for this page: storage, databases, address and title. */
async function keptByBrowser(page: Page): Promise<string> {
  const kept = await page.evaluate(async () => {
    const parts: string[] = [
      JSON.stringify(Object.entries(window.localStorage)),
      JSON.stringify(Object.entries(window.sessionStorage)),
      window.location.href,
      document.title,
      JSON.stringify(window.history.state),
    ];
    for (const { name } of await window.indexedDB.databases()) {
      if (name === undefined) continue;
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = window.indexedDB.open(name);
        open.onsuccess = () => {
          resolve(open.result);
        };
        open.onerror = () => {
          reject(new Error("the database cannot be opened"));
        };
      });
      for (const store of Array.from(db.objectStoreNames)) {
        const all = await new Promise<unknown[]>((resolve, reject) => {
          const read = db.transaction(store).objectStore(store).getAll();
          read.onsuccess = () => {
            resolve(read.result as unknown[]);
          };
          read.onerror = () => {
            reject(new Error("the store cannot be read"));
          };
        });
        parts.push(
          JSON.stringify(all, (_key, value: unknown) => {
            if (value instanceof Map) return Array.from(value.entries());
            return value instanceof File ? value.name : value;
          }),
        );
      }
      db.close();
    }
    return parts;
  });
  return kept.join("\n");
}

test("瀏覽器裡不留下答案、個資、切分與來源資訊: storage, address, title, console and every tab, after a creation and a change", async ({
  page,
}) => {
  const said: string[] = [];
  page.on("console", (message) => said.push(message.text()));
  const received = await followAnswers(page.context(), GOLD);
  const marks = [FILE, ADDED, GOLD, PERSONAL, ...Object.values(COLUMNS)];
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("瀏覽器留存旅程"));

  // While the page is being filled in, a reload has to bring it back: the marks are found.
  await openNew(page);
  // 「text」 is a name the page takes for the input by itself.
  const records = RECORDS.map(({ message, ...record }) => ({ text: message, ...record }));
  await fillStepOne(page, datasetFile(FILE, records), "留存旅程");
  await action(page, "下一步").click();
  await chooseKinds(page, KINDS);
  await completeClassification(page);
  await expect.poll(async () => (await keptByBrowser(page)).includes(FILE)).toBe(true);
  await action(page, "下一步").click();
  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "啟動設定" })).toBeVisible();
  await action(page, "下一步").click();
  await action(page, "建立任務").click();
  await expect(detailTab(page, "設定")).toBeVisible();
  expectNoneOf(await keptByBrowser(page), marks);

  await selectTab(page, "設定");
  await startEdit(page, "基本資料");
  // The upload area is off until the stored files are read; the hidden input behind it is not.
  await expect(importedFile(page, FILE)).toBeVisible();
  await addProtectedFile(page, datasetFile(ADDED, records.slice(0, 5)), KINDS);
  await saveDataset(page);
  await expect(toast(page).filter({ hasText: SAVED_BASIC })).toHaveCount(1);

  // The creation, the read for the edit and the change itself, each with its body.
  const all = await received.read("/api/v1/tasks", "/task-settings-detail", "/task-dataset");
  expect(all).toContain(`"datasetRecordCount":${String(records.length)}`);
  expect(all).toContain(`"totalItemCount":${String(records.length + 5)}`);
  expect(all).not.toMatch(/"(digest|recordPath|preprocessingVersion|sourceRef)"/);
  for (const tab of ALL_TABS) {
    await selectTab(page, tab);
    expectNoneOf(await page.locator("body").innerText(), marks);
    expectNoneOf(await keptByBrowser(page), marks);
  }
  // After a reload the browser has nothing but its storage to draw from.
  await page.reload();
  await expect(detailTab(page, "工時紀錄")).toBeVisible();
  expectNoneOf(await keptByBrowser(page), marks);
  // Last, so that it covers every tab and the reload as well.
  expectNoneOf(said.join("\n"), marks);
});
