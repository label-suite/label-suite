/**
 * Acceptance journeys for the role settings page (role-settings acceptance,
 * #729), against the real backend and Vite dev server. role-settings.spec.ts
 * owns the tagged journeys; this file adds what acceptance has to see in a
 * browser and the other layers cannot: the requests the page sends and the
 * session they carry, the four screen states, where the session lives, what a
 * platform member's browser receives, the layout of the actions, banners,
 * drawer and dialog at 1470 and 390, where this page's notices sit at 1470, 600
 * and 390, and that 06-01 and 07-02 keep the shell's default bottom-centre spot
 * (maintainer ruling 2026-12-09). Titles carry the Scenario number without the
 * bracketed tag, so the coverage map keeps the owners it has.
 *
 * Every journey signs in through the real sign-in page with an account it
 * created itself. The matrix is one row set for the whole deployment and other
 * files save it in parallel, so no journey here writes it: saves and conflicts
 * are answered in the browser with page.route, after the page has built and
 * sent the request.
 */
import type { ConsoleMessage, Locator, Page, Route } from "@playwright/test";

import { createAccount, type TestAccount } from "../shared/accounts.ts";
import { errorEnvelope, gate, okEnvelope } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, pathIs, signIn } from "../shared/fixtures/roles.ts";

test.describe.configure({ mode: "serial", timeout: 120_000 });

// route.fetch interceptors must finish before the page closes.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

const PAGE_PATH = "/admin/role-settings";
const MATRIX_API = "/api/v1/role-matrix";
const CHANGES_API = "/api/v1/role-matrix-changes";
const ACCESS_COOKIE = "__Host-ls_at";
/** The one task cell that starts off and is not fixed (06-02 §固定格不能改 第 7 條). */
const LEADER_REVIEW = "專案負責人 × 以 reviewer 模式執行審核";
const DESKTOP = { width: 1470, height: 900 };
const PHONE = { width: 390, height: 844 };
/** Words that would mean an answer or a test-set marker reached the browser. */
const ANSWER_WORDS = /ground_?truth|gold_?answer|test_?set|is_?test_?item|correct_?answer/i;

/** A system administrator for one journey. */
function createAdmin(): TestAccount {
  return createAccount({ name: "驗收管理員", role: "super_admin" });
}

/** The matrix table. */
function table(page: Page): Locator {
  return page.getByRole("table", { name: "角色權限矩陣" });
}

/** A toast carrying `text`. */
function toast(page: Page, text: string): Locator {
  return page.locator("[data-slot=toast]").filter({ hasText: text });
}

/** Collects JS errors, failed requests and console errors other than HTTP status lines. */
function watchFailures(page: Page): { failed: string[]; errors: string[] } {
  const failed: string[] = [];
  const errors: string[] = [];
  page.on("requestfailed", (request) => {
    const reason = request.failure()?.errorText ?? "";
    // StrictMode mounts every query twice in the dev server and cancels the
    // first fetch; a cancelled GET is not a failure.
    if (reason === "net::ERR_ABORTED" && request.method() === "GET") return;
    failed.push(`${request.method()} ${request.url()} ${reason}`);
  });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message: ConsoleMessage) => {
    if (message.type() !== "error") return;
    if (message.text().startsWith("Failed to load resource")) return;
    errors.push(message.text());
  });
  return { failed, errors };
}

/** One finished API request: method, path with query, the cookie and CSRF headers. */
interface FinishedCall {
  method: string;
  path: string;
  query: string;
  cookie: string;
  csrf: string;
  body: string | null;
}

/** Records every finished /api/v1/ request with the headers the browser really sent. */
function recordCalls(page: Page): FinishedCall[] {
  const calls: FinishedCall[] = [];
  page.on("requestfinished", (request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return;
    void request.allHeaders().then((headers) => {
      calls.push({
        method: request.method(),
        path: url.pathname,
        query: url.search,
        cookie: headers.cookie ?? "",
        csrf: headers["x-csrf-token"] ?? "",
        body: request.postData(),
      });
    });
  });
  return calls;
}

/** The box of a visible locator. */
async function boxOf(
  locator: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error(`no box for ${locator.toString()}`);
  return box;
}

