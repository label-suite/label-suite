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
import { fulfillError, gate } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, pathIs, signIn } from "../shared/fixtures/roles.ts";
import { activeIndex, tabTitles, tabs } from "../shared/task-list-page.ts";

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

/** The sentence under the header while the editing cell is closed. */
const LOCKED_NOTICE = "目前的權限設定讓你無法修改個人資料與密碼。請聯絡平台維運人員檢查權限設定。";

/**
 * Lets the real profile read go out, then answers it with the real body but
 * `canEdit: false`: what a closed 「編輯個人資料與密碼」 cell returns.
 */
async function closeEditCell(page: Page): Promise<void> {
  await page.route(PROFILE_API, async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback();
      return;
    }
    const response = await route.fetch();
    const body: unknown = await response.json();
    if (typeof body !== "object" || body === null || !("data" in body)) {
      await route.fulfill({ response });
      return;
    }
    await route.fulfill({
      response,
      json: { ...body, data: { ...(body.data as object), canEdit: false } },
    });
  });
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

/** Expects the blocked screen in the 「個人設定」 tab, which stayed beside the dashboard's. */
async function expectBlockedTab(page: Page): Promise<void> {
  await expect(blockedScreen(page).getByRole("heading", { name: BLOCKED_TITLE })).toBeVisible();
  await expect(page).toHaveURL(pathIs(PROFILE_PATH));
  expect(await tabTitles(page)).toEqual(["儀表板", "個人設定"]);
  expect(await activeIndex(page)).toBe(1);
  await expect(page.getByText(VIEW_NOTICE)).toHaveCount(0);
}

test("重新整理後還原的頁籤算已開著 (workspace-tabs)", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member());
  await openProfile(page);
  await closeViewCell(page);

  await page.reload();

  await expectBlockedTab(page);
});

test("直接開網址撞到已開著的頁籤 (workspace-tabs)", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member());
  await openProfile(page);
  await tabs(page).nth(0).click();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  await closeViewCell(page);

  await page.goto(PROFILE_PATH);

  await expectBlockedTab(page);
});

test("還沒讀完就切走再切回 (workspace-tabs): the tab is no longer just opened", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member());
  const held = gate();
  await page.route(PROFILE_API, async (route) => {
    await held.opened;
    await fulfillError(route, 403, "PERMISSION_DENIED");
  });
  const reading = page.waitForRequest(PROFILE_API);
  await page.getByRole("link", { name: "前往個人設定" }).click();
  await reading;
  await tabs(page).nth(0).click();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  held.open();

  await tabs(page).nth(1).click();

  await expectBlockedTab(page);
});

