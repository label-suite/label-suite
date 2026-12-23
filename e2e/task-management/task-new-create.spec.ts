/**
 * New Task's startup settings and the guidelines, creating the task, F5 and leaving
 * (task-new-create tasks 8.1; spec task-creation 「建立時一次完成四件事並建出草稿」
 * 「建立成功後前往任務詳情並清掉暫存」「重新整理後還原到原本那一步」「按 F5 或關閉
 * 瀏覽器分頁時由瀏覽器先問」「建立的請求與回應碰不到答案」「深色模式、減少動畫與
 * 手機」, and #759's leave journeys again from the startup settings and the guidelines). Datasets
 * and attachments are built in memory; every value is synthetic.
 */
import type { Locator, Page, Request } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, pathIs, signIn } from "../shared/fixtures/roles.ts";
import { recordsUpload, type UploadPayload } from "../shared/fixtures/task-new-datasets.ts";
import {
  DESKTOP,
  LIST_PATH,
  PHONE,
  expectNoSideScroll,
  mainNav,
  member,
  openList,
  rowOf,
  tabBar,
  toast,
} from "../shared/task-list-page.ts";
import {
  LEAVE_TITLE,
  NEW_PATH,
  action,
  fileRows,
  nameField,
  newTaskTab,
  openNew,
  toLabelConfig,
  upload,
} from "../shared/task-new-page.ts";

test.describe.configure({ timeout: 120_000 });

const PDF = Buffer.from("%PDF-1.4\n% synthetic guideline\n");
const CREATED = "任務建立成功，正在前往任務詳情…";
const TAB_ID_KEY = "labelSuite.taskNew.tabId";

type Viewport = typeof DESKTOP;

/** Signs a new member in at `viewport` and opens New Task. */
async function arrive(page: Page, name: string, viewport: Viewport = DESKTOP): Promise<void> {
  await page.setViewportSize(viewport);
  await signIn(page, member(name));
  await openNew(page);
}

/** Step one with `file`, the chosen output types and 單一項目; then on to the startup settings. */
async function reachStartup(
  page: Page,
  file: UploadPayload = recordsUpload(100),
  generation = false,
  taskName = "情感分類",
): Promise<void> {
  await nameField(page).fill(taskName);
  await upload(page, file);
  await page.getByRole("checkbox", { name: "分類" }).click();
  await page.getByRole("radio", { name: "單一標籤" }).click();
  if (generation) {
    await page.getByRole("checkbox", { name: "生成" }).click();
    await page.getByRole("checkbox", { name: "自由文字" }).click();
  }
  await page.getByRole("radio", { name: "單一項目" }).click();
  await toLabelConfig(page);
  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "啟動設定" })).toBeVisible();
}

/** The sample count field. */
function count(page: Page): Locator {
  return page.getByRole("spinbutton", { name: "每回合抽樣筆數" });
}

/** One guideline group. */
function group(page: Page, name: "提供給標記員" | "提供給審核員"): Locator {
  return page.getByRole("region", { name });
}

/** Chooses `files` in a guideline group's picker. */
async function attach(
  page: Page,
  name: "提供給標記員" | "提供給審核員",
  files: { name: string; mimeType: string; buffer: Buffer }[],
): Promise<void> {
  await group(page, name).locator('input[type="file"]').setInputFiles(files);
}

/** The startup settings and the guidelines filled: the count `samples`, a guideline and guide.pdf. */
async function reachGuidelines(page: Page, samples = "7"): Promise<void> {
  await count(page).fill(samples);
  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "標記說明" })).toBeVisible();
  await page.getByRole("textbox", { name: "標記說明內容" }).fill("先讀完整句");
  await attach(page, "提供給標記員", [
    { name: "guide.pdf", mimeType: "application/pdf", buffer: PDF },
  ]);
  await expect(group(page, "提供給標記員").getByText("guide.pdf")).toBeVisible();
}

/** Waits until the reload save, written 300 ms after the last change, holds `text`. */
async function saveHolds(page: Page, text: string): Promise<void> {
  await expect.poll(() => browserStorage(page)).toContain(text);
}

