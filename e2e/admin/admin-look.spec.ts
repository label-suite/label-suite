/**
 * The administration pages' titles, dialogs and side sheets as the prototype
 * draws them (#1176, #1185; specs design-token-mapping 「角色權限矩陣的標題」 and
 * component-gallery 「共用對話框照原型呈現」 「側欄照原型呈現遮罩、標題與關閉鈕」),
 * measured in a real browser in both themes. Nothing here saves a change. Real
 * backend and Vite dev server.
 */
import type { Locator, Page } from "@playwright/test";

import { createAccount, setActive, type TestAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import {
  HEADING,
  expectActionsOnTheRight,
  expectCloseButton,
  expectDialog,
  expectDialogSurface,
  expectDividedActions,
  expectHeadings,
  expectOneLine,
  expectSheetLook,
  expectSheetMask,
  inEachView,
  openDialog,
  openSheet,
} from "../shared/prototype-look.ts";
import { DESKTOP, PHONE, boxOf } from "../shared/task-list-page.ts";

// Each title or panel is measured in two widths, two themes and two languages.
test.describe.configure({ timeout: 60_000 });

const USERS_PATH = "/admin/user-management";
const ROLES_PATH = "/admin/role-settings";

/** Signs in a new system administrator at 1470 pixels. */
async function signInAdmin(page: Page): Promise<TestAccount> {
  await page.setViewportSize(DESKTOP);
  const admin = createAccount({ name: "外觀管理員", role: "super_admin" });
  await signIn(page, admin);
  return admin;
}

/** Opens user management searched down to `account`, and returns its row. */
async function rowOf(page: Page, account: TestAccount): Promise<Locator> {
  await page.goto(USERS_PATH);
  await page.getByLabel("搜尋使用者").fill(account.email);
  const rows = page.getByRole("table", { name: "使用者列表" }).locator("tbody tr");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(account.email);
  return rows;
}

/** Opens role settings and waits for the matrix. */
async function openRoles(page: Page): Promise<void> {
  await page.goto(ROLES_PATH);
  await expect(page.getByRole("table", { name: "角色權限矩陣" })).toBeVisible();
}

test("角色權限矩陣與兩頁頁首的標題", async ({ page }) => {
  await signInAdmin(page);
  await openRoles(page);
  await inEachView(page, async () => {
    await expectHeadings(page, page.locator("h1"), 1, HEADING.page);
    const matrix = page.locator("main h2").first();
    await expectHeadings(page, matrix, 1, HEADING.matrix);
    await expectOneLine(page, matrix);
  });

  await page.goto(USERS_PATH);
  await inEachView(page, () => expectHeadings(page, page.locator("h1"), 1, HEADING.page));
});

test("新增與編輯使用者：520px、有分隔線、按鈕並排靠右、標題區留關閉鈕的空位", async ({ page }) => {
  await signInAdmin(page);
  const row = await rowOf(page, createAccount({ name: "外觀成員" }));
  const { panel, header, title, footer } = openDialog(page);

  await row.getByRole("button", { name: /^編輯/ }).click();
  await expect(panel).toHaveAccessibleName("編輯使用者");
  await expectDialog(page, { width: 520 });
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);

  await page.getByRole("button", { name: "新增使用者" }).click();
  await expect(panel).toHaveAccessibleName("新增使用者");
  await expectDialog(page, { width: 520 });
  for (const viewport of [DESKTOP, PHONE]) {
    await page.setViewportSize(viewport);
    await expectDividedActions(page);
    await expectActionsOnTheRight(page);
    await expect(header).toHaveCSS("padding-right", "48px");
    // From the title to the first field.
    const [above, form] = [await boxOf(title), await boxOf(footer.locator("xpath=.."))];
    expect(form.y - (above.y + above.height)).toBeCloseTo(32, 0);
  }
});

test("內容很長時在對話框內捲動：390×600 的新增使用者捲得到儲存，後面的頁面不動", async ({
  page,
}) => {
  await signInAdmin(page);
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto(USERS_PATH);
  await page.getByRole("button", { name: "新增使用者" }).click();
  const { panel, buttons } = openDialog(page);
  await expect(panel).toBeVisible();
  const behind = () =>
    page.evaluate(() => [scrollY, document.querySelector("main")?.scrollTop ?? 0]);
  const before = await behind();

  const frame = await boxOf(panel);
  expect(frame.height).toBeLessThanOrEqual(600 - 48);
  await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2);
  await page.mouse.wheel(0, 2000);

  const save = await boxOf(buttons.last());
  expect(save.y + save.height).toBeLessThanOrEqual(frame.y + frame.height);
  await buttons.last().click({ trial: true });
  expect(await behind()).toEqual(before);
});

