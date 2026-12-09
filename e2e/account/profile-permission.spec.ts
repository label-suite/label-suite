/**
 * The profile settings page when the permission matrix narrows it (spec account-profile 「權限設定
 * 收窄這一頁時」; profile-permission-narrowing tasks 5.2, 6.4; ui-design §版面與控制項對照),
 * against the real backend and Vite dev server. The matrix is one row set for the whole
 * deployment and other files run in parallel, so no journey here writes it: whether a cell
 * really closes is the backend integration tests' business (design D16). Instead the real
 * request is sent, and the browser answers it with `403 PERMISSION_DENIED` or `canEdit: false`
 * through page.route, so the page, the shell and the tab state are the real ones. Titles of the
 * layout journeys carry no Scenario tag, so the coverage map keeps the owners it has.
 */
import type { Locator, Page, Route } from "@playwright/test";

import { createAccount, type TestAccount } from "../shared/accounts.ts";
import { fulfillError } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, pathIs, signIn } from "../shared/fixtures/roles.ts";

// route.fetch interceptors must finish before the page closes.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

const PROFILE_PATH = "/account/profile";
const VERIFY_PATH = "/account/verify-email-change";
const PROFILE_API = "**/api/v1/current-profile";
const PREFERENCES_API = "**/api/v1/notification-preferences";
const DESKTOP = { width: 1470, height: 900 };
const PHONE = { width: 390, height: 844 };
const VIEW_NOTICE = "無權限檢視個人設定";
const BLOCKED_TITLE = "無法開啟個人設定";
const BLOCKED_DESCRIPTION = "目前的權限設定讓你無法使用這一頁。請聯絡平台維運人員檢查權限設定。";

/** A platform member for one journey. */
function member(): TestAccount {
  return createAccount({ name: "權限旅程" });
}

/**
 * Lets the real read go out, then answers it with `403 PERMISSION_DENIED`: what a closed
 * 「檢視個人設定頁」 cell returns, for the profile and the preferences alike.
 */
async function closeViewCell(page: Page): Promise<void> {
  const refuse = async (route: Route): Promise<void> => {
    if (route.request().method() !== "GET") {
      await route.fallback();
      return;
    }
    await route.fetch();
    await fulfillError(route, 403, "PERMISSION_DENIED");
  };
  await page.route(PROFILE_API, refuse);
  await page.route(PREFERENCES_API, refuse);
}

/** Opens the profile page with its real data and waits for the five sections. */
async function openProfile(page: Page): Promise<void> {
  await page.goto(PROFILE_PATH);
  await expect(page.getByRole("region", { name: "連結 Google 帳號" })).toBeVisible();
}

/** How far the page scrolls sideways; zero or less means no horizontal scrollbar. */
async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

/** The blocked screen's card. */
function blockedScreen(page: Page): Locator {
  return page.locator("section[data-kind='denied']");
}

test("[01-04-S176] 被帶回儀表板後說明只出現一次，重新整理後消失", async ({ page }) => {
  await signIn(page, member());
  await closeViewCell(page);

  await page.getByRole("link", { name: "前往個人設定" }).click();

  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  await expect(page.getByRole("alert").filter({ hasText: VIEW_NOTICE })).toHaveCount(1);
  await expect(page.getByRole("region", { name: "個人資料" })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "個人設定" })).toHaveCount(0);
  expect(new URL(page.url()).search).toBe("");

  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "儀表板" })).toBeVisible();
  await expect(page.getByText(VIEW_NOTICE)).toHaveCount(0);
});

test("[01-04-S189] 失效連結面板的回個人設定被帶回儀表板", async ({ page }) => {
  await signIn(page, member());
  await page.goto(`${VERIFY_PATH}#token=${"x".repeat(43)}`);
  const card = page.getByRole("region", { name: "變更電子郵件" });
  await expect(card.getByText("連結無法使用，請重新申請")).toBeVisible();
  await closeViewCell(page);

  await card.getByRole("link", { name: "回個人設定" }).click();

  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  await expect(page.getByRole("alert").filter({ hasText: VIEW_NOTICE })).toBeVisible();
});

for (const [label, viewport] of [
  ["1470", DESKTOP],
  ["390", PHONE],
] as const) {
  test(`個人設定：無權限畫面（${label}）`, async ({ page }) => {
    await signIn(page, member());
    await openProfile(page);
    await closeViewCell(page);

    // A reload keeps the open tab; the first screen is the skeleton, then the blocked screen.
    await page.setViewportSize(viewport);
    await page.reload();

    const card = blockedScreen(page);
    await expect(card).toBeVisible();
    await expect(card.getByRole("heading", { level: 1, name: BLOCKED_TITLE })).toBeFocused();
    await expect(card.getByText(BLOCKED_DESCRIPTION)).toBeVisible();
    await expect(page.getByRole("region", { name: "個人資料" })).toHaveCount(0);
    await expect(
      page.getByRole("heading", { level: 1, name: "個人設定", exact: true }),
    ).toHaveCount(0);
    // The tab is still open and was not closed: the tab bar on a desktop, its counter on a phone.
    if (viewport.width === PHONE.width) {
      await expect(page.getByRole("button", { name: /已開啟 \d+ 頁/ })).toBeVisible();
    } else {
      await expect(
        page.getByRole("tab", { name: "個人設定", exact: true, selected: true }),
      ).toBeVisible();
    }

    const back = card.getByRole("link", { name: "回儀表板" });
    await expect(back).toBeVisible();
    const cardBox = await card.boundingBox();
    const backBox = await back.boundingBox();
    const main = await page.getByRole("main").boundingBox();
    if (cardBox === null || backBox === null || main === null) throw new Error("no layout");
    expect(backBox.x).toBeGreaterThanOrEqual(cardBox.x);
    expect(backBox.x + backBox.width).toBeLessThanOrEqual(viewport.width);
    // The one return button sits at the card's left edge, not centred or pushed right.
    expect(backBox.x - cardBox.x).toBeLessThan(cardBox.width / 3);
    if (viewport.width === PHONE.width) {
      // The card takes the whole content width on a phone.
      expect(cardBox.width).toBeGreaterThan(main.width - 2 * 24);
    }
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test(`儀表板：被擋下說明（${label}）`, async ({ page }) => {
    await signIn(page, member());
    await page.setViewportSize(viewport);
    await closeViewCell(page);

    await page.goto(PROFILE_PATH);

    const notice = page.getByRole("alert").filter({ hasText: VIEW_NOTICE });
    await expect(notice).toBeVisible();
    await expect(notice).toHaveAttribute("data-variant", "info");
    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    const heading = await page.getByRole("heading", { level: 1, name: "儀表板" }).boundingBox();
    const noticeBox = await notice.boundingBox();
    const next = await page.getByRole("heading", { name: "開始你的第一個工作流程" }).boundingBox();
    if (heading === null || noticeBox === null || next === null) throw new Error("no layout");
    // Under the header, above the layout area.
    expect(noticeBox.y).toBeGreaterThan(heading.y + heading.height);
    expect(noticeBox.y + noticeBox.height).toBeLessThanOrEqual(next.y);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "儀表板" })).toBeVisible();
    await expect(page.getByText(VIEW_NOTICE)).toHaveCount(0);
  });
}