test("網路與憑證：進頁、儲存與抽屜只打契約裡的端點，讀取都帶 cookie，儲存帶 CSRF 與 62 格", async ({
  page,
  context,
}) => {
  await page.setViewportSize(DESKTOP);
  const failures = watchFailures(page);
  await signIn(page, createAdmin());
  const calls = recordCalls(page);
  // The matrix is one row set for the whole deployment and other journeys save
  // it in parallel, so this journey answers its own save in the browser: the
  // request is still built and sent by the page, only the reply is local.
  // Real saves are covered by role-settings.spec.ts and the API acceptance.
  await page.route(`**${MATRIX_API}`, async (route) => {
    if (route.request().method() !== "PUT") {
      await route.continue();
      return;
    }
    const current = await route.fetch({ method: "GET" });
    const read = (await current.json()) as { data: unknown };
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: okEnvelope({ changed: true, matrix: read.data }),
    });
  });

  await page.goto(PAGE_PATH);
  await expect(table(page).getByRole("checkbox")).toHaveCount(62);
  await page.getByRole("button", { name: "編輯" }).click();
  await page.getByRole("checkbox", { name: LEADER_REVIEW }).check();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(toast(page, "角色權限設定已儲存")).toBeVisible();
  await page.getByRole("button", { name: "操作紀錄" }).click();
  // Wait for the first page to arrive before closing, or the read is cancelled.
  await expect(
    page
      .getByRole("dialog")
      .getByText(/權限更新|尚無操作紀錄/)
      .first(),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  await expect.poll(() => calls.filter((call) => call.path === CHANGES_API).length).toBe(1);
  const matrixCalls = calls.filter((call) => call.path === MATRIX_API || call.path === CHANGES_API);
  for (const call of matrixCalls) {
    expect(["GET", "PUT"]).toContain(call.method);
  }
  const reads = matrixCalls.filter((call) => call.method === "GET");
  for (const call of reads) {
    expect(call.cookie, `${call.method} ${call.path} carries the session`).toContain(ACCESS_COOKIE);
  }
  // Entering the page reads the matrix once; the changed save invalidates it once more.
  const matrixReads = reads.filter((call) => call.path === MATRIX_API);
  expect(matrixReads.length).toBeGreaterThanOrEqual(1);
  expect(matrixReads.length).toBeLessThanOrEqual(2);
  const firstPage = reads.filter((call) => call.path === CHANGES_API);
  expect(new URLSearchParams(firstPage[0]?.query).get("limit")).toBe("20");
  expect(new URLSearchParams(firstPage[0]?.query).get("offset") ?? "0").toBe("0");
  const saves = matrixCalls.filter((call) => call.method === "PUT");
  expect(saves).toHaveLength(1);
  for (const save of saves) {
    expect(save.csrf.length).toBeGreaterThan(0);
    const body: unknown = JSON.parse(save.body ?? "null");
    expect(body).toMatchObject({ version: expect.any(Number) });
    expect(Object.keys(body as object).sort()).toEqual(["cells", "version"]);
    expect((body as { cells: unknown[] }).cells).toHaveLength(62);
    expect((body as { cells: unknown[] }).cells).toContainEqual({
      roleKey: "project_leader",
      permissionKey: "annotation.review",
      allowed: true,
    });
  }

  // The session lives only in httpOnly cookies; nothing token-like in web storage.
  const access = (await context.cookies()).find((cookie) => cookie.name === ACCESS_COOKIE);
  expect(access?.httpOnly).toBe(true);
  const stored = await page.evaluate(() => ({
    cookie: document.cookie,
    local: JSON.stringify({ ...window.localStorage }),
    session: JSON.stringify({ ...window.sessionStorage }),
  }));
  expect(stored.cookie).not.toContain(ACCESS_COOKIE);
  expect(`${stored.local}${stored.session}`).not.toContain(access?.value ?? "no-cookie");
  expect(`${stored.local}${stored.session}`).not.toMatch(/token|jwt|bearer/i);

  expect(failures.failed).toEqual([]);
  expect(failures.errors).toEqual([]);
});

