/**
 * Saving around the PRD ceiling on the real role settings page (spec
 * role-settings 「上限外的格送成開被拒絕」, 「審核員的資料集格送成開被拒絕」,
 * 「專案負責人的以審核員身分審核打得開」, 「專案負責人的以審核員身分審核存得下」;
 * role-ceiling-fixed-cells tasks 4.3, design decision 7; sidebar-task-role-disable
 * tasks 6.1).
 *
 * These journeys save the whole matrix, so they run in their own Playwright
 * project (matrix-ceiling, playwright.config.ts) after every journey that reads
 * or saves the matrix, one after another, and every journey puts 專案負責人 ×
 * 以 reviewer 模式執行審核 back off through the API.
 */
import type { Locator, Page } from "@playwright/test";

import { createAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";

test.describe.configure({ mode: "serial", timeout: 120_000 });

const PAGE_PATH = "/admin/role-settings";
const MATRIX_API = "/api/v1/role-matrix";
const CSRF_COOKIE = "__Host-ls_csrf";
const WIDE = { width: 1470, height: 900 };
const LEADER_REVIEW = "專案負責人 × 以 reviewer 模式執行審核";

/** One cell of the matrix as the API sends and receives it. */
interface Cell {
  roleKey: string;
  permissionKey: string;
  allowed: boolean;
}

/** The matrix as getRoleMatrix answers it, reduced to what these journeys read. */
interface Matrix {
  version: number;
  cells: (Cell & { fixed: boolean })[];
}

/**
 * The notice that reads `text`. The notifications region also repeats the text
 * for screen readers, so the text alone would match twice.
 */
function toast(page: Page, text: string): Locator {
  return page.getByRole("region", { name: /通知/ }).getByText(text, { exact: true });
}

/** Where the API answered the page's first matrix read; learned in `openPage`. */
let apiOrigin = "";

/** Signs in an administrator, opens the page and learns the API origin from its matrix read. */
async function openPage(page: Page): Promise<void> {
  await page.setViewportSize(WIDE);
  await signIn(page, createAccount({ name: "管理員", role: "super_admin" }));
  const read = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === MATRIX_API && response.request().method() === "GET",
  );
  await page.goto(PAGE_PATH);
  apiOrigin = new URL((await read).url()).origin;
  await expect(page.getByRole("table", { name: "角色權限矩陣" })).toBeVisible();
}

/** Reads the stored matrix through the API with the page's session. */
async function readMatrix(page: Page): Promise<Matrix> {
  const response = await page.context().request.get(`${apiOrigin}${MATRIX_API}`);
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { data: Matrix };
  return body.data;
}

/** The stored cell `role × key`. */
function cellOf(matrix: Matrix, roleKey: string, permissionKey: string): Cell & { fixed: boolean } {
  const found = matrix.cells.find(
    (cell) => cell.roleKey === roleKey && cell.permissionKey === permissionKey,
  );
  if (found === undefined) throw new Error(`no cell ${roleKey} × ${permissionKey}`);
  return found;
}

/** Saves the leader's review cell off through the API when it is stored on. */
async function putLeaderReviewBack(page: Page): Promise<void> {
  if (apiOrigin === "") return;
  const matrix = await readMatrix(page);
  if (!cellOf(matrix, "project_leader", "annotation.review").allowed) return;
  const csrf = (await page.context().cookies()).find((cookie) => cookie.name === CSRF_COOKIE);
  const cells = matrix.cells.map(({ roleKey, permissionKey, allowed }) => ({
    roleKey,
    permissionKey,
    allowed:
      roleKey === "project_leader" && permissionKey === "annotation.review" ? false : allowed,
  }));
  const saved = await page.context().request.put(`${apiOrigin}${MATRIX_API}`, {
    headers: { "X-CSRF-Token": csrf?.value ?? "" },
    data: { version: matrix.version, cells },
  });
  expect(saved.status()).toBe(200);
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
  // Whatever happened, the next journey starts with the leader's review cell off.
  await putLeaderReviewBack(page);
  apiOrigin = "";
});