test("停用帳號：400px 的紅字標題、面板與遮罩、分隔線、關閉鈕", async ({ page }) => {
  await signInAdmin(page);
  const row = await rowOf(page, createAccount({ name: "外觀停用" }));
  await row.getByRole("button", { name: /^停用/ }).click();
  const { panel, header, title, close } = openDialog(page);
  await expect(panel).toHaveAccessibleName("停用帳號");

  await expectDialog(page, { width: 400, danger: true });
  await expectDialogSurface(page);
  await expectCloseButton(page, panel, close, 32);
  for (const viewport of [DESKTOP, PHONE]) {
    await page.setViewportSize(viewport);
    await expectDividedActions(page);
    await expectActionsOnTheRight(page);
    const [above, warning] = [await boxOf(title), await boxOf(header.locator("+ *"))];
    expect(warning.y - (above.y + above.height)).toBeCloseTo(32, 0);
  }
});

test("刪除使用者：和停用帳號一樣的外觀", async ({ page }) => {
  await signInAdmin(page);
  const target = createAccount({ name: "外觀刪除" });
  setActive(target.email, false);
  const row = await rowOf(page, target);
  await row.getByRole("button", { name: /^刪除/ }).click();
  const { panel, close } = openDialog(page);
  await expect(panel).toBeVisible();

  await expectDialog(page, { width: 400, danger: true });
  await expectDialogSurface(page);
  await expectDividedActions(page);
  await expectActionsOnTheRight(page);
  await expectCloseButton(page, panel, close, 32);
});

test("放棄變更：400px，圖示與文字置中，按鈕靠右", async ({ page }) => {
  await signInAdmin(page);
  await openRoles(page);
  await page.getByRole("button", { name: "編輯" }).click();
  const cell = page.getByRole("checkbox", { name: "專案負責人 × 以 reviewer 模式執行審核" });
  await cell.setChecked(!(await cell.isChecked()));
  await page.getByRole("button", { name: "取消" }).click();
  const { panel, header, title, description, footer } = openDialog(page);
  await expect(panel).toHaveAccessibleName("有未儲存的變更");

  await expectDialog(page, { width: 400 });
  await expectDialogSurface(page);
  await expect(title).toHaveCSS("text-align", "center");
  await expect(description).toHaveCSS("text-align", "center");
  await expect(header).toHaveCSS("padding-right", "0px");
  await expect(footer).toHaveCSS("border-top-width", "0px");
  for (const viewport of [DESKTOP, PHONE]) {
    await page.setViewportSize(viewport);
    await expectActionsOnTheRight(page);
    const [icon, text] = [await boxOf(panel.locator("> span")), await boxOf(title)];
    expect(text.y - (icon.y + icon.height)).toBeCloseTo(16, 0);
  }
});

/** The side sheet `open` opens: its mask, look and size at 1470 and 390, and how it closes. */
async function expectSheet(page: Page, name: string, opener: () => Locator): Promise<void> {
  const { panel, overlay, close } = openSheet(page);
  for (const viewport of [DESKTOP, PHONE]) {
    await page.setViewportSize(viewport);
    await opener().click();
    await expect(panel).toHaveAccessibleName(name);
    await expect(close).toBeFocused();
    await expectSheetMask(page);
    await expectSheetLook(page);
    const size =
      viewport === DESKTOP
        ? { x: DESKTOP.width - 480, y: 0, width: 480, height: DESKTOP.height }
        : {
            x: 0,
            y: PHONE.height - Math.round(PHONE.height * 0.72),
            width: PHONE.width,
            height: Math.round(PHONE.height * 0.72),
          };
    await expect
      .poll(async () => {
        const box = await boxOf(panel);
        return {
          x: Math.round(box.x),
          y: Math.round(box.y),
          width: Math.round(box.width),
          height: Math.round(box.height),
        };
      })
      .toEqual(size);

    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(opener()).toBeFocused();
    await opener().click();
    await expect(panel).toBeVisible();
    await overlay.click({ position: { x: 5, y: 5 } });
    await expect(panel).toHaveCount(0);
    await expect(opener()).toBeFocused();
  }
}

test("異動紀錄側欄：遮罩黑 30% 不模糊、標題與關閉鈕，尺寸與關閉方式不變", async ({ page }) => {
  await signInAdmin(page);
  const row = await rowOf(page, createAccount({ name: "外觀紀錄" }));
  await expectSheet(page, "異動紀錄", () => row.getByRole("button", { name: /異動紀錄/ }));
});

test("操作紀錄側欄：遮罩黑 30% 不模糊、標題與關閉鈕，尺寸與關閉方式不變", async ({ page }) => {
  await signInAdmin(page);
  await openRoles(page);
  await expectSheet(page, "操作紀錄", () =>
    page.getByRole("main").getByRole("button", { name: "操作紀錄" }),
  );
});
