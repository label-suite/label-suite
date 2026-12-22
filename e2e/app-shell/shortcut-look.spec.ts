/**
 * The shortcut overview on the dialogs' shared look at the prototype's 760px
 * (#1185; spec component-gallery 「共用對話框照原型呈現」, clarification W1),
 * measured in a real browser in both themes. It has no entry on a phone, so
 * there is no 390 row. Real backend and Vite dev server.
 */
import { createAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import {
  expectCloseButton,
  expectDialog,
  expectDialogSurface,
  expectHeadings,
  openDialog,
} from "../shared/prototype-look.ts";
import { DESKTOP } from "../shared/task-list-page.ts";

test("快捷鍵總覽：760px 與共用外觀，分組小標仍是無襯線", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, createAccount());
  await page.getByRole("button", { name: "快捷鍵" }).click();
  const { panel, close } = openDialog(page);
  await expect(panel).toHaveAccessibleName("目前頁面可用快捷鍵");

  await expectDialog(page, { width: 760, desktopOnly: true });
  await expectDialogSurface(page);
  await expectCloseButton(page, panel, close, 32);
  await expectHeadings(page, panel.locator("h3"), 2, {
    "font-family": "var(--font-sans)",
    "font-size": "12px",
    "font-weight": "600",
    color: "var(--color-ink-muted)",
  });
});

test("快捷鍵總覽的焦點、Esc 與點遮罩不變", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, createAccount());
  const opener = page.getByRole("button", { name: "快捷鍵" });
  const { panel, close } = openDialog(page);

  await opener.click();
  await expect(close).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(opener).toBeFocused();

  await opener.click();
  await expect(panel).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(panel).toHaveCount(0);
});
