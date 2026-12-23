/**
 * 「欄位分類」 after a reload, and after another person signs in (dataset-classify
 * tasks 11.2; spec dataset-classification 「重新整理後還原分類與審查」,
 * dataset-protected-content 「登出或換人後讀不到匯入前的內容」, task-creation
 * 「另開的瀏覽器分頁讀不到保存」), with the browser's real IndexedDB. A save the
 * browser refuses comes from a storage quota the file does not fit in. Every
 * value is made up.
 */
import type { Page } from "@playwright/test";

import type { TestAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { recordsUpload, type UploadPayload } from "../shared/fixtures/task-new-datasets.ts";
import { member, toast } from "../shared/task-list-page.ts";
import {
  NEW_PATH,
  action,
  attachEvidence,
  classification,
  classificationFile,
  fileInput,
  fileRows,
  kindOf,
  nameField,
  openNew,
  reachClassification,
  reviewOf,
} from "../shared/task-new-page.ts";
import { SINGLE_OUTPUT } from "../shared/task-settings.ts";
import {
  TAB_ID_KEY,
  answerUnload,
  browserStorage,
  savedRecords,
  saveHolds,
} from "../shared/task-new-storage.ts";

test.describe.configure({ timeout: 120_000 });

const WINDOW = { width: 1440, height: 900 };
const BASIS = "編造的資料，逐筆看過。";
const CHOOSE_AGAIN = "重新整理後需要重新選擇資料集檔案。";
const PDF_HEAD = Buffer.from("%PDF-1.4\n% synthetic review record\n");
const MB = 1024 * 1024;

/** a.json: `id`, `text`, `member_name` and `note`, all made up. */
function dataset(name = "a.json", padding = ""): UploadPayload {
  const extra = { member_name: "編造的名字", note: `編造的備註${padding}` };
  return recordsUpload(4, extra, name);
}

/** Signs `who` in at 1440 and opens New Task. */
async function arrive(page: Page, who: TestAccount = member("分類還原旅程")): Promise<void> {
  await page.setViewportSize(WINDOW);
  await signIn(page, who);
  await openNew(page);
}

/** On 「欄位分類」: three columns, the review and a.pdf; `note` stays open. */
async function halfDone(page: Page, evidence = PDF_HEAD): Promise<void> {
  await kindOf(page, "id").selectOption({ label: "受保護：個資或其他" });
  await kindOf(page, "text").selectOption({ label: "可公開" });
  await kindOf(page, "member_name").selectOption({ label: "受保護：個資或其他" });
  const form = reviewOf(page, "a.json");
  await form.getByRole("radio", { name: "有，相關欄位都已標成受保護" }).check();
  await form.getByRole("textbox", { name: "審查依據" }).fill(BASIS);
  await attachEvidence(page, "a.pdf", evidence);
  await expect(form.getByText("a.pdf")).toBeVisible();
}

/** What {@link halfDone} filled in is there. */
async function expectHalfDone(page: Page): Promise<void> {
  await expect(kindOf(page, "id")).toHaveValue("other");
  await expect(kindOf(page, "text")).toHaveValue("public");
  await expect(kindOf(page, "member_name")).toHaveValue("other");
  await expect(kindOf(page, "note").locator("option:checked")).toHaveText("請選擇");
  const form = reviewOf(page, "a.json");
  await expect(form.getByRole("radio", { name: "有，相關欄位都已標成受保護" })).toBeChecked();
  await expect(form.getByRole("textbox", { name: "審查依據" })).toHaveValue(BASIS);
}

/** On the classification again after the reload. */
async function expectClassificationStep(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { level: 2, name: "欄位分類" })).toBeVisible();
}

/** Leaves the page's origin `bytes` of storage, so that a larger save is refused. */
async function limitStorage(page: Page, bytes: number): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send("Storage.overrideQuotaForOrigin", {
    origin: new URL(page.url()).origin,
    quotaSize: bytes,
  });
}