test("四種狀態之一：載入中畫骨架、aria-busy、編輯停用，讀到後換成表格", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, createAdmin());
  const held = gate();
  await page.route(`**${MATRIX_API}`, async (route) => {
    if (route.request().method() === "GET") await held.opened;
    await route.continue();
  });

  await page.goto(PAGE_PATH);

  await expect(page.locator("[aria-busy=true]").first()).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "角色設定" })).toBeVisible();
  await expect(page.getByRole("button", { name: "編輯" })).toBeDisabled();
  await expect(table(page)).toHaveCount(0);
  held.open();
  await expect(table(page).getByRole("checkbox")).toHaveCount(62);
  await expect(page.getByRole("button", { name: "編輯" })).toBeEnabled();
});

test("四種狀態之二：S65 讀不到時是讀不到橫幅加追蹤碼，沒有通知，操作紀錄仍可開", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, createAdmin());
  await page.route(`**${MATRIX_API}`, (route) =>
    route.fulfill({
      status: 500,
      contentType: "application/json",
      body: errorEnvelope("INTERNAL_ERROR").replace("e2e-stub", "trace-av729-first"),
    }),
  );

  await page.goto(PAGE_PATH);

  const banner = page.getByRole("alert").filter({ hasText: "無法載入角色權限設定" });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(
    "這次沒有讀到設定，可能是網路或伺服器暫時有問題。已儲存的設定沒有受影響。",
  );
  await expect(banner).toContainText("trace-av729-first");
  await expect(page.locator("[data-slot=toast]")).toHaveCount(0);
  await expect(table(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "編輯" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "操作紀錄" })).toBeEnabled();
  // The retry button sits at the right end of the banner's row.
  const [frame, retry] = [
    await boxOf(banner),
    await boxOf(banner.getByRole("button", { name: "重試" })),
  ];
  expect(frame.x + frame.width - (retry.x + retry.width)).toBeLessThanOrEqual(32);
  expect(retry.x).toBeGreaterThan(frame.x + frame.width / 2);
});

test("四種狀態之三：S62 抽屜沒有紀錄時只顯示尚無操作紀錄", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, createAdmin());
  await page.route(`**${CHANGES_API}**`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: okEnvelope({ items: [], total: 0, limit: 20, offset: 0 }),
    }),
  );
  await page.goto(PAGE_PATH);
  await expect(table(page)).toBeVisible();

  await page.getByRole("button", { name: "操作紀錄" }).click();

  const sheet = page.getByRole("dialog");
  await expect(sheet.getByText("尚無操作紀錄")).toBeVisible();
  await expect(sheet.getByText("權限更新")).toHaveCount(0);
});

test("四種狀態之四：讀矩陣回 403 而仍是系統管理員時，內容區換成無權限畫面，回儀表板可用", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, createAdmin());
  await page.route(`**${MATRIX_API}`, (route) =>
    route.fulfill({
      status: 403,
      contentType: "application/json",
      body: errorEnvelope("PERMISSION_DENIED"),
    }),
  );

  await page.goto(PAGE_PATH);

  const heading = page.getByRole("heading", { name: "無法開啟角色權限設定" });
  await expect(heading).toBeVisible();
  await expect(
    page.getByText("目前的權限設定讓你無法使用這一頁。請聯絡平台維運人員檢查權限設定。"),
  ).toBeVisible();
  await expect(page).toHaveURL(pathIs(PAGE_PATH));
  await expect(page.getByRole("heading", { level: 1, name: "角色設定" })).toBeVisible();
  await expect(page.getByRole("tablist", { name: "管理功能分頁" })).toBeVisible();
  await expect(page.getByRole("button", { name: "編輯" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "操作紀錄" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "重試" })).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.locator("[data-slot=toast]")).toHaveCount(0);
  await expect(heading).toBeFocused();

  await page.getByRole("link", { name: "回儀表板" }).click();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
});

