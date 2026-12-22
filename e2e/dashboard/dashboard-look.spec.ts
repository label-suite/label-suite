/**
 * The dashboard's section titles in the prototype's typeface (#1176; spec
 * design-token-mapping 「儀表板的區塊標題」), measured in a real browser at 1470
 * and 390 pixels, in both themes and both languages. Real backend and Vite
 * dev server.
 */
import type { Page } from "@playwright/test";

import { createAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { HEADING, expectHeadings, expectOneLine, inEachView } from "../shared/prototype-look.ts";

/** The dashboard's h1 and its one section title. */
async function expectDashboardTitles(page: Page): Promise<void> {
  const [header, section] = [page.locator("h1"), page.locator("main h2")];
  await inEachView(page, async () => {
    await expectHeadings(page, header, 1, HEADING.page);
    await expectHeadings(page, section, 1, HEADING.cardSemibold);
    await expectOneLine(page, section);
  });
}

test("儀表板的區塊標題：系統管理員的平台使用者統計", async ({ page }) => {
  await signIn(page, createAccount({ name: "管理員", role: "super_admin" }));
  await expect(page.getByRole("heading", { level: 2, name: "平台使用者統計" })).toBeVisible();

  await expectDashboardTitles(page);
});

test("儀表板的區塊標題：平台成員的第一個工作流程，三張卡片的標題仍是無襯線", async ({ page }) => {
  await signIn(page, createAccount());
  await expect(
    page.getByRole("heading", { level: 2, name: "開始你的第一個工作流程" }),
  ).toBeVisible();

  await expectDashboardTitles(page);
  await expectHeadings(page, page.locator("main h3"), 3, { "font-family": "var(--font-sans)" });
});
