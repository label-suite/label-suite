/**
 * Changing the linked Google account in the browser (spec google-account-link
 * 「更換 Google 帳號成功後這一台回到登入頁」「選到目前連結的 Google 帳號」「更換
 * 沒有成功時回到個人設定」「沒有本地密碼時不能更換 Google 帳號」;
 * google-account-change task 7.1, ui-design §版面與控制項對照).
 *
 * No journey talks to Google. Each journey signs in for real with its own
 * account; the profile read is passed through to the backend and only its
 * Google fields are rewritten to the linked shapes, and the completion
 * endpoint is answered with the exact codes of api-contract.md, as in
 * google-callback.spec.ts. What the backend does on a change is covered by
 * its integration tests.
 */
import type { Locator, Page } from "@playwright/test";

import { createAccount } from "../shared/accounts.ts";
import { fulfillError } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";

// Wait for any route handler that is still calling route.fetch() before the page closes, so the
// test never ends with "route.fetch: Test ended". A hook runs even when an assertion threw.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

const LOGIN_PATH = "/account/login";
const LANDING_PATH = "/dashboard/dashboard";
const PROFILE_PATH = "/account/profile";
const CALLBACK = "/account/google/callback";
const COMPLETE = "/api/v1/google-link-changes";
const PROFILE_API = "/api/v1/current-profile";
/** A `change.` state of the real length: the prefix and 43 characters (a made-up sample). */
const CHANGE_STATE = `change.${"a".repeat(43)}`;
const GOOGLE_EMAIL = "ming.chen@gmail.com";
const CHANGE = "更換 Google 帳號";

/** Matches a path on the base URL with no query string and no fragment. */
function pathIs(pathname: string): RegExp {
  return new RegExp(`^[^?#]*${pathname.replaceAll("/", "\\/")}$`);
}

/** Signs in a fresh account on the sign-in page and waits for the landing page. */
async function signIn(page: Page): Promise<void> {
  const account = createAccount();
  await page.goto(LOGIN_PATH);
  await page.getByLabel("電子郵件").fill(account.email);
  await page.getByLabel("密碼", { exact: true }).fill(account.passphrase);
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
}

/**
 * Passes the profile read to the backend and rewrites only the Google fields:
 * linked to {@link GOOGLE_EMAIL}, with or without a local password.
 */
async function linkedProfile(page: Page, hasPassword: boolean): Promise<void> {
  await page.route(`**${PROFILE_API}`, async (route) => {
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
    const data: unknown = body.data;
    await route.fulfill({
      response,
      json: {
        ...body,
        data: {
          ...(data !== null && typeof data === "object" ? data : {}),
          googleLinked: true,
          googleEmail: GOOGLE_EMAIL,
          hasPassword,
        },
      },
    });
  });
}

/** Counts completion requests the page sent. */
function countCompletions(page: Page): () => number {
  let sent = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === COMPLETE) {
      sent += 1;
    }
  });
  return () => sent;
}

function googleSection(page: Page): Locator {
  return page.getByRole("region", { name: "連結 Google 帳號", exact: true });
}

/** Whether `banner` sits above 「已連結」, at the top of the section's body. */
async function isAboveStatusRow(section: Locator, banner: Locator): Promise<boolean> {
  const bannerBox = await banner.boundingBox();
  const linkedBox = await section.getByText("已連結", { exact: true }).boundingBox();
  return bannerBox !== null && linkedBox !== null && bannerBox.y < linkedBox.y;
}

