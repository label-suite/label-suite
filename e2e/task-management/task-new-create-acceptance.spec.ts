/**
 * Acceptance journeys for New Task's steps three and four and for creating the
 * task (task-new-create acceptance; spec task-creation). They fill the gaps the
 * implementation's journeys leave at the browser level: step three's notice,
 * single field, prefill and blocking; step four's two independent groups and
 * per-file checks; the optional step four; what the page sends and how it
 * answers each failure the platform can return; the push to task details; and
 * what the browser holds and receives. Failure answers are stubbed with
 * `page.route` so no journey narrows the permission matrix the parallel
 * journeys rely on; the real 403 for a revoked cell is checked over HTTP in the
 * acceptance report. Every dataset and attachment is synthetic and built in
 * memory. Titles name most 03-02 acceptance IDs without brackets, since the
 * implementation's own tests are the tagged owners of those IDs and these
 * journeys are the acceptance evidence beside them; S189 to S192 keep their
 * brackets, because no other layer creates the task from the page with step
 * four left (partly) empty.
 */
import type { ConsoleMessage, Locator, Page, Request, Route } from "@playwright/test";

import type { TestAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { pathIs, signIn } from "../shared/fixtures/roles.ts";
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
  NEW_BLOCKED_TITLE,
  action,
  banner,
  nameField,
  newTaskTab,
  openNew,
  upload,
} from "../shared/task-new-page.ts";
import { createTask } from "../shared/tasks.ts";

test.describe.configure({ timeout: 120_000 });

const PDF = Buffer.from("%PDF-1.4\n% synthetic guideline\n");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const MD = Buffer.from("# 說明\n");
const CREATED = "任務建立成功，正在前往任務詳情…";
const FAILED = "任務沒有建立成功。已填的內容都還在，請再按一次「建立任務」。";
const CONFLICT =
  "這次建立已經用不同的內容送出過，所以沒有建立新任務。上一次可能已經建立了任務，請先到任務列表確認。";
const DENIED = "無權限建立任務";
const SWITCHED = "你已在其他分頁切換帳號，這個任務沒有建立。請重新整理後用目前的帳號再試一次。";
const FORMAT_REASON =
  "不是支援的格式，沒有加入。附件只接受 PDF、圖片（PNG、JPG、JPEG、WebP）或 Markdown。";
const CREATE_PATH = "/api/v1/tasks";

type Group = "提供給標記員" | "提供給審核員";
type Attachment = { name: string; mimeType: string; buffer: Buffer };

/** Signs `who` in at `viewport` and opens New Task. */
async function arrive(page: Page, who: TestAccount, viewport = DESKTOP): Promise<void> {
  await page.setViewportSize(viewport);
  await signIn(page, who);
  await openNew(page);
}

/** Step one with `file`, 分類 › 單一標籤 (and 生成 › 自由文字), 單一項目; then on to step three. */
async function reachStepThree(
  page: Page,
  file: UploadPayload = recordsUpload(100),
  generation = false,
  taskName = "驗收任務",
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
  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeVisible();
  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "啟動設定" })).toBeVisible();
}

/** From step three with a passing count to step four. */
async function toStepFour(page: Page, samples = "1"): Promise<void> {
  await count(page).fill(samples);
  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "標記說明" })).toBeVisible();
}

function count(page: Page): Locator {
  return page.getByRole("spinbutton", { name: "每回合抽樣筆數" });
}

function card(page: Page, title: string): Locator {
  return page.locator("[data-slot='card']").filter({
    has: page.getByRole("heading", { level: 2, name: title }),
  });
}

function group(page: Page, name: Group): Locator {
  return page.getByRole("region", { name });
}

async function attach(page: Page, name: Group, files: Attachment[]): Promise<void> {
  await group(page, name).locator('input[type="file"]').setInputFiles(files);
}

function rowsOf(page: Page, name: Group): Locator {
  return group(page, name).getByRole("listitem");
}

function createError(page: Page): Locator {
  return page.getByTestId("create-task-error");
}