test("瀏覽器不讓記東西時每次到達都算新開 (workspace-tabs)", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await page.addInitScript(() => {
    Object.defineProperty(window, "sessionStorage", {
      get: () => {
        throw new DOMException("denied", "SecurityError");
      },
    });
  });
  await signIn(page, member());
  await closeViewCell(page);

  await page.goto(PROFILE_PATH);

  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  await expect(page.getByRole("alert").filter({ hasText: VIEW_NOTICE })).toHaveCount(1);
  await expect.poll(() => tabTitles(page)).toEqual(["儀表板"]);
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

for (const [label, viewport] of [
  ["1470", DESKTOP],
  ["390", PHONE],
] as const) {
  test(`個人設定：鎖住的樣子（${label}）`, async ({ page }) => {
    await signIn(page, member());
    await page.setViewportSize(viewport);
    await closeEditCell(page);

    await page.goto(PROFILE_PATH);

    // 個人設定：鎖住說明 — under the subtitle, above the first card, info style, card width.
    const notice = page.getByRole("alert").filter({ hasText: LOCKED_NOTICE });
    await expect(notice).toBeVisible();
    await expect(notice).toHaveAttribute("data-variant", "info");
    const info = page.getByRole("region", { name: "個人資料", exact: true });
    const subtitle = await page.getByText("管理你的個人資料與帳號安全").boundingBox();
    const noticeBox = await notice.boundingBox();
    const infoBox = await info.boundingBox();
    if (subtitle === null || noticeBox === null || infoBox === null) throw new Error("no layout");
    expect(noticeBox.y).toBeGreaterThanOrEqual(subtitle.y + subtitle.height);
    expect(noticeBox.y + noticeBox.height).toBeLessThanOrEqual(infoBox.y);
    expect(Math.abs(noticeBox.width - infoBox.width)).toBeLessThanOrEqual(1);
    const icon = await notice.locator("svg").first().boundingBox();
    const text = await notice.getByText(LOCKED_NOTICE).boundingBox();
    if (icon === null || text === null) throw new Error("no layout");
    expect(icon.x + icon.width).toBeLessThanOrEqual(text.x);
    expect(Math.abs(icon.y - text.y)).toBeLessThan(text.height);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

    // 個人資料區（鎖住）: plain text, no field at all (not even a disabled one), no actions.
    await expect(info.getByRole("heading", { level: 2, name: "個人資料" })).toBeVisible();
    await expect(info.locator("input, textarea, select, button, a[href]")).toHaveCount(0);
    await expect(info.getByText("修改你的姓名與聯絡方式")).toHaveCount(0);
    for (const term of ["姓名", "聯絡方式", "電子郵件（已遮蔽）"]) {
      const label = info.locator("dt").filter({ hasText: term });
      await expect(label).toBeVisible();
      const value = label.locator("xpath=following-sibling::dd[1]");
      await expect(value).toBeVisible();
      const labelBox = await label.boundingBox();
      const valueBox = await value.boundingBox();
      if (labelBox === null || valueBox === null) throw new Error("no layout");
      // Label above value, and the value never leaves the card.
      expect(valueBox.y).toBeGreaterThanOrEqual(labelBox.y + labelBox.height - 1);
      expect(valueBox.x + valueBox.width).toBeLessThanOrEqual(infoBox.x + infoBox.width + 1);
    }
    await expect(
      info.locator("dt").filter({ hasText: "聯絡方式" }).locator("xpath=following-sibling::dd[1]"),
    ).toHaveText("—");
    const avatar = info.getByTestId("avatar-preview");
    await expect(avatar).toBeVisible();
    expect(await avatar.evaluate((node) => node.closest("button, a, [tabindex]") === null)).toBe(
      true,
    );
    expect(await page.getByRole("main").getByText("定期更新密碼以維護帳號安全").count()).toBe(0);

    // 密碼設定區（鎖住）: the card stays between Preferences and Notifications, title only.
    const password = page.getByRole("region", { name: "密碼設定", exact: true });
    await expect(password).toBeVisible();
    await expect(password.locator("input, button, p, form")).toHaveCount(0);
    const titles = await page
      .getByRole("main")
      .getByRole("heading", { level: 2 })
      .allTextContents();
    expect(titles).toEqual(["個人資料", "偏好設定", "密碼設定", "通知設定", "連結 Google 帳號"]);

    // 連結 Google 帳號區（鎖住）: the title and the current state only.
    const google = page.getByRole("region", { name: "連結 Google 帳號", exact: true });
    await expect(google.getByText("尚未連結")).toBeVisible();
    await expect(google.locator("button, a[href], input")).toHaveCount(0);
    await expect(google.getByText("連結之後，所有裝置都要重新登入")).toHaveCount(0);

    // 偏好設定與通知設定（鎖住）: exactly as when editable.
    const appearance = page.getByRole("group", { name: "外觀" });
    await appearance.getByRole("button", { name: "深色" }).click();
    await expect(appearance.getByRole("button", { name: "深色" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const notifications = page.getByRole("region", { name: "通知設定", exact: true });
    const firstSwitch = notifications.getByRole("switch").first();
    await expect(firstSwitch).toBeEnabled();
    const before = await firstSwitch.getAttribute("aria-checked");
    await firstSwitch.click();
    await expect(firstSwitch).not.toHaveAttribute("aria-checked", before ?? "");
    await expect(notifications.getByRole("button", { name: "儲存設定" })).toBeEnabled();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });
}