/** Cells outside the ceiling the journeys send switched on, as the page and the API name them. */
const REFUSED_CELLS = [
  { roleKey: "reviewer", permissionKey: "task.detail.edit", name: "審核員 × 編輯任務設定" },
  // The reviewer's dataset cells joined the fixed cells (06-02 Q43).
  {
    roleKey: "reviewer",
    permissionKey: "dataset.ingestion.view",
    name: "審核員 × 看資料匯入與版本",
  },
] as const;

for (const refused of REFUSED_CELLS) {
  test(`[06-02-S79] 上限外的格送成開被拒絕: the notice names ${refused.name}, editing goes on, nothing is stored`, async ({
    page,
  }) => {
    await openPage(page);
    const before = await readMatrix(page);
    // Rewrite the body the page sends: the screen cannot switch a fixed cell on.
    await page.route(`**${MATRIX_API}`, async (route) => {
      if (route.request().method() !== "PUT") {
        await route.continue();
        return;
      }
      const body = route.request().postDataJSON() as { version: number; cells: Cell[] };
      const cells = body.cells.map((cell) =>
        cell.roleKey === refused.roleKey && cell.permissionKey === refused.permissionKey
          ? { ...cell, allowed: true }
          : cell,
      );
      await route.continue({ postData: JSON.stringify({ ...body, cells }) });
    });
    await page.getByRole("button", { name: "編輯" }).click();
    await page.getByRole("checkbox", { name: LEADER_REVIEW }).check();

    await page.getByRole("button", { name: "儲存" }).click();

    await expect(
      toast(page, `無法儲存：「${refused.name}」的設定不合法，你的修改仍保留。`),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "儲存" })).toBeVisible();
    await expect(page.getByRole("button", { name: "編輯" })).toHaveCount(0);
    await expect(page.getByRole("checkbox", { name: LEADER_REVIEW })).toBeChecked();
    const after = await readMatrix(page);
    expect(cellOf(after, refused.roleKey, refused.permissionKey)).toMatchObject({
      allowed: false,
      fixed: true,
    });
    expect(after.version).toBe(before.version);
    expect(after.cells).toEqual(before.cells);
  });
}

test("[06-02-S82] 專案負責人的以審核員身分審核打得開: no lock, switches on, the unsaved banner shows", async ({
  page,
}) => {
  await openPage(page);
  expect(cellOf(await readMatrix(page), "project_leader", "annotation.review")).toEqual({
    roleKey: "project_leader",
    permissionKey: "annotation.review",
    allowed: false,
    fixed: false,
  });
  await page.getByRole("button", { name: "編輯" }).click();
  const review = page.getByRole("checkbox", { name: LEADER_REVIEW, exact: true });
  await expect(
    page
      .getByRole("table", { name: "角色權限矩陣" })
      .getByRole("cell")
      .filter({ has: review })
      .getByRole("img", { name: /^固定(開啟|關閉)，不能修改$/ }),
  ).toHaveCount(0);

  await review.check();

  await expect(review).toBeChecked();
  await expect(page.getByRole("alert").filter({ hasText: "有未儲存的變更" })).toBeVisible();
});

test("[06-02-S83] 專案負責人的以審核員身分審核存得下: 角色權限設定已儲存, and the cell is stored on", async ({
  page,
}) => {
  await openPage(page);
  const before = await readMatrix(page);
  await page.getByRole("button", { name: "編輯" }).click();
  await page.getByRole("checkbox", { name: LEADER_REVIEW }).check();

  await page.getByRole("button", { name: "儲存" }).click();

  await expect(toast(page, "角色權限設定已儲存")).toBeVisible();
  await expect(page.getByRole("button", { name: "編輯" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: LEADER_REVIEW })).toBeChecked();
  const after = await readMatrix(page);
  expect(cellOf(after, "project_leader", "annotation.review")).toMatchObject({
    allowed: true,
    fixed: false,
  });
  expect(after.version).toBe(before.version + 1);
  await page.reload();
  await expect(page.getByRole("checkbox", { name: LEADER_REVIEW })).toBeChecked();
});