test("受限角色：平台成員（含標記員）拿不到矩陣、看不到寫入控制項，瀏覽器收到的回應沒有答案", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  const bodies: string[] = [];
  let apiOrigin = "";
  page.on("response", async (response) => {
    const url = new URL(response.url());
    if (!url.pathname.startsWith("/api/v1/")) return;
    apiOrigin = url.origin;
    bodies.push(await response.text().catch(() => ""));
  });
  await signIn(page, createAccount({ name: "驗收標記員" }));

  await page.goto(PAGE_PATH);
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  await expect.poll(() => apiOrigin).not.toBe("");
  await expect(page.getByRole("button", { name: "編輯" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "角色設定" })).toHaveCount(0);
  const direct = await page.evaluate(async (apiBase) => {
    const results: { status: number; body: string }[] = [];
    for (const path of ["/api/v1/role-matrix", "/api/v1/role-matrix-changes?limit=100"]) {
      const response = await fetch(`${apiBase}${path}`, { credentials: "include" });
      results.push({ status: response.status, body: await response.text() });
    }
    return results;
  }, apiOrigin);

  for (const result of direct) {
    expect(result.status).toBe(403);
    expect(JSON.parse(result.body)).toMatchObject({ code: "PERMISSION_DENIED", data: null });
    expect(result.body).not.toContain("dataset.export");
  }
  for (const body of [...bodies, ...direct.map((result) => result.body)]) {
    expect(body).not.toMatch(ANSWER_WORDS);
  }
});

test("版面 1470：動作列靠右、編輯模式順序、未儲存橫幅在主標題之上、衝突橫幅的重新載入在最右", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, createAdmin());
  await page.goto(PAGE_PATH);
  await expect(table(page)).toBeVisible();

  const region = page.getByRole("region", { name: "角色權限矩陣" });
  const card = region.locator("xpath=..");
  const [edit, audit, frame] = [
    await boxOf(page.getByRole("button", { name: "編輯" })),
    await boxOf(page.getByRole("button", { name: "操作紀錄" })),
    await boxOf(card),
  ];
  expect(audit.x).toBeGreaterThan(edit.x);
  expect(Math.abs(frame.x + frame.width - (audit.x + audit.width))).toBeLessThanOrEqual(1);
  expect(Math.abs(audit.width - audit.height)).toBeLessThanOrEqual(1);
  expect((await page.getByRole("button", { name: "操作紀錄" }).innerText()).trim()).toBe("");
  await expect(region).toHaveAttribute("tabindex", "0");

  await page.getByRole("button", { name: "編輯" }).click();
  await expect
    .poll(async () => {
      const box = await boxOf(page.getByRole("button", { name: "操作紀錄" }));
      return Math.round(box.width - box.height);
    })
    .toBe(0);
  const order = await Promise.all(
    ["操作紀錄", "取消", "儲存"].map(
      async (name) => (await boxOf(page.getByRole("button", { name }))).x,
    ),
  );
  expect(order).toEqual([...order].sort((a, b) => a - b));
  await expect(page.getByRole("button", { name: "編輯" })).toHaveCount(0);

  // A click, not check(): a parallel journey may have that cell saved on, and
  // either way the click makes a change.
  await page.getByRole("checkbox", { name: LEADER_REVIEW }).click();
  const dirty = page.getByRole("alert").filter({ hasText: "有未儲存的變更" });
  await expect(dirty).toBeVisible();
  await expect(dirty.getByRole("button")).toHaveCount(0);
  const [banner, title] = [
    await boxOf(dirty),
    await boxOf(page.getByRole("heading", { level: 1, name: "角色設定" })),
  ];
  expect(banner.y + banner.height).toBeLessThanOrEqual(title.y);

  // Another administrator has saved first. The conflict reply is answered in
  // the browser so this journey writes nothing to the shared matrix; the real
  // conflict runs in role-settings.spec.ts [06-02-S51] and the API acceptance.
  await page.route(`**${MATRIX_API}`, async (route) => {
    if (route.request().method() !== "PUT") {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 409,
      contentType: "application/json",
      body: errorEnvelope("ADMIN_ROLE_MATRIX_CONFLICT", "版本衝突，請重新載入最新設定"),
    });
  });
  await page.getByRole("button", { name: "儲存" }).click();
  const conflict = page.getByRole("alert").filter({ hasText: "版本衝突：設定已被其他管理員修改" });
  await expect(conflict).toBeVisible();
  await expect(toast(page, "版本衝突，請重新載入最新設定")).toBeVisible();
  await expect(page.getByRole("button", { name: "儲存" })).toBeDisabled();
  await page.evaluate(() => window.scrollTo(0, 0));
  const [conflictBox, reload] = [
    await boxOf(conflict),
    await boxOf(conflict.getByRole("button", { name: "重新載入" })),
  ];
  expect(conflictBox.x + conflictBox.width - (reload.x + reload.width)).toBeLessThanOrEqual(32);
  expect(reload.x).toBeGreaterThan(conflictBox.x + conflictBox.width / 2);
  expect(conflictBox.y + conflictBox.height).toBeLessThanOrEqual(
    (await boxOf(page.getByRole("heading", { level: 1, name: "角色設定" }))).y,
  );
  await page.getByRole("button", { name: "重新載入" }).click();
  await expect(conflict).toHaveCount(0);
  await expect(page.getByRole("button", { name: "儲存" })).toBeEnabled();
});