/** Every create request the page sends. */
function createRequests(page: Page): Request[] {
  const sent: Request[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === CREATE_PATH) {
      sent.push(request);
    }
  });
  return sent;
}

/** An error envelope as the platform sends it. */
function errorBody(code: string, errors: unknown = null): string {
  return JSON.stringify({
    success: false,
    code,
    message: "stub",
    data: null,
    timestamp: "2026-12-16T08:00:00.000Z",
    traceId: "0e1f2a3b-4c5d-4e6f-8a7b-8c9d0e1f2a3b",
    errors,
  });
}

/** Answers the next create requests with `answers`, in order, then lets them through. */
async function answerCreate(
  page: Page,
  answers: { status: number; code: string; errors?: unknown }[],
): Promise<void> {
  const queue = [...answers];
  await page.route(`**${CREATE_PATH}`, async (route: Route) => {
    if (route.request().method() !== "POST") {
      await route.fallback();
      return;
    }
    const next = queue.shift();
    if (next === undefined) {
      await route.fallback();
      return;
    }
    await route.fulfill({
      status: next.status,
      contentType: "application/json",
      body: errorBody(next.code, next.errors ?? null),
    });
  });
}

/** Records every `history.pushState` URL the page makes. */
async function recordPushes(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const pushes: string[] = [];
    Reflect.set(window, "__pushes", pushes);
    const original = window.history.pushState.bind(window.history);
    window.history.pushState = (data: unknown, unused: string, url?: string | URL | null) => {
      if (url !== undefined && url !== null) pushes.push(String(url));
      original(data, unused, url);
    };
  });
}

async function pushes(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const seen: unknown = Reflect.get(window, "__pushes");
    return Array.isArray(seen) ? seen.map(String) : [];
  });
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test.describe("第三步", () => {
  test("03-02-S175 03-02-S186 03-02-S187 03-02-S176 提示在最前、只有一個筆數欄位、資料隔離開著、只選分類預填 12", async ({
    page,
  }) => {
    await arrive(page, member("第三步驗收"));
    await reachStepThree(page);

    const step = card(page, "啟動設定");
    const notice = step.getByRole("note");
    await expect(notice).toHaveText("完成任務建立後，再邀請標記員與審核員加入任務。");
    const headingBox = await step.getByRole("heading", { level: 2 }).boundingBox();
    const noticeBox = await notice.boundingBox();
    const sectionBox = await step
      .getByRole("heading", { level: 3, name: "抽樣設定" })
      .boundingBox();
    expect(noticeBox?.y ?? 0).toBeGreaterThan(headingBox?.y ?? 0);
    expect(noticeBox?.y ?? 0).toBeLessThan(sectionBox?.y ?? 0);

    await expect(step.getByRole("spinbutton")).toHaveCount(1);
    await expect(count(page)).toHaveValue("12");
    await expect(step.getByRole("progressbar")).toHaveCount(0);
    await expect(step).not.toContainText("%");
    await expect(step).not.toContainText("試標筆數");
    await expect(step).not.toContainText("總筆數");

    const isolation = page.getByRole("switch", { name: "資料隔離" });
    await expect(isolation).toBeChecked();
    await expect(step).toContainText("預設啟用，避免試標與正式標記資料混用");
    await isolation.click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(isolation).not.toBeChecked();
  });

  test("說明泡泡寫出範圍: focusing ? shows 1 到 99 of 100 and Esc closes it", async ({ page }) => {
    await arrive(page, member("說明泡泡驗收"));
    await reachStepThree(page);

    const help = page.getByRole("button", { name: "抽樣筆數規則" });
    await count(page).focus();
    await page.keyboard.press("Shift+Tab");
    await expect(help).toBeFocused();
    const bubble = page.getByRole("tooltip");
    await expect(bubble).toHaveText(
      "每回合抽樣筆數要是 1 到 99 之間的整數（資料集共 100 筆，試標只抽其中一部分）。",
    );
    await page.keyboard.press("Escape");
    await expect(bubble).toHaveCount(0);
  });

  test("03-02-S178 03-02-S185 筆數沒過時下一步不能點, the reason under the field and in the header, then cleared", async ({
    page,
  }) => {
    await arrive(page, member("筆數擋下驗收"));
    await reachStepThree(page);
    const next = action(page, "下一步");
    const below = page.getByTestId("sampling-error");

    const cases: [string, string][] = [
      ["0", "每回合抽樣筆數至少要 1 筆。"],
      ["-2", "每回合抽樣筆數至少要 1 筆。"],
      ["100", "每回合抽樣筆數要小於資料集總筆數 100 筆，請改成 99 筆以下。"],
      ["", "請輸入每回合抽樣筆數（整數）。"],
      ["2.5", "請輸入每回合抽樣筆數（整數）。"],
    ];
    for (const [typed, message] of cases) {
      await count(page).fill(typed);
      await expect(next).toBeDisabled();
      await expect(below).toHaveText(message);
      await expect(banner(page)).toHaveText(message);
      await expect(count(page)).toHaveAttribute("aria-invalid", "true");
      await expect(count(page)).toHaveValue(typed);
    }

    await count(page).fill("0");
    await next.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 2, name: "啟動設定" })).toBeVisible();

    await count(page).fill("10");
    await expect(below).toBeHidden();
    await expect(banner(page)).toHaveText("");
    await expect(count(page)).not.toHaveAttribute("aria-invalid", "true");
    await expect(next).toBeEnabled();
  });

  test("03-02-S177 多個大分類取最高比例 and 沒手改過時依新的資料重算 to 36", async ({ page }) => {
    await arrive(page, member("重算驗收"));
    await reachStepThree(page, recordsUpload(100), true);
    await expect(count(page)).toHaveValue("18");

    await action(page, "上一步").click();
    await action(page, "上一步").click();
    await page.getByTestId("dataset-file-row").getByRole("button", { name: /移除/ }).click();
    await upload(page, recordsUpload(200));
    await action(page, "下一步").click();
    await action(page, "下一步").click();

    await expect(count(page)).toHaveValue("36");
  });
});