/** Every value of this tab's sessionStorage and of every IndexedDB store, as one text. */
async function browserStorage(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const dump = (name: string) =>
      new Promise<string[]>((resolve, reject) => {
        const opening = indexedDB.open(name);
        opening.onerror = () => {
          reject(opening.error ?? new Error(`cannot open ${name}`));
        };
        opening.onsuccess = () => {
          const db = opening.result;
          const stores = Array.from(db.objectStoreNames);
          if (stores.length === 0) {
            db.close();
            resolve([]);
            return;
          }
          const transaction = db.transaction(stores, "readonly");
          const values: string[] = [];
          for (const store of stores) {
            const all = transaction.objectStore(store).getAll();
            all.onsuccess = () => {
              values.push(JSON.stringify(all.result));
            };
          }
          transaction.oncomplete = () => {
            db.close();
            resolve(values);
          };
          transaction.onerror = () => {
            reject(transaction.error ?? new Error(`cannot read ${name}`));
          };
        };
      });
    const databases = "databases" in indexedDB ? await indexedDB.databases() : [];
    const contents = await Promise.all(
      databases.flatMap((database) => (database.name === undefined ? [] : [dump(database.name)])),
    );
    return [JSON.stringify({ ...window.sessionStorage }), ...contents.flat()].join("\n");
  });
}

/** How many records the reload database holds; 0 when it does not exist. */
async function savedRecords(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const databases = "databases" in indexedDB ? await indexedDB.databases() : [];
    if (!databases.some((database) => database.name === "label-suite-task-new")) return 0;
    return new Promise<number>((resolve, reject) => {
      const opening = indexedDB.open("label-suite-task-new");
      opening.onerror = () => {
        reject(opening.error ?? new Error("cannot open"));
      };
      opening.onsuccess = () => {
        const db = opening.result;
        const stores = Array.from(db.objectStoreNames);
        if (stores.length === 0) {
          db.close();
          resolve(0);
          return;
        }
        const counting = db
          .transaction(stores, "readonly")
          .objectStore(stores[0] ?? "")
          .count();
        counting.onsuccess = () => {
          db.close();
          resolve(counting.result);
        };
      };
    });
  });
}

/** Records every create request the page sends. */
function createRequests(page: Page): Request[] {
  const sent: Request[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/tasks") {
      sent.push(request);
    }
  });
  return sent;
}

/** Answers every `beforeunload` question with continue and records that one was asked. */
function answerUnload(page: Page): { asked: () => number } {
  let asked = 0;
  page.on("dialog", (dialog) => {
    if (dialog.type() === "beforeunload") asked += 1;
    void dialog.accept();
  });
  return { asked: () => asked };
}

/** The text elements of the main area whose contrast is under WCAG AA. */
async function lowContrast(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const parse = (value: string): [number, number, number, number] | null => {
      const match = /^rgba?\(([^)]+)\)$/.exec(value);
      if (match === null) return null;
      const parts = (match[1] ?? "")
        .split(/[\s,/]+/)
        .filter(Boolean)
        .map(Number);
      const [r = 0, g = 0, b = 0, a = 1] = parts;
      return [r, g, b, a];
    };
    const luminance = ([r, g, b]: [number, number, number, number]) => {
      const channel = (c: number) => {
        const v = c / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };
    const background = (element: Element | null): [number, number, number, number] | null => {
      for (let current = element; current !== null; current = current.parentElement) {
        const color = parse(getComputedStyle(current).backgroundColor);
        if (color === null) return null;
        if (color[3] >= 1) return color;
      }
      return parse(getComputedStyle(document.body).backgroundColor);
    };
    const failures: string[] = [];
    const main = document.querySelector("main") ?? document.body;
    for (const element of Array.from(main.querySelectorAll<HTMLElement>("*"))) {
      const ownText = Array.from(element.childNodes)
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? "")
        .join("")
        .trim();
      if (ownText === "" || element.closest("[aria-disabled='true'],:disabled") !== null) continue;
      const style = getComputedStyle(element);
      if (style.visibility === "hidden" || element.getClientRects().length === 0) continue;
      const fg = parse(style.color);
      const bg = background(element);
      if (fg === null || bg === null) continue;
      const [l1, l2] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
      const ratio = ((l1 ?? 0) + 0.05) / ((l2 ?? 0) + 0.05);
      const size = Number.parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5))
        failures.push(`${ownText.slice(0, 20)} ${ratio.toFixed(2)} ${element.tagName}`);
    }
    return failures;
  });
}