/** Answers the page's next save with `status` and `body`, writing nothing to the shared matrix. */
async function answerSave(
  page: Page,
  status: number,
  body: (route: Route) => Promise<string>,
): Promise<void> {
  await page.route(`**${MATRIX_API}`, async (route) => {
    if (route.request().method() !== "PUT") {
      await route.continue();
      return;
    }
    await route.fulfill({ status, contentType: "application/json", body: await body(route) });
  });
}

/**
 * How far a toast sits from the viewport's right and bottom edges, in whole
 * pixels, once its entry animation has come to rest.
 */
async function edgeGaps(
  locator: Locator,
  viewport: { width: number; height: number },
): Promise<[number, number]> {
  const box = await boxOf(locator);
  return [
    Math.round(viewport.width - (box.x + box.width)),
    Math.round(viewport.height - (box.y + box.height)),
  ];
}

/** Edits one cell and presses 儲存. */
async function editAndSave(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: "編輯" }).click();
  await page.getByRole("switch", { name }).or(page.getByRole("checkbox", { name })).click();
  await page.getByRole("button", { name: "儲存" }).click();
}

test("版面 1470：S55、S56 的通知在右下角，取消確認視窗的按鈕靠右", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, createAdmin());
  await page.goto(PAGE_PATH);
  await expect(table(page)).toBeVisible();

  // The saves are answered in the browser so this journey writes nothing to
  // the shared matrix; only where the notices sit is under test here.
  await answerSave(page, 200, async (route) => {
    const current = await route.fetch({ method: "GET" });
    const read = (await current.json()) as { data: unknown };
    return okEnvelope({ changed: true, matrix: read.data });
  });
  await editAndSave(page, LEADER_REVIEW);
  const saved = toast(page, "角色權限設定已儲存");
  await expect(saved).toBeVisible();
  // Prototype admin/role-settings.html `.toast-container`: 24px from the right and bottom edges.
  await expect.poll(() => edgeGaps(saved, DESKTOP)).toEqual([24, 24]);
  expect((await boxOf(saved)).x).toBeGreaterThan(DESKTOP.width / 2);
  await page.unroute(`**${MATRIX_API}`);

  await answerSave(page, 500, async () => errorEnvelope("INTERNAL_ERROR", "Internal error"));
  await editAndSave(page, LEADER_REVIEW);
  const failed = toast(page, "無法儲存角色權限設定，你的修改仍保留。請再按一次儲存。");
  await expect(failed).toBeVisible();
  await expect.poll(() => edgeGaps(failed, DESKTOP)).toEqual([24, 24]);
  await failed.getByRole("button", { name: "關閉通知" }).click();

  // Still editing with the change kept: 取消 asks first.
  await page.getByRole("button", { name: "取消" }).click();
  const dialog = page.getByRole("alertdialog", { name: "有未儲存的變更" });
  await expect(dialog).toBeVisible();
  const [frame, keep, discard] = [
    await boxOf(dialog),
    await boxOf(dialog.getByRole("button", { name: "繼續編輯" })),
    await boxOf(dialog.getByRole("button", { name: "放棄變更" })),
  ];
  // Prototype shared/modal.css `.modal-actions`: justify-content flex-end.
  expect(discard.x).toBeGreaterThan(keep.x);
  expect(Math.abs(keep.y - discard.y)).toBeLessThanOrEqual(1);
  // 32px of padding and the 1px border.
  expect(frame.x + frame.width - (discard.x + discard.width)).toBeLessThanOrEqual(33);
  expect(keep.x).toBeGreaterThan(frame.x + frame.width / 2 - keep.width);
  await dialog.getByRole("button", { name: "放棄變更" }).click();
});