test.describe("第四步", () => {
  test("03-02-S193 03-02-S194 兩組附件清單彼此獨立；逐檔移除後焦點落在下一個移除鈕；類型標記", async ({
    page,
  }) => {
    await arrive(page, member("附件清單驗收"));
    await reachStepThree(page, recordsUpload(10));
    await toStepFour(page);

    await expect(rowsOf(page, "提供給標記員")).toHaveCount(0);
    await expect(rowsOf(page, "提供給審核員")).toHaveCount(0);
    await attach(page, "提供給標記員", [
      { name: "a.pdf", mimeType: "application/pdf", buffer: PDF },
      { name: "b.png", mimeType: "image/png", buffer: PNG },
      { name: "c.md", mimeType: "text/markdown", buffer: MD },
    ]);
    await expect(rowsOf(page, "提供給標記員")).toHaveCount(3);
    await expect(rowsOf(page, "提供給審核員")).toHaveCount(0);
    await expect(group(page, "提供給標記員").getByTestId("guideline-file-kind")).toHaveText([
      "PDF",
      "圖片",
      "Markdown",
    ]);

    await page.getByRole("button", { name: "移除「b.png」" }).click();

    await expect(rowsOf(page, "提供給標記員")).toHaveCount(2);
    await expect(rowsOf(page, "提供給標記員").nth(0)).toContainText("a.pdf");
    await expect(rowsOf(page, "提供給標記員").nth(1)).toContainText("c.md");
    await expect(page.getByRole("button", { name: "移除「c.md」" })).toBeFocused();
  });

  test("03-02-S195 03-02-S196 不支援的格式被擋下: the good ones join, one notice names each file kept out", async ({
    page,
  }) => {
    await arrive(page, member("附件格式驗收"));
    await reachStepThree(page, recordsUpload(10));
    await toStepFour(page);

    await attach(page, "提供給標記員", [
      { name: "a.pdf", mimeType: "application/pdf", buffer: PDF },
      { name: "notes.docx", mimeType: "application/octet-stream", buffer: Buffer.from("x") },
      { name: "d.md", mimeType: "text/markdown", buffer: MD },
    ]);
    await expect(rowsOf(page, "提供給標記員")).toHaveCount(2);
    const notice = toast(page);
    await expect(notice).toHaveCount(1);
    await expect(notice).toContainText(`「notes.docx」${FORMAT_REASON}`);
    await expect(notice.getByRole("button", { name: /關閉/ })).toBeVisible();
    await notice.getByRole("button", { name: /關閉/ }).click();
    await expect(notice).toHaveCount(0);

    await attach(page, "提供給審核員", [
      { name: "cat.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") },
    ]);
    await expect(toast(page)).toContainText(`「cat.gif」${FORMAT_REASON}`);
    await expect(rowsOf(page, "提供給審核員")).toHaveCount(0);
  });

  test("03-02-S197 03-02-S198 強制顯示預設關閉; the last button reads 建立任務, no arrow, and can be pressed", async ({
    page,
  }) => {
    await arrive(page, member("第四步操作列驗收"));
    await reachStepThree(page, recordsUpload(10));
    await toStepFour(page);

    const step = card(page, "標記說明");
    await expect(step.getByRole("note")).toHaveText("此步驟為選填。不上傳說明，仍可完成任務建立。");
    await expect(page.getByRole("switch", { name: "開始標記前強制顯示" })).not.toBeChecked();
    await expect(step).toContainText("啟用後，標記員進入作業前必須先閱讀說明");
    await expect(action(page, "下一步")).toHaveCount(0);
    await expect(action(page, "建立任務")).toBeEnabled();
    await expect(action(page, "建立任務").locator("svg")).toHaveCount(0);
    const annotatorBox = await group(page, "提供給標記員").boundingBox();
    const reviewerBox = await group(page, "提供給審核員").boundingBox();
    expect(reviewerBox?.y ?? 0).toBeGreaterThan(
      (annotatorBox?.y ?? 0) + (annotatorBox?.height ?? 0) - 1,
    );
  });

  const optional: { title: string; fill: (page: Page) => Promise<void> }[] = [
    { title: "[03-02-S189] 第四步整步可以空著", fill: async () => undefined },
    {
      title: "[03-02-S190] 只填標記員說明也可以",
      fill: async (page) => {
        await page.getByRole("textbox", { name: "標記說明內容" }).fill("先讀完整句");
      },
    },
    {
      title: "[03-02-S191] 只填審核員說明也可以",
      fill: async (page) => {
        await page.getByRole("textbox", { name: "審核說明內容" }).fill("看理由");
      },
    },
    {
      title: "[03-02-S192] 只上傳檔案不填說明也可以",
      fill: async (page) => {
        await attach(page, "提供給標記員", [
          { name: "guide.pdf", mimeType: "application/pdf", buffer: PDF },
        ]);
        await expect(rowsOf(page, "提供給標記員")).toHaveCount(1);
      },
    },
  ];
  for (const [index, variant] of optional.entries()) {
    test(`${variant.title}: created, and 03-02-S204 the list shows it as 草稿`, async ({
      page,
    }) => {
      const taskName = `選填驗收 ${String(index + 1)}`;
      await arrive(page, member(`選填驗收${String(index)}`));
      await reachStepThree(page, recordsUpload(10), false, taskName);
      await toStepFour(page);
      await variant.fill(page);

      await action(page, "建立任務").click();

      await expect(toast(page)).toContainText(CREATED);
      await openList(page);
      await expect(rowOf(page, taskName)).toContainText("草稿");
    });
  }
});