test.describe("建立任務", () => {
  test("主要旅程: prefill 18, count 7, isolation off, a guideline with guide.pdf; created, listed, and New Task blank again", async ({
    page,
  }) => {
    const sent = createRequests(page);
    await arrive(page, "建立任務旅程");
    await reachStartup(page, recordsUpload(100), true, "建立旅程任務");

    await expect(count(page)).toHaveValue("18");
    await count(page).fill("7");
    await page.getByRole("switch", { name: "資料隔離" }).click();
    await expect(page.getByRole("switch", { name: "資料隔離" })).not.toBeChecked();
    await reachGuidelines(page);
    expect(sent).toHaveLength(0);

    await action(page, "建立任務").click();

    await expect(toast(page)).toContainText(CREATED);
    // The success goes to the new task's detail page (spec task-creation).
    await expect(page).toHaveURL(/\/task-management\/task-detail\?task_id=[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1, name: "建立旅程任務" })).toBeVisible();
    expect(sent).toHaveLength(1);
    await expect(newTaskTab(page)).toHaveCount(0);
    await openList(page);
    const row = rowOf(page, "建立旅程任務");
    await expect(row).toBeVisible();
    await expect(row.getByRole("button", { name: "刪除" })).toBeEnabled();

    // [03-02-S210] the E2E half: 新增任務 after a success is a blank step one (spec Q31).
    await page.getByRole("tabpanel").getByRole("link", { name: "新增任務" }).click();
    await expect(page).toHaveURL(pathIs(NEW_PATH));
    await expect(nameField(page)).toHaveValue("");
    await expect(fileRows(page)).toHaveCount(0);
  });

  test("資料集和任務一起建立: the overview has the total the platform counted", async ({
    page,
  }) => {
    await arrive(page, "帶資料集建立旅程");
    await reachStartup(page, recordsUpload(10), false, "帶資料集的任務");
    await reachGuidelines(page, "1");

    await action(page, "建立任務").click();

    await expect(toast(page)).toContainText(CREATED);
    await expect(page).toHaveURL(/\/task-management\/task-detail\?task_id=[0-9a-f-]{36}$/);
    await expect(page.getByTestId("overview-split-summary")).toHaveText("總筆數 10 筆");
    await expect(page.getByTestId("overview-metrics").locator("strong")).toHaveText([
      "—",
      "—",
      "0 / 10",
      "10",
    ]);
    const publish = page.getByTestId("next-step-card").getByRole("button", {
      name: "新增試標回合 R1",
    });
    await expect(publish).toBeDisabled();
    await expect(publish).not.toHaveAccessibleDescription(/資料集/);
  });

  test("[03-02-S210] 建立成功後暫存清掉: New Task again is blank and the browser tab holds no save", async ({
    page,
  }) => {
    await arrive(page, "建立後清掉旅程");
    await reachStartup(page, recordsUpload(10));
    await reachGuidelines(page, "1");
    await saveHolds(page, "guide.pdf");
    expect(await savedRecords(page)).toBeGreaterThan(0);

    await action(page, "建立任務").click();
    await expect(toast(page)).toContainText(CREATED);
    await openList(page);
    await page.getByRole("tabpanel").getByRole("link", { name: "新增任務" }).click();

    await expect(nameField(page)).toHaveValue("");
    await expect(fileRows(page)).toHaveCount(0);
    await expect.poll(() => savedRecords(page)).toBe(0);
    expect(await page.evaluate((key) => window.sessionStorage.getItem(key), TAB_ID_KEY)).toBeNull();
  });

  test("紀錄的值只在來源檔裡, and nothing is sent before Create task", async ({ page }) => {
    // Playwright does not expose a multipart body with files, so the page's own fetch records the parts.
    await page.addInitScript(() => {
      const parts: string[] = [];
      Reflect.set(window, "__createParts", parts);
      const original = window.fetch.bind(window);
      Object.defineProperty(window, "fetch", {
        configurable: true,
        value: async (input: RequestInfo | URL, init?: RequestInit) => {
          const body = init?.body;
          if (body instanceof FormData) {
            for (const [name, value] of body.entries()) {
              if (name === "datasetFiles") parts.push(`${name}=${(value as File).name}`);
              else parts.push(`${name}=${typeof value === "string" ? value : await value.text()}`);
            }
          }
          return original(input, init);
        },
      });
    });
    const sent = createRequests(page);
    const api: Request[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/")) api.push(request);
    });
    await arrive(page, "請求內容旅程");
    await reachStartup(page, recordsUpload(10, { gold_label: "GOLD-CANARY-5521" }));
    await reachGuidelines(page, "1");
    for (const request of api) expect(request.postData() ?? "").not.toContain("GOLD-CANARY-5521");
    expect(sent).toHaveLength(0);

    await action(page, "建立任務").click();
    await expect(toast(page)).toContainText(CREATED);

    expect(sent).toHaveLength(1);
    const body = await page.evaluate(() => {
      const parts: unknown = Reflect.get(window, "__createParts");
      return Array.isArray(parts) ? parts.map(String).join("\n") : "";
    });
    expect(body).toContain("datasetFiles=");
    expect(body).toContain("payload=");
    expect(body).not.toContain("GOLD-CANARY-5521");
    expect(body).not.toContain("範例文字");
    expect(body).toContain('"gold_label":"unused"');
    expect(body).toContain('"datasetRecordCount":10');
  });

  test("附件被擋下的通知: each file kept out is on its own line", async ({ page }) => {
    await arrive(page, "附件擋下旅程");
    await reachStartup(page, recordsUpload(10));
    await count(page).fill("1");
    await action(page, "下一步").click();

    await attach(page, "提供給標記員", [
      { name: "notes.docx", mimeType: "application/octet-stream", buffer: Buffer.from("x") },
      { name: "cat.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") },
      { name: "x.exe", mimeType: "application/octet-stream", buffer: Buffer.from("x") },
    ]);

    const notice = toast(page);
    await expect(notice).toContainText("「notes.docx」不是支援的格式");
    const title = await notice.getByText(/「notes\.docx」/).boundingBox();
    const tops = await notice.locator("[data-slot='toast-description']").evaluate((element) => {
      const text = element.textContent ?? "";
      const node = element.firstChild;
      const top = (part: string) => {
        if (node === null) return -1;
        const range = document.createRange();
        const start = text.indexOf(part);
        range.setStart(node, start);
        range.setEnd(node, start + part.length);
        return range.getBoundingClientRect().y;
      };
      return [top("cat.gif"), top("x.exe")];
    });
    const [gif = -1, exe = -1] = tops;
    expect(title?.y ?? -1).toBeLessThan(gif);
    expect(exe).toBeGreaterThan(gif + 4);
    await expect(group(page, "提供給標記員").getByRole("list")).toHaveCount(0);
  });
});