test("版面 390：S56 的通知靠右下、避開底部導覽，左右各留 24px", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await signIn(page, createAdmin());
  await page.goto(PAGE_PATH);
  await expect(page.getByRole("group", { name: "角色類型" })).toBeVisible();

  await answerSave(page, 500, async () => errorEnvelope("INTERNAL_ERROR", "Internal error"));
  await editAndSave(page, "編輯個人資料與密碼");
  const failed = toast(page, "無法儲存角色權限設定，你的修改仍保留。請再按一次儲存。");
  await expect(failed).toBeVisible();
  // The prototype puts it 24px from the bottom, on top of the 84px bottom
  // navigation; the shell keeps every notice above that bar on a phone.
  const nav = await boxOf(page.getByRole("navigation", { name: "主導覽" }));
  await expect
    .poll(async () => (await edgeGaps(failed, PHONE))[1])
    .toBeGreaterThanOrEqual(Math.round(PHONE.height - nav.y));
  const box = await boxOf(failed);
  expect(Math.round(PHONE.width - (box.x + box.width))).toBe(24);
  expect(Math.round(box.x)).toBe(24);
});

test("版面 600：S56 的通知最寬 384px、靠右留 24px、在底部導覽之上", async ({ page }) => {
  const size = { width: 600, height: 844 };
  await page.setViewportSize(size);
  await signIn(page, createAdmin());
  await page.goto(PAGE_PATH);
  await expect(page.getByRole("group", { name: "角色類型" })).toBeVisible();

  await answerSave(page, 500, async () => errorEnvelope("INTERNAL_ERROR", "Internal error"));
  await editAndSave(page, "編輯個人資料與密碼");
  const failed = toast(page, "無法儲存角色權限設定，你的修改仍保留。請再按一次儲存。");
  await expect(failed).toBeVisible();
  const nav = await boxOf(page.getByRole("navigation", { name: "主導覽" }));
  await expect
    .poll(async () => (await edgeGaps(failed, size))[1])
    .toBeGreaterThanOrEqual(Math.round(size.height - nav.y));
  const box = await boxOf(failed);
  // Prototype `.toast-container`: min(384px, 100vw - 48px) wide.
  expect(Math.round(box.width)).toBeLessThanOrEqual(384);
  expect(Math.round(size.width - (box.x + box.width))).toBe(24);
});