/** Waits until the save says whether the browser stored `group`'s files. */
async function saveSays(page: Page, group: "dataset" | "evidence", unsaved: boolean) {
  await expect
    .poll(async () => {
      const found = /"unsaved":\{[^}]*\}/.exec(await browserStorage(page));
      return found?.[0] ?? "";
    })
    .toContain(`"${group}":${String(unsaved)}`);
}

test.describe("重新整理後還原分類與審查", () => {
  test("[03-02-S251] 重新整理後分類還在: three columns, the review, a.pdf, and what was not chosen is still open", async ({
    page,
  }) => {
    await arrive(page);
    await reachClassification(page, "還原分類", dataset());
    await halfDone(page);
    await saveHolds(page, "a.pdf");
    const asked = answerUnload(page);

    await page.reload();

    await expectClassificationStep(page);
    expect(asked.asked()).toBe(1);
    await expectHalfDone(page);
    await expect(reviewOf(page, "a.json").getByText("a.pdf")).toBeVisible();
    await expect(action(page, "下一步")).toBeDisabled();

    // What came back can be finished.
    await kindOf(page, "note").selectOption({ label: "可公開" });
    await action(page, "下一步").click();
    await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeFocused();
  });

  test("[03-02-S262] 瀏覽器存不下資料集時重選並重新分類: the upload area is on this step and nothing filled in comes back", async ({
    page,
  }) => {
    await arrive(page);
    await limitStorage(page, 2 * MB);
    await reachClassification(page, "存不下資料集", dataset("a.json", "字".repeat(MB / 4)));
    await halfDone(page);
    await saveHolds(page, BASIS);
    await saveSays(page, "dataset", true);
    answerUnload(page);

    await page.reload();

    await expectClassificationStep(page);
    await expect(page.getByTestId("dataset-restore-notice")).toHaveText(CHOOSE_AGAIN);
    await expect(action(page, "下一步")).toBeDisabled();
    await expect(classification(page)).toHaveCount(0);

    await fileInput(page).first().setInputFiles(dataset("again.json"));

    await expect(classificationFile(page, "again.json")).toContainText("4 欄未分類・審查未完成");
    for (const column of ["id", "text", "member_name", "note"]) {
      await expect(kindOf(page, column)).toHaveValue("");
    }
    const form = reviewOf(page, "again.json");
    await expect(form.getByRole("textbox", { name: "審查依據" })).toHaveValue("");
    await expect(form.getByText("a.pdf")).toHaveCount(0);
    await expect(action(page, "下一步")).toBeDisabled();
  });

  test("只有證明文件存不下: the rest is back, the file is named, and Next can be pressed", async ({
    page,
  }) => {
    await arrive(page);
    await limitStorage(page, 2 * MB);
    await reachClassification(page, "存不下文件", dataset());
    await halfDone(page, Buffer.concat([PDF_HEAD, Buffer.alloc(4 * MB, 0x20)]));
    await saveHolds(page, BASIS);
    await saveSays(page, "evidence", true);
    await saveSays(page, "dataset", false);
    answerUnload(page);

    await page.reload();

    await expectClassificationStep(page);
    await expectHalfDone(page);
    await expect(
      page.getByText("重新整理後需要重新附上「a.json」的證明文件。不附也可以繼續。"),
    ).toBeVisible();
    await expect(page.getByTestId("dataset-restore-notice")).toHaveCount(0);
    await kindOf(page, "note").selectOption({ label: "可公開" });
    await expect(action(page, "下一步")).toBeEnabled();
  });
});

/**
 * Rewrites this tab's save as the page before the classification left it: the
 * step counted from one to four, no classification, no documents.
 */