test("[01-04-S147] 更換 Google 帳號成功後這一台回到登入頁", async ({ page }) => {
  await signIn(page);
  const completions = countCompletions(page);
  // A 204 from the real endpoint clears the sign-in cookies; the stub does the same.
  await page.route(`**${COMPLETE}`, async (route) => {
    await page.context().clearCookies();
    await route.fulfill({ status: 204 });
  });

  await page.goto(`${CALLBACK}?code=c1&state=${CHANGE_STATE}`);

  await expect(page).toHaveURL(pathIs(LOGIN_PATH));
  await expect(page.getByRole("region", { name: "登入", exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(completions()).toBe(1);
  await page.goBack().catch(() => null);
  expect(new URL(page.url()).pathname).not.toBe(CALLBACK);
});

test("[01-04-S154] 選了目前連結的 Google 帳號", async ({ page }) => {
  await signIn(page);
  await linkedProfile(page, true);
  await page.route(`**${COMPLETE}`, (route) =>
    fulfillError(route, 409, "ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED"),
  );

  await page.goto(`${CALLBACK}?code=c1&state=${CHANGE_STATE}`);

  await expect(page).toHaveURL(pathIs(PROFILE_PATH));
  const section = googleSection(page);
  const banner = section.getByRole("status");
  await expect(banner).toHaveText("沒有更換 Google 帳號，你選的是目前連結的帳號");
  await expect(section.getByRole("alert")).toHaveCount(0);
  expect(await isAboveStatusRow(section, banner)).toBe(true);
  await expect(section).toContainText(GOOGLE_EMAIL);

  await page.reload();
  await expect(section.getByText(GOOGLE_EMAIL)).toBeVisible();
  await expect(section.getByText("沒有更換 Google 帳號，你選的是目前連結的帳號")).toHaveCount(0);
});

test("[01-04-S156] 更換時在 Google 那一側取消", async ({ page }) => {
  await signIn(page);
  await linkedProfile(page, true);
  const completions = countCompletions(page);

  await page.goto(`${CALLBACK}?error=access_denied&state=${CHANGE_STATE}`);

  await expect(page).toHaveURL(pathIs(PROFILE_PATH));
  const section = googleSection(page);
  const banner = section.getByRole("alert");
  await expect(banner).toHaveText("沒有更換 Google 帳號，請再試一次");
  expect(await isAboveStatusRow(section, banner)).toBe(true);
  await expect(section).toContainText(GOOGLE_EMAIL);
  expect(completions()).toBe(0);
});

test("[01-04-S138] 沒有本地密碼時不能更換 Google 帳號", async ({ page }) => {
  await signIn(page);
  await linkedProfile(page, false);

  await page.goto(PROFILE_PATH);

  const section = googleSection(page);
  const email = section.getByText(GOOGLE_EMAIL, { exact: true });
  const hint = section.getByText("設定密碼後才能更換 Google 帳號", { exact: true });
  await expect(email).toBeVisible();
  await expect(hint).toBeVisible();
  await expect(section.getByRole("button", { name: CHANGE })).toHaveCount(0);
  const emailBox = await email.boundingBox();
  const hintBox = await hint.boundingBox();
  expect(emailBox !== null && hintBox !== null && hintBox.y > emailBox.y).toBe(true);
});

for (const width of [1470, 390]) {
  test(`更換 Google 帳號 is whole and clear of the Email at ${String(width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await signIn(page);
    await linkedProfile(page, true);

    await page.goto(PROFILE_PATH);

    const section = googleSection(page);
    const button = section.getByRole("button", { name: CHANGE });
    const email = section.getByText(GOOGLE_EMAIL, { exact: true });
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeVisible();
    await expect(email).toBeVisible();
    const fits = await button.evaluate((element) => element.scrollWidth <= element.clientWidth);
    expect(fits).toBe(true);
    const buttonBox = await button.boundingBox();
    const emailBox = await email.boundingBox();
    const sectionBox = await section.boundingBox();
    if (buttonBox === null || emailBox === null || sectionBox === null) {
      throw new Error("the button, the Email or the section is not laid out");
    }
    const apart =
      buttonBox.x >= emailBox.x + emailBox.width ||
      emailBox.x >= buttonBox.x + buttonBox.width ||
      buttonBox.y >= emailBox.y + emailBox.height ||
      emailBox.y >= buttonBox.y + buttonBox.height;
    expect(apart).toBe(true);
    expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(sectionBox.x + sectionBox.width);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