test.describe("建立任務的請求與結果", () => {
  test("03-02-S205 建立中不能重複點 and 送出中切走時成功之後回來才前往 (03-02-S203 push to task details)", async ({
    page,
  }) => {
    await recordPushes(page);
    const sent = createRequests(page);
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(`**${CREATE_PATH}`, async (route) => {
      if (route.request().method() !== "POST") {
        await route.fallback();
        return;
      }
      await held;
      await route.fallback();
    });
    await arrive(page, member("送出中驗收"));
    await reachStepThree(page, recordsUpload(10));
    await toStepFour(page);
    await page.getByRole("textbox", { name: "標記說明內容" }).fill("送出前的說明");

    await action(page, "建立任務").click();
    const busy = page.getByRole("button", { name: "建立中…" });
    await expect(busy).toBeVisible();
    await expect(busy).toHaveAttribute("aria-busy", "true");
    await busy.click({ force: true });
    await busy.focus();
    await page.keyboard.press("Enter");
    await expect(action(page, "上一步")).toHaveAttribute("aria-disabled", "true");
    await expect(action(page, "取消")).toHaveAttribute("aria-disabled", "true");
    await action(page, "上一步").click({ force: true });
    await action(page, "取消").click({ force: true });
    await expect(page.getByRole("heading", { level: 2, name: "標記說明" })).toBeVisible();
    await expect(page.getByRole("dialog", { name: LEAVE_TITLE })).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: "標記說明內容" })).not.toBeEditable();
    await expect(page.getByRole("textbox", { name: "審核說明內容" })).not.toBeEditable();
    expect(sent).toHaveLength(1);

    await mainNav(page).getByRole("link", { name: "儀表板" }).click();
    await newTaskTab(page).click();
    await expect(page.getByRole("button", { name: "建立中…" })).toBeVisible();
    await mainNav(page).getByRole("link", { name: "儀表板" }).click();
    const before = await page.evaluate(() => window.history.length);
    const answer = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" && new URL(response.url()).pathname === CREATE_PATH,
    );
    release();
    const created = (await (await answer).json()) as { data: { taskId: string } };
    const detail = `/task-management/task-detail?task_id=${created.data.taskId}`;

    await expect(toast(page)).toContainText(CREATED);
    await expect(page).toHaveURL(pathIs("/dashboard/dashboard"));
    expect(await pushes(page)).not.toContain(detail);

    await newTaskTab(page).click();
    await expect.poll(() => pushes(page)).toContain(detail);
    expect(await page.evaluate(() => window.history.length)).toBeGreaterThan(before);
    await expect(newTaskTab(page)).toHaveCount(0);
    expect(sent).toHaveLength(1);
  });

  test("03-02-S207 建立失敗後留在第四步; the same key again; 409 then a new key; 403 and the switched account stay on step four", async ({
    page,
  }) => {
    const who = member("建立失敗驗收");
    const sent = createRequests(page);
    await answerCreate(page, [
      { status: 500, code: "INTERNAL_ERROR" },
      { status: 409, code: "TASK_CREATE_CONFLICT" },
      { status: 403, code: "PERMISSION_DENIED" },
      { status: 403, code: "TASK_CREATE_ACCOUNT_MISMATCH" },
      {
        status: 400,
        code: "TASK_CREATE_INVALID",
        errors: [
          {
            location: "body",
            field: "payload.samplingValue",
            code: "out_of_range",
            message: "x",
          },
        ],
      },
      { status: 413, code: "TASK_CREATE_REQUEST_TOO_LARGE" },
      { status: 422, code: "VALIDATION_FAILED" },
      { status: 403, code: "CSRF_FAILED" },
    ]);
    await arrive(page, who);
    await reachStepThree(page, recordsUpload(10));
    await toStepFour(page);
    await page.getByRole("textbox", { name: "標記說明內容" }).fill("失敗也要留著");
    await attach(page, "提供給標記員", [
      { name: "guide.pdf", mimeType: "application/pdf", buffer: PDF },
    ]);
    const create = action(page, "建立任務");
    const expected: [string, string][] = [
      ["500", FAILED],
      ["409", CONFLICT],
      ["403 PERMISSION_DENIED", DENIED],
      ["403 TASK_CREATE_ACCOUNT_MISMATCH", SWITCHED],
      ["400 out_of_range", FAILED],
      ["413", FAILED],
      ["422", FAILED],
      ["403 CSRF_FAILED", FAILED],
    ];
    for (const [answer, message] of expected) {
      await create.click();
      await expect(createError(page), answer).toHaveText(message);
      await expect(createError(page)).toHaveAttribute("role", "alert");
      await expect(createError(page)).toBeFocused();
      await expect(page.getByRole("heading", { level: 2, name: "標記說明" })).toBeVisible();
      await expect(page.getByRole("textbox", { name: "標記說明內容" })).toHaveValue("失敗也要留著");
      await expect(rowsOf(page, "提供給標記員")).toHaveCount(1);
      await expect(create).toBeEnabled();
      await expect(page.getByText(NEW_BLOCKED_TITLE)).toHaveCount(0);
      const errorBox = await createError(page).boundingBox();
      const barBox = await create.boundingBox();
      expect(errorBox?.y ?? 0).toBeLessThan(barBox?.y ?? 0);
    }

    expect(sent).toHaveLength(expected.length);
    const keys = await Promise.all(sent.map((request) => request.headerValue("idempotency-key")));
    const accounts = await Promise.all(
      sent.map((request) => request.headerValue("x-expected-account-id")),
    );
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
    expect(accounts.every((value) => value === who.id)).toBe(true);
    for (const request of sent) {
      expect(await request.headerValue("content-type")).toContain("multipart/form-data");
      expect(await request.headerValue("cookie")).toContain("__Host-ls_at=");
      expect(await request.headerValue("x-csrf-token")).toBeTruthy();
    }

    // The ninth press goes through: the description goes first, then the task is created.
    await create.click();
    await expect(createError(page)).toHaveCount(0);
    await expect(toast(page)).toContainText(CREATED);
    await openList(page);
    await expect(rowOf(page, "驗收任務")).toHaveCount(1);
  });

  test("平台端的設定重驗沒過時說明是哪一個面板: 2. 多標籤 when outputs.1 is refused", async ({
    page,
  }) => {
    await answerCreate(page, [
      {
        status: 400,
        code: "TASK_CREATE_INVALID",
        errors: [
          {
            location: "body",
            field: "payload.config.outputs.1.config.label_options.0.color",
            code: "branch_color",
            message: "x",
          },
        ],
      },
    ]);
    await arrive(page, member("面板說明驗收"));
    await nameField(page).fill("面板說明");
    await upload(page, recordsUpload(10));
    await page.getByRole("checkbox", { name: "序列" }).click();
    await page.getByRole("checkbox", { name: "序列標註" }).click();
    await page.getByRole("checkbox", { name: "分類" }).click();
    await page.getByRole("radio", { name: "多標籤" }).click();
    await page.getByRole("radio", { name: "單一項目" }).click();
    await action(page, "下一步").click();
    await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeVisible();
    await action(page, "下一步").click();
    await toStepFour(page);

    await action(page, "建立任務").click();

    await expect(createError(page)).toContainText(/^第二步的設定沒有通過檢查：2\. 多標籤：/);
    await expect(createError(page)).toContainText(/請按「上一步」回去修正。$/);
  });
});