async function saveAsFourSteps(page: Page, step: 1 | 4): Promise<void> {
  await page.evaluate(
    ({ key, counted }) =>
      new Promise<void>((resolve, reject) => {
        const id = window.sessionStorage.getItem(key) ?? "";
        const opening = indexedDB.open("label-suite-task-new");
        opening.onerror = () => {
          reject(opening.error ?? new Error("cannot open"));
        };
        opening.onsuccess = () => {
          const db = opening.result;
          const transaction = db.transaction("drafts", "readwrite");
          const store = transaction.objectStore("drafts");
          const reading: IDBRequest<unknown> = store.get(id);
          reading.onsuccess = () => {
            const entry = reading.result as {
              draft: { draft: { step: string | number; classification?: unknown } };
              fileCounts: { evidence?: number };
              unsaved: { evidence?: boolean };
            };
            entry.draft.draft.step = counted;
            delete entry.draft.draft.classification;
            delete entry.fileCounts.evidence;
            delete entry.unsaved.evidence;
            store.put(entry, id);
          };
          transaction.oncomplete = () => {
            db.close();
            resolve();
          };
          transaction.onerror = () => {
            reject(transaction.error ?? new Error("cannot rewrite"));
          };
        };
      }),
    { key: TAB_ID_KEY, counted: step },
  );
}