test.describe("F5 與關閉瀏覽器分頁", () => {
  test("[03-02-S68] 重新整理後還原到原本那一步: the startup settings with its count, and step one filled again", async ({
    page,
    context,
  }) => {
    await arrive(page, "重新整理旅程");
    await reachStartup(page, recordsUpload(100));
    await count(page).fill("13");
    await saveHolds(page, '"samplingRaw":"13"');
    const asked = answerUnload(page);

    await page.reload();

    await expect(page.getByRole("heading", { level: 2, name: "啟動設定" })).toBeVisible();
    await expect(count(page)).toHaveValue("13");
    expect(asked.asked()).toBe(1);
    await action(page, "上一步").click();
    await action(page, "上一步").click();
    await action(page, "上一步").click();
    await expect(nameField(page)).toHaveValue("情感分類");
    await expect(page.getByText("4 / 100")).toBeVisible();
    await expect(page.getByRole("radio", { name: "單一標籤" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(fileRows(page)).toHaveCount(1);
    await expect(page.getByRole("table").first()).toContainText("text");

    // Another browser tab has its own tab id, so it starts blank.
    const other = await context.newPage();
    await other.setViewportSize(DESKTOP);
    await openNew(other);
    await expect(nameField(other)).toHaveValue("");
    await expect(fileRows(other)).toHaveCount(0);
  });

  test("標記說明的內容也還原: the guideline, guide.pdf and the step", async ({ page }) => {
    await arrive(page, "標記說明還原旅程");
    await reachStartup(page, recordsUpload(10));
    await reachGuidelines(page, "1");
    await saveHolds(page, "guide.pdf");
    answerUnload(page);

    await page.reload();

    await expect(page.getByRole("heading", { level: 2, name: "標記說明" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "標記說明內容" })).toHaveValue("先讀完整句");
    await expect(group(page, "提供給標記員").getByText("guide.pdf")).toBeVisible();
  });

  test("改過東西時按 F5 由瀏覽器先問; 沒改過時按 F5 不問", async ({ page }) => {
    await arrive(page, "F5 提示旅程");
    const asked = answerUnload(page);

    await page.reload();
    await expect(nameField(page)).toBeVisible();
    expect(asked.asked()).toBe(0);

    await nameField(page).fill("改過");
    await page.reload();
    await expect(nameField(page)).toBeVisible();
    expect(asked.asked()).toBe(1);
  });

  test("關閉瀏覽器分頁時由瀏覽器先問", async ({ page }) => {
    await arrive(page, "關分頁提示旅程");
    await nameField(page).fill("改過");
    const types: string[] = [];
    page.on("dialog", (dialog) => {
      types.push(dialog.type());
      void dialog.accept();
    });

    await page.close({ runBeforeUnload: true });

    await expect.poll(() => types).toEqual(["beforeunload"]);
  });
});

test.describe("#759 的離開與切換，從啟動設定與標記說明再走一次", () => {
  test("[03-02-S63] 再點新增任務切回既有頁籤 from the startup settings", async ({ page }) => {
    await arrive(page, "切回旅程");
    await reachStartup(page, recordsUpload(10));
    await mainNav(page).getByRole("link", { name: "儀表板" }).click();
    await mainNav(page).getByRole("link", { name: "任務管理" }).click();
    await expect(page).toHaveURL(pathIs(LIST_PATH));

    await page.getByRole("tabpanel").getByRole("link", { name: "新增任務" }).click();

    await expect(page.getByRole("heading", { level: 2, name: "啟動設定" })).toBeVisible();
    await expect(tabBar(page).getByRole("tab", { name: "新增任務" })).toHaveCount(1);
  });

  test("[03-02-S64] 選繼續編輯就留在原處 on the guidelines", async ({ page }) => {
    await arrive(page, "繼續編輯旅程");
    await reachStartup(page, recordsUpload(10));
    await reachGuidelines(page, "1");

    await action(page, "取消").click();
    await page
      .getByRole("dialog", { name: LEAVE_TITLE })
      .getByRole("button", { name: "繼續編輯" })
      .click();

    await expect(page.getByRole("heading", { level: 2, name: "標記說明" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "標記說明內容" })).toHaveValue("先讀完整句");
  });

  test("[03-02-S66] 點側欄切頁籤不跳確認 from the startup settings", async ({ page }) => {
    await arrive(page, "側欄切換旅程");
    await reachStartup(page, recordsUpload(10));

    await mainNav(page).getByRole("link", { name: "儀表板" }).click();

    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(newTaskTab(page)).toHaveCount(1);
  });

  test("[03-02-S67] 關閉頁籤也會先確認 on the guidelines", async ({ page }) => {
    await arrive(page, "關頁籤旅程");
    await reachStartup(page, recordsUpload(10));
    await reachGuidelines(page, "1");

    await tabBar(page).getByRole("button", { name: "關閉 新增任務" }).click();

    await expect(page.getByRole("dialog", { name: LEAVE_TITLE })).toBeVisible();
  });

  test("[03-02-S69] 從別的地方進來就從空白開始, and leaving clears the reload save", async ({
    page,
  }) => {
    await arrive(page, "離開清掉旅程");
    await reachStartup(page, recordsUpload(10));
    await reachGuidelines(page, "1");
    await saveHolds(page, "guide.pdf");
    expect(await savedRecords(page)).toBeGreaterThan(0);

    await action(page, "取消").click();
    await page
      .getByRole("dialog", { name: LEAVE_TITLE })
      .getByRole("button", { name: "離開" })
      .click();
    await expect(page).toHaveURL(pathIs(LIST_PATH));
    await page.getByRole("tabpanel").getByRole("link", { name: "新增任務" }).click();

    await expect(nameField(page)).toHaveValue("");
    await expect(fileRows(page)).toHaveCount(0);
    await expect.poll(() => savedRecords(page)).toBe(0);
    expect(await page.evaluate((key) => window.sessionStorage.getItem(key), TAB_ID_KEY)).toBeNull();
  });

  test("登出後下一位看不到上一位的內容: this browser tab keeps nothing of the first person", async ({
    page,
  }) => {
    await arrive(page, "登出清掉旅程");
    await reachStartup(
      page,
      recordsUpload(10, { note: "PRIVATE-NOTE-4471" }),
      false,
      "上一位的任務",
    );
    await saveHolds(page, "上一位的任務");

    await page.getByRole("button", { name: "登出" }).click();
    await expect(page).toHaveURL(/\/account\/login/);

    await expect.poll(() => browserStorage(page)).not.toContain("上一位的任務");
    const stored = await browserStorage(page);
    expect(stored).not.toContain("PRIVATE-NOTE-4471");
    expect(stored).not.toContain("範例文字");
  });
});

test.describe("視窗、深色模式與減少動畫", () => {
  for (const viewport of [DESKTOP, PHONE]) {
    test(`[03-02-S213] ${String(viewport.width)}: the startup settings and the guidelines fit and their messages show`, async ({
      page,
    }) => {
      await arrive(page, `手機旅程${String(viewport.width)}`, viewport);
      await reachStartup(page, recordsUpload(10));

      await count(page).fill("0");
      await expect(page.getByTestId("sampling-error")).toBeVisible();
      await expect(page.getByTestId("sampling-error")).toBeInViewport();
      await expectNoSideScroll(page);
      await count(page).fill("1");
      await action(page, "下一步").click();
      await page.getByRole("textbox", { name: "審核說明內容" }).fill("字".repeat(10_001));
      await expect(page.getByTestId("guideline-text-error")).toBeVisible();
      await expect(action(page, "建立任務")).toBeDisabled();
      await expectNoSideScroll(page);
    });
  }

  test("[03-02-S211] 深色模式下五步都看得清楚: no text under WCAG AA contrast on any step", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("label-suite-theme", "dark");
    });
    await arrive(page, "深色模式旅程");
    await expect.poll(() => lowContrast(page)).toEqual([]);
    await reachStartup(page, recordsUpload(10));
    await expect.poll(() => lowContrast(page)).toEqual([]);
    await count(page).fill("1");
    await action(page, "下一步").click();
    await expect(page.getByRole("heading", { level: 2, name: "標記說明" })).toBeVisible();
    await expect.poll(() => lowContrast(page)).toEqual([]);
    await action(page, "上一步").click();
    await action(page, "上一步").click();
    await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeVisible();
    await expect.poll(() => lowContrast(page)).toEqual([]);
    await action(page, "上一步").click();
    await expect(page.getByRole("heading", { level: 2, name: "欄位分類" })).toBeVisible();
    await expect.poll(() => lowContrast(page)).toEqual([]);
  });

  test("[03-02-S212] 要求減少動畫時動畫降到最低: changing steps scrolls without smoothing", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(() => {
      const seen: string[] = [];
      Reflect.set(window, "__scrolls", seen);
      const original = window.scrollTo.bind(window);
      Object.defineProperty(window, "scrollTo", {
        configurable: true,
        value: (options?: ScrollToOptions | number, y?: number) => {
          if (typeof options === "object") seen.push(options.behavior ?? "auto");
          if (typeof options === "number") original(options, y ?? 0);
          else original(options);
        },
      });
    });
    await arrive(page, "減少動畫旅程");
    await reachStartup(page, recordsUpload(10));
    await count(page).fill("1");
    await action(page, "下一步").click();
    await expect(page.getByRole("heading", { level: 2, name: "標記說明" })).toBeVisible();

    const behaviours = await page.evaluate(() => {
      const seen: unknown = Reflect.get(window, "__scrolls");
      return Array.isArray(seen) ? seen.map(String) : [];
    });
    expect(behaviours.length).toBeGreaterThan(0);
    expect(behaviours).not.toContain("smooth");
  });
});