test.describe("畫面的請求與瀏覽器裡的資料", () => {
  test("走到第四步按建立任務之前都不送出: then one options read, one create with cookies, no failed request, no console error, no token in storage", async ({
    page,
  }) => {
    const failed: string[] = [];
    const errors: string[] = [];
    const api: Request[] = [];
    // React's development StrictMode mounts twice and aborts the first GET, the same
    // allowance the account journeys make; every other failure counts.
    page.on("requestfailed", (request) => {
      const failure = request.failure()?.errorText ?? "";
      if (request.method() === "GET" && failure.includes("ERR_ABORTED")) return;
      failed.push(`${request.method()} ${request.url()} ${failure}`);
    });
    page.on("console", (message: ConsoleMessage) => {
      const where = message.location().url;
      // Before sign-in the shell asks for the session and is told 401, as it should be.
      if (where.endsWith("/current-session") || where.endsWith("/session-refreshes")) return;
      if (message.type() === "error") errors.push(`${message.text()} @ ${where}`);
    });
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/")) api.push(request);
    });
    await arrive(page, member("請求驗收"));
    const afterArrival = api.length;
    await reachStepThree(page, recordsUpload(10, { gold_label: "GOLD-CANARY-5521" }));
    // 走到第四步按建立任務之前都不送出: count and isolation, both texts, two
    // attachments and the forced display, then back to step three and on again.
    await page.getByRole("switch", { name: "資料隔離" }).click();
    await toStepFour(page, "3");
    await page.getByRole("textbox", { name: "標記說明內容" }).fill("標記員說明");
    await page.getByRole("textbox", { name: "審核說明內容" }).fill("審核員說明");
    await attach(page, "提供給標記員", [
      { name: "guide.pdf", mimeType: "application/pdf", buffer: PDF },
    ]);
    await attach(page, "提供給審核員", [
      { name: "judge.md", mimeType: "text/markdown", buffer: MD },
    ]);
    await page.getByRole("switch", { name: "開始標記前強制顯示" }).click();
    await action(page, "上一步").click();
    await expect(count(page)).toHaveValue("3");
    await action(page, "下一步").click();
    await expect(page.getByRole("textbox", { name: "審核說明內容" })).toHaveValue("審核員說明");
    const beforeCreate = api.slice(afterArrival);
    expect(beforeCreate.map((request) => request.method())).not.toContain("POST");
    expect(beforeCreate.filter((request) => request.method() !== "GET")).toEqual([]);
    for (const request of beforeCreate) {
      expect(request.url()).not.toContain("GOLD-CANARY-5521");
    }

    await action(page, "建立任務").click();
    await expect(toast(page)).toContainText(CREATED);

    const answered = await Promise.all(
      api.map(async (request) => ((await request.response()) === null ? null : request)),
    );
    const onPage = answered.filter((request): request is Request => request !== null);
    const options = onPage.filter(
      (request) => new URL(request.url()).pathname === "/api/v1/task-creation-options",
    );
    const creates = onPage.filter(
      (request) => request.method() === "POST" && new URL(request.url()).pathname === CREATE_PATH,
    );
    expect(options).toHaveLength(1);
    expect(creates).toHaveLength(1);
    const create = creates[0];
    if (create === undefined) throw new Error("no create request");
    expect(await create.headerValue("cookie")).toContain("__Host-ls_at=");
    expect(await create.headerValue("idempotency-key")).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(new URL(create.url()).search).toBe("");
    expect(failed).toEqual([]);
    expect(errors).toEqual([]);

    const stored = await page.evaluate(() => ({
      local: JSON.stringify({ ...window.localStorage }),
      session: JSON.stringify({ ...window.sessionStorage }),
      cookie: document.cookie,
    }));
    for (const value of [stored.local, stored.session]) {
      expect(value).not.toContain("ls_at");
      expect(value).not.toContain("ls_rt");
      expect(value).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/);
    }
    expect(stored.cookie).not.toContain("ls_at");
    expect(stored.cookie).not.toContain("ls_rt");
  });

  test("Hard Rule 6: an annotator elsewhere opens the list and New Task and creates; nothing carries the reviewers' guideline", async ({
    page,
  }) => {
    const creator = member("答案隔離建立者");
    const annotator = member("答案隔離標記員");
    const host = createTask({
      creator,
      name: "答案隔離宿主",
      reviewerGuideline: "REVIEW-CANARY-8812",
      members: [
        { account: creator, role: "project_leader" },
        { account: annotator, role: "annotator" },
      ],
    });
    const reads: Promise<string>[] = [];
    page.on("response", (response) => {
      const type = response.headers()["content-type"] ?? "";
      if (type.includes("json") || type.includes("javascript") || type.includes("html")) {
        // A redirect has no body to read; it counts as empty.
        reads.push(response.text().catch(() => ""));
      }
    });
    await page.setViewportSize(DESKTOP);
    await signIn(page, annotator);
    await openList(page);
    await expect(rowOf(page, "答案隔離宿主")).toBeVisible();
    await openNew(page);
    await reachStepThree(page, recordsUpload(10), false, "標記員自己的任務");
    await toStepFour(page);
    const answer = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" && new URL(response.url()).pathname === CREATE_PATH,
    );
    await action(page, "建立任務").click();
    const created = (await (await answer).json()) as { data: Record<string, unknown> };
    await expect(toast(page)).toContainText(CREATED);

    // The old form carries no dataset, so the platform has no total to report.
    expect(Object.keys(created.data).sort()).toEqual(["datasetRecordCount", "taskId"]);
    expect(created.data.datasetRecordCount).toBeNull();
    expect(created.data.taskId).not.toBe(host.id);
    expect(reads.length).toBeGreaterThan(4);
    const everything = (await Promise.all(reads)).join("\n");
    expect(everything).not.toContain("REVIEW-CANARY-8812");
    const stored = await page.evaluate(() =>
      JSON.stringify({ ...window.localStorage, ...window.sessionStorage }),
    );
    expect(stored).not.toContain("REVIEW-CANARY-8812");
  });
});