test.describe("還原更新前畫面留下的內容", () => {
  test("from the first step: it comes back on 基本資料, and the next step is all open", async ({
    page,
  }) => {
    await arrive(page);
    await reachClassification(page, "更新前的任務", dataset());
    await action(page, "上一步").click();
    await saveHolds(page, '"step":"basicInfo"');
    await saveAsFourSteps(page, 1);
    answerUnload(page);

    await page.reload();

    await expect(nameField(page)).toHaveValue("更新前的任務");
    await expect(fileRows(page)).toHaveText(/a\.json/);
    await action(page, "下一步").click();
    await expect(classificationFile(page, "a.json")).toContainText("4 欄未分類・審查未完成");
  });

  test("更新前就開著的畫面: the creation without a dataset is refused; after F5 every column is open, the rest is kept, and it is created", async ({
    page,
  }) => {
    const refusals: unknown[] = [];
    await arrive(page);
    await reachClassification(page, "更新前的任務", dataset());
    await halfDone(page);
    await kindOf(page, "note").selectOption({ label: "可公開" });
    await action(page, "下一步").click();
    await action(page, "下一步").click();
    await page.getByRole("spinbutton", { name: "每回合抽樣筆數" }).fill("2");
    await action(page, "下一步").click();
    await page.getByRole("textbox", { name: "標記說明內容" }).fill("先讀完整句");
    await saveHolds(page, "先讀完整句");

    // The page of before sends no dataset; the platform's own refusal of that is what it gets.
    const creation = (url: URL) => url.pathname === "/api/v1/tasks";
    await page.route(creation, async (route) => {
      const headers = route.request().headers();
      const refused = await page.context().request.post(route.request().url(), {
        headers: {
          "X-CSRF-Token": headers["x-csrf-token"] ?? "",
          "Idempotency-Key": headers["idempotency-key"] ?? "",
        },
        multipart: { payload: JSON.stringify({ ...SINGLE_OUTPUT, name: "更新前的任務" }) },
      });
      const { code, errors } = (await refused.json()) as {
        code: string;
        errors: { field: string; code: string }[];
      };
      refusals.push({
        status: refused.status(),
        code,
        errors: errors.map((error) => ({ field: error.field, code: error.code })),
      });
      await route.fulfill({ response: refused });
    });
    await action(page, "建立任務").click();
    await expect
      .poll(() => refusals)
      .toEqual([
        {
          status: 400,
          code: "TASK_CREATE_INVALID",
          errors: [{ field: "payload.dataset", code: "incomplete_dataset" }],
        },
      ]);
    await expect(action(page, "建立任務")).toBeEnabled();
    await expect(page).toHaveURL(new RegExp(`${NEW_PATH}$`));
    await page.unroute(creation);
    await saveAsFourSteps(page, 4);
    answerUnload(page);

    await page.reload();

    await expectClassificationStep(page);
    await expect(classificationFile(page, "a.json")).toContainText("4 欄未分類・審查未完成");
    for (const column of ["id", "text", "member_name", "note"]) {
      await expect(kindOf(page, column).locator("option:checked")).toHaveText("請選擇");
    }
    await expect(reviewOf(page, "a.json").getByRole("textbox", { name: "審查依據" })).toHaveValue(
      "",
    );
    await expect(action(page, "下一步")).toBeDisabled();

    await halfDone(page);
    await kindOf(page, "note").selectOption({ label: "可公開" });
    await action(page, "下一步").click();
    await action(page, "下一步").click();
    await expect(page.getByRole("spinbutton", { name: "每回合抽樣筆數" })).toHaveValue("2");
    await action(page, "下一步").click();
    await expect(page.getByRole("textbox", { name: "標記說明內容" })).toHaveValue("先讀完整句");
    await action(page, "建立任務").click();
    await expect(page).toHaveURL(/\/task-management\/task-detail\?task_id=[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("更新前的任務");
    await expect(page.getByTestId("overview-split-summary")).toHaveText("總筆數 4 筆");
  });
});

test.describe("登出或換人", () => {
  /** Nothing of the first person is left where a script can read it. */
  async function expectNothingStored(page: Page): Promise<void> {
    await expect.poll(() => savedRecords(page)).toBe(0);
    const stored = await browserStorage(page);
    for (const text of ["第一位的任務", BASIS, "a.json", "a.pdf", "member_name"]) {
      expect(stored).not.toContain(text);
    }
  }

  test("登出後下一位從空白的第一步開始, and the browser holds none of the files, classification or review", async ({
    page,
  }) => {
    await arrive(page);
    await reachClassification(page, "第一位的任務", dataset());
    await halfDone(page);
    await saveHolds(page, "a.pdf");

    await page.getByRole("button", { name: "登出" }).click();
    await expect(page).toHaveURL(/\/account\/login/);
    await expectNothingStored(page);

    await arrive(page, member("下一位"));
    await expect(nameField(page)).toHaveValue("");
    await expect(fileRows(page)).toHaveCount(0);
    await expectNothingStored(page);
  });

  test("換人: another tab signs in as somebody else, and F5 here is a blank first step", async ({
    page,
    context,
  }) => {
    await arrive(page);
    await reachClassification(page, "第一位的任務", dataset());
    await halfDone(page);
    await saveHolds(page, "a.pdf");

    const other = await context.newPage();
    await other.setViewportSize(WINDOW);
    await context.clearCookies();
    await signIn(other, member("換上的人"));
    answerUnload(page);
    await page.reload();

    await expect(toast(page)).toHaveText(
      "已改用另一個帳號登入。上一個帳號還沒送出的內容已經清掉。",
    );
    await expect(nameField(page)).toHaveValue("");
    await expect(fileRows(page)).toHaveCount(0);
    await expect(page.getByText("a.json")).toHaveCount(0);
    await expectNothingStored(page);
  });

  test("另開的瀏覽器分頁讀不到保存, also when it starts with a copy of this tab's sessionStorage", async ({
    page,
  }) => {
    await arrive(page);
    await reachClassification(page, "第一位的任務", dataset());
    await halfDone(page);
    await saveHolds(page, "a.pdf");
    const id = await page.evaluate((key) => window.sessionStorage.getItem(key), TAB_ID_KEY);
    expect(id).not.toBeNull();

    const opening = page.waitForEvent("popup");
    await page.evaluate((path) => {
      window.open(path);
    }, NEW_PATH);
    const copy = await opening;
    await expect(nameField(copy)).toHaveValue("");
    await expect(fileRows(copy)).toHaveCount(0);
    await nameField(copy).fill("另一個分頁的任務");
    await saveHolds(copy, "另一個分頁的任務");
    expect(await copy.evaluate((key) => window.sessionStorage.getItem(key), TAB_ID_KEY)).not.toBe(
      id,
    );

    answerUnload(page);
    await page.reload();
    await expectClassificationStep(page);
    await expectHalfDone(page);
    await expect(nameField(copy)).toHaveValue("另一個分頁的任務");
  });
});