test("版面 390：動作列在標題下方撐滿，取消與儲存平分，確認視窗與抽屜不超出畫面", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await signIn(page, createAdmin());
  await page.goto(PAGE_PATH);
  await expect(page.getByRole("group", { name: "角色類型" })).toBeVisible();

  const [title, edit, audit] = [
    await boxOf(page.getByRole("heading", { name: "角色權限矩陣" })),
    await boxOf(page.getByRole("button", { name: "編輯" })),
    await boxOf(page.getByRole("button", { name: "操作紀錄" })),
  ];
  expect(edit.y).toBeGreaterThan(title.y + title.height - 1);
  expect(edit.x).toBeLessThanOrEqual(16 + 1);
  expect(audit.x + audit.width).toBeGreaterThanOrEqual(PHONE.width - 16 - 1);
  expect(Math.abs(audit.width - audit.height)).toBeLessThanOrEqual(1);
  expect(edit.width).toBeGreaterThan(PHONE.width / 2);

  await page.getByRole("button", { name: "編輯" }).click();
  // The toolbar reuses the 編輯 button's node for 操作紀錄, so the widths
  // animate for a moment after the switch; measure once it is square again.
  await expect
    .poll(async () => {
      const box = await boxOf(page.getByRole("button", { name: "操作紀錄" }));
      return Math.round(box.width - box.height);
    })
    .toBe(0);
  const [cancel, save] = [
    await boxOf(page.getByRole("button", { name: "取消" })),
    await boxOf(page.getByRole("button", { name: "儲存" })),
  ];
  expect(Math.abs(cancel.width - save.width)).toBeLessThanOrEqual(8);
  expect(save.x + save.width).toBeGreaterThanOrEqual(PHONE.width - 16 - 1);

  await page.getByRole("switch", { name: "編輯個人資料與密碼" }).click();
  await page.getByRole("button", { name: "取消" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  const dialogBox = await boxOf(dialog);
  expect(dialogBox.x).toBeGreaterThanOrEqual(0);
  expect(dialogBox.x + dialogBox.width).toBeLessThanOrEqual(PHONE.width);
  await expect(dialog.getByRole("button", { name: "繼續編輯" })).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole("button", { name: "放棄變更" })).toBeInViewport({ ratio: 1 });
  await dialog.getByRole("button", { name: "放棄變更" }).click();

  await page.getByRole("button", { name: "操作紀錄" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  // The sheet slides up; wait until it rests on the bottom edge.
  await expect
    .poll(async () => {
      const box = await boxOf(sheet);
      return Math.round(box.y + box.height);
    })
    .toBe(PHONE.height);
  const sheetBox = await boxOf(sheet);
  expect(Math.round(sheetBox.width)).toBe(PHONE.width);
  expect(Math.round(sheetBox.y + sheetBox.height)).toBe(PHONE.height);
  expect(sheetBox.height / PHONE.height).toBeGreaterThan(0.6);
  expect(sheetBox.height / PHONE.height).toBeLessThan(0.8);
});

/**
 * How far the toast's centre sits from the main content area's centre and how
 * far its bottom edge sits from the viewport's, once it has come to rest.
 */
async function centreAndBottom(
  page: Page,
  notice: Locator,
  viewport: { width: number; height: number },
): Promise<[number, number]> {
  const [box, main] = [await boxOf(notice), await boxOf(page.locator("main").first())];
  return [
    Math.round(box.x + box.width / 2 - (main.x + main.width / 2)),
    Math.round(viewport.height - (box.y + box.height)),
  ];
}

test("其他頁面的通知維持主要內容區底部置中：06-01 使用者管理與 07-02 頁籤提示（2026-12-09 裁定只有角色設定頁靠右下）", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, createAdmin());
  const viewportHost = page.locator("[data-slot=toast-viewport]");

  // 06-01: deactivating an account notices at the shell's default spot.
  const member = createAccount({ name: "通知位置成員" });
  await page.goto(`/admin/user-management?q=${encodeURIComponent(member.email)}`);
  const row = page
    .getByRole("table", { name: "使用者列表" })
    .getByRole("row")
    .filter({ hasText: member.email });
  await row.getByRole("button", { name: /^停用/ }).click();
  await page
    .getByRole("alertdialog", { name: "停用帳號" })
    .getByRole("button", { name: "停用", exact: true })
    .click();
  const disabled = toast(page, "帳號已停用");
  await expect(disabled).toBeVisible();
  await expect(viewportHost).toHaveAttribute("data-placement", "bottom-center");
  await expect.poll(() => centreAndBottom(page, disabled, DESKTOP)).toEqual([0, 24]);

  // 07-02: an in-page link that lands on a page already open in another tab.
  const panel = page.getByRole("tabpanel");
  const catalogHeading = panel.getByRole("heading", { level: 1, name: "頁籤夾具", exact: true });
  const fromCatalog = async (name: string): Promise<void> => {
    await page
      .getByTestId("workspace-tab-bar")
      .getByRole("tab", { name: "頁籤夾具", exact: true })
      .click();
    await expect(catalogHeading).toBeVisible();
    await panel.getByRole("link", { name, exact: true }).click();
    await expect(catalogHeading).toHaveCount(0);
  };
  await page.goto("/dev/tabs");
  await expect(catalogHeading).toBeVisible();
  await fromCatalog("示範頁面 A");
  await panel.getByRole("link", { name: "成員" }).click();
  await expect(page).toHaveURL(/\/dev\/tabs\/plain\/a\?view=members$/);
  await fromCatalog("示範頁面 A");
  await panel.getByRole("link", { name: "總覽" }).click();
  await expect(page).toHaveURL(/\/dev\/tabs\/plain\/a\?view=overview$/);
  await panel.getByRole("link", { name: "成員" }).click();

  const switched = toast(page, "已切換至既有頁籤");
  await expect(switched).toBeVisible();
  await expect(viewportHost).toHaveAttribute("data-placement", "bottom-center");
  await expect.poll(() => centreAndBottom(page, switched, DESKTOP)).toEqual([0, 24]);
});