test.describe("手機", () => {
  test("03-02-S213 390: four steps, attachments and Create task; no side scroll on any step", async ({
    page,
  }) => {
    await arrive(page, member("手機建立驗收"), PHONE);
    await nameField(page).fill("手機建立");
    await upload(page, recordsUpload(10));
    await page.getByRole("checkbox", { name: "分類" }).click();
    await page.getByRole("radio", { name: "單一標籤" }).click();
    await page.getByRole("radio", { name: "單一項目" }).click();
    await expectNoSideScroll(page);
    await action(page, "下一步").click();
    await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeVisible();
    await expectNoSideScroll(page);
    await action(page, "下一步").click();
    await expect(page.getByRole("heading", { level: 2, name: "啟動設定" })).toBeVisible();
    await page.getByRole("switch", { name: "資料隔離" }).click();
    await count(page).fill("0");
    await expect(page.getByTestId("sampling-error")).toBeInViewport();
    await expectNoSideScroll(page);
    await toStepFour(page);
    await attach(page, "提供給標記員", [
      {
        name: "a-very-long-guideline-file-name-for-a-phone-screen.pdf",
        mimeType: "application/pdf",
        buffer: PDF,
      },
    ]);
    const row = rowsOf(page, "提供給標記員").first();
    await expect(row).toBeVisible();
    const remove = row.getByRole("button", { name: /移除/ });
    const rowBox = await row.boundingBox();
    const removeBox = await remove.boundingBox();
    expect((removeBox?.x ?? 0) + (removeBox?.width ?? 0)).toBeLessThanOrEqual(
      (rowBox?.x ?? 0) + (rowBox?.width ?? 0) + 1,
    );
    await expectNoSideScroll(page);
    await action(page, "建立任務").scrollIntoViewIfNeeded();
    await expect(action(page, "建立任務")).toBeInViewport({ ratio: 1 });

    await action(page, "建立任務").click();

    await expect(toast(page)).toContainText(CREATED);
    await openList(page);
    await expect(rowOf(page, "手機建立")).toHaveCount(1);
  });

  test("03-02-S213 390: cancel midway on step three goes back to the list", async ({ page }) => {
    await arrive(page, member("手機取消驗收"), PHONE);
    await reachStepThree(page, recordsUpload(10));
    await action(page, "取消").click();
    await page
      .getByRole("dialog", { name: LEAVE_TITLE })
      .getByRole("button", { name: "離開" })
      .click();
    await expect(page).toHaveURL(pathIs(LIST_PATH));
    await expect(tabBar(page).getByRole("tab", { name: "新增任務" })).toHaveCount(0);
  });
});
