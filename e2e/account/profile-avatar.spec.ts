import type { APIRequestContext, Locator, Page } from "@playwright/test";

import { createAccount, type TestAccount } from "../shared/accounts.ts";
import { avatarPng } from "../shared/avatar-image.ts";
import { expect, test } from "../shared/fixtures/index.ts";

const profilePath = "/account/profile";
const profileApi = "/api/v1/current-profile";
const avatarApi = "/api/v1/current-profile-avatar";
const section = (page: Page) => page.getByRole("region", { name: /^(個人資料|Profile)$/ });
const preview = (page: Page) => page.getByTestId("avatar-preview");
const sidebar = (page: Page) =>
  page.getByRole("banner").getByRole("link", { name: /^(前往個人設定|Go to Profile)$/i });
const picker = (page: Page) =>
  section(page).getByRole("button", { name: /上傳大頭照|Upload avatar/ });
const save = (page: Page) => section(page).getByRole("button", { name: /^(儲存|Save)$/ });
const remove = (page: Page) => section(page).getByRole("button", { name: /移除頭像|Remove photo/ });
test.use({ trace: "off" });

// Wait for any route handler that is still calling route.fetch() before the page closes, so the
// test never ends with "route.fetch: Test ended". A hook runs even when an assertion threw.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

async function signIn(page: Page, account = createAccount()) {
  await page.goto("/account/login");
  await page.getByLabel(/^(電子郵件|Email)$/).fill(account.email);
  await page.getByLabel(/^(密碼|Password)$/).fill(account.passphrase);
  await page.getByRole("button", { name: /^(登入|Sign In)$/ }).click();
  await expect(page).toHaveURL(/\/dashboard\/dashboard$/);
  await page.goto(profilePath);
  await expect(section(page)).toBeVisible();
  return account;
}

async function selectFile(page: Page, file: { name: string; mimeType: string; buffer: Buffer }) {
  const choosing = page.waitForEvent("filechooser");
  await picker(page).focus();
  await picker(page).press("Space");
  await (await choosing).setFiles(file);
}

async function choosePng(page: Page, width: number) {
  await selectFile(page, { name: "avatar.png", mimeType: "image/png", buffer: avatarPng(width) });
  await hasImage(preview(page), width);
}

async function hasImage(container: Locator, width: number) {
  const img = container.locator("img");
  await expect(img).toHaveAttribute("src", /^blob:/);
  await expect.poll(() => img.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(width);
}

async function saveAvatar(page: Page) {
  const saving = page.waitForResponse(
    (r) => r.request().method() === "PUT" && new URL(r.url()).pathname === avatarApi,
  );
  await save(page).click();
  const response = await saving;
  expect(response.status()).toBe(200);
  await expect(save(page)).toBeEnabled();
  return response;
}

async function savedImage(page: Page, width: number) {
  await choosePng(page, width);
  await saveAvatar(page);
  await hasImage(preview(page), width);
  await hasImage(sidebar(page), width);
}

async function relogin(page: Page, account: TestAccount) {
  await page
    .getByRole("banner")
    .getByRole("button", { name: /^(登出|Sign out)$/ })
    .click();
  await expect(page).toHaveURL(/\/account\/login$/);
  await signIn(page, account);
}

test("[01-04-S11] saving a selected picture updates the profile and sidebar together", async ({
  page,
}) => {
  const account = await signIn(page);
  const upload = picker(page);
  await upload.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(upload).toBeFocused();
  await expect(upload).toHaveCSS("outline-style", "solid");
  await expect(upload).toHaveCSS("outline-width", "2px");
  await choosePng(page, 37);
  await expect(sidebar(page).locator("img")).toHaveCount(0);
  await section(page).getByLabel("姓名").fill("Avatar Member");
  await section(page).getByLabel("聯絡方式").fill("Contact 37");
  await saveAvatar(page);
  await hasImage(preview(page), 37);
  await hasImage(sidebar(page), 37);
  await expect(sidebar(page)).toContainText("Avatar Member");
  await page.reload();
  await hasImage(preview(page), 37);
  await relogin(page, account);
  await hasImage(preview(page), 37);
  await hasImage(sidebar(page), 37);
  await expect(section(page).getByLabel("聯絡方式")).toHaveValue("Contact 37");
});

async function invalidFile(page: Page, oversized: boolean) {
  await signIn(page);
  const sent: string[] = [];
  page.on("request", (request) => {
    if (["PUT", "PATCH"].includes(request.method())) sent.push(request.method());
  });
  const jpeg = await page.evaluate(
    () => document.createElement("canvas").toDataURL("image/jpeg").split(",")[1] ?? "",
  );
  const file = oversized
    ? {
        name: "large.jpg",
        mimeType: "image/jpeg",
        buffer: Buffer.concat([
          Buffer.from(jpeg, "base64"),
          Buffer.alloc(6 * 1024 * 1024 - Buffer.from(jpeg, "base64").length),
        ]),
      }
    : {
        name: "pixel.gif",
        mimeType: "image/gif",
        buffer: Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64"),
      };
  await selectFile(page, file);
  await expect(
    section(page).getByText("檔案格式或大小不符：請選擇 JPG、PNG 或 WebP，且不超過 5 MB"),
  ).toBeVisible();
  await expect(save(page)).toBeDisabled();
  await section(page).getByLabel("姓名").press("Enter");
  await page
    .getByRole("banner")
    .getByRole("button", { name: /切換語言/ })
    .click();
  await expect(
    section(page).getByText("Invalid file: choose a JPG, PNG or WebP up to 5 MB"),
  ).toBeVisible();
  await expect(section(page).getByText("JPG, PNG, or WebP — max 5 MB")).toBeVisible();
  await expect(save(page)).toBeDisabled();
  expect(sent).toEqual([]);
}
test("[01-04-S12] a GIF prevents submission", async ({ page }) => {
  await invalidFile(page, false);
});
test("[01-04-S13] an oversized JPG prevents submission", async ({ page }) => {
  await invalidFile(page, true);
});

test("[01-04-S14] reloading discards only the newly selected picture", async ({ page }) => {
  await signIn(page);
  await savedImage(page, 17);
  await choosePng(page, 31);
  await hasImage(sidebar(page), 17);
  await page.reload();
  await hasImage(preview(page), 17);
  await hasImage(sidebar(page), 17);
});

test("[01-04-S15] saving a removal restores initials in both places", async ({ page }) => {
  const account = await signIn(page);
  await savedImage(page, 17);
  await remove(page).click();
  await expect(preview(page)).toHaveText("王");
  await hasImage(sidebar(page), 17);
  await saveAvatar(page);
  await expect(sidebar(page).locator("img")).toHaveCount(0);
  await expect(sidebar(page).locator("span[aria-hidden=true]")).toHaveText("王");
  await page.reload();
  await expect(preview(page)).toHaveText("王");
  await relogin(page, account);
  await expect(preview(page)).toHaveText("王");
  await expect(sidebar(page).locator("img")).toHaveCount(0);
});

test("[01-04-S16] reloading discards an unsaved removal", async ({ page }) => {
  await signIn(page);
  await savedImage(page, 19);
  await remove(page).click();
  await expect(preview(page).locator("img")).toHaveCount(0);
  await hasImage(sidebar(page), 19);
  await page.reload();
  await hasImage(preview(page), 19);
  await hasImage(sidebar(page), 19);
});

test("[01-04-S62] a long image is cropped proportionally across profile layouts", async ({
  page,
}) => {
  await signIn(page);
  await savedImage(page, 497);
  for (const language of ["zh-TW", "en"]) {
    if (language === "en") {
      await page.setViewportSize({ width: 1470, height: 900 });
      await page
        .getByRole("button", { name: /切換語言/ })
        .first()
        .click();
    }
    for (const width of [1470, 768, 767, 600, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await hasImage(preview(page), 497);
      const img = preview(page).locator("img");
      await expect(img).toHaveCSS("object-fit", "cover");
      await expect(img).toHaveCSS("object-position", "50% 50%");
      expect(await img.evaluate((node: HTMLImageElement) => node.naturalHeight)).toBe(1);
      expect(await picker(page).boundingBox()).toMatchObject({ width: 72, height: 72 });
      if (width >= 768) {
        await hasImage(sidebar(page), 497);
        expect(await sidebar(page).locator("span[aria-hidden=true]").boundingBox()).toMatchObject({
          width: 40,
          height: 40,
        });
      } else {
        await expect(sidebar(page)).toHaveCount(0);
      }
      const hint = section(page).getByText(
        language === "en" ? "JPG, PNG, or WebP — max 5 MB" : "JPG, PNG 或 WebP，上限 5 MB",
      );
      const [circle, action, description] = await Promise.all([
        picker(page).boundingBox(),
        remove(page).boundingBox(),
        hint.boundingBox(),
      ]);
      if (!circle || !action || !description)
        throw new Error("Expected the avatar controls to be visible");
      expect(description.x).toBeGreaterThan(circle.x + circle.width);
      expect(action.y + action.height).toBeLessThanOrEqual(description.y);
      expect(
        Math.abs(description.y + description.height - circle.y - circle.height),
      ).toBeLessThanOrEqual(1);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(0);
    }
  }
});

/** Lets a test resume the response only after the second session is ready. */
function barrier<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<T>((ready, failed) => {
    resolve = ready;
    reject = failed;
  });
  return { promise, resolve, reject };
}

async function persistedProfile(request: APIRequestContext, origin: string) {
  const result = await request.get(origin + profileApi);
  expect(result.status()).toBe(200);
  const body = (await result.json()) as {
    data: { name: string; contactInfo: string; avatarUrl: string };
  };
  const { name, contactInfo, avatarUrl } = body.data;
  expect(avatarUrl).toMatch(/^\/api\/v1\/current-profile-avatar\?v=[a-f0-9]{64}$/);
  const image = await request.get(origin + avatarUrl);
  expect(image.status()).toBe(200);
  expect((await image.body()).equals(avatarPng(47))).toBe(true);
  return { name, contactInfo, avatarUrl };
}

for (const method of ["PATCH", "PUT"] as const) {
  test(`a pending ${method} is cancelled when another disposable account signs in during refresh`, async ({
    page,
  }) => {
    const b = await signIn(page);
    await section(page).getByLabel("聯絡方式").fill("B contact");
    await savedImage(page, 47);
    await page.getByRole("banner").getByRole("button", { name: "登出", exact: true }).click();
    await expect(page).toHaveURL(/\/account\/login$/);
    await signIn(page);
    await section(page).getByLabel("姓名").fill("A draft");
    await section(page).getByLabel("聯絡方式").fill("A contact");
    if (method === "PUT") await choosePng(page, 23);

    // Hold A's real refusal until B's normal sign-in completes. Stop any unexpected retry at
    // the browser boundary so this regression check can never write A's draft to B.
    const context = page.context();
    await context.clearCookies({ name: "__Host-ls_at" });
    const endpoint = method === "PUT" ? avatarApi : profileApi;
    const refused = barrier<string>();
    const resume = barrier<void>();
    let writes = 0;
    await page.route("**" + endpoint, async (route) => {
      if (route.request().method() !== method) return route.continue();
      writes++;
      if (writes > 1) return route.abort();
      const response = await route.fetch();
      if (response.status() !== 401) {
        refused.reject(new Error("Expected the original session's write to require a refresh."));
        return route.fulfill({ response });
      }
      refused.resolve(new URL(route.request().url()).origin);
      await resume.promise;
      return route.fulfill({ response });
    });
    await save(page).click();
    const origin = await refused.promise;
    try {
      const login = await context.request.post(origin + "/api/v1/sessions", {
        data: { email: b.email, password: b.passphrase },
      });
      expect(login.status()).toBe(201);
      const before = await persistedProfile(context.request, origin);
      expect(before).toMatchObject({ name: b.name, contactInfo: "B contact" });
      const refresh = page.waitForResponse(
        (r) => new URL(r.url()).pathname === "/api/v1/session-refreshes",
      );
      resume.resolve();
      expect((await refresh).ok()).toBe(true);
      await expect(save(page)).toBeEnabled();
      expect(writes).toBe(1);
      expect(await persistedProfile(context.request, origin)).toEqual(before);
      await page.reload();
      await hasImage(preview(page), 47);
      await expect(section(page).getByLabel("聯絡方式")).toHaveValue("B contact");
    } finally {
      resume.resolve();
    }
  });
}

for (const method of ["PATCH", "PUT"] as const) {
  test(`the first ${method} from an old form is never sent once another account signed in on another tab, whose profile stays`, async ({
    page,
  }) => {
    const context = page.context();
    const profileRead = page.waitForResponse(
      (r) => new URL(r.url()).pathname === profileApi && r.ok(),
    );
    const b = await signIn(page, createAccount({ name: "Second member" }));
    const origin = new URL((await profileRead).url()).origin;
    await section(page).getByLabel("聯絡方式").fill("B contact");
    await savedImage(page, 47);
    const original = await persistedProfile(context.request, origin);
    expect(original).toMatchObject({ name: b.name, contactInfo: "B contact" });
    await page.getByRole("banner").getByRole("button", { name: "登出", exact: true }).click();
    await expect(page).toHaveURL(/\/account\/login$/);

    await signIn(page, createAccount({ name: "Form owner" }));
    const session = await context.request.get(origin + "/api/v1/current-session");
    expect(session.status()).toBe(200);
    const {
      data: {
        user: { id: owner },
      },
    } = (await session.json()) as { data: { user: { id: string } } };
    await section(page).getByLabel("姓名").fill("Pending name");
    await section(page).getByLabel("聯絡方式").fill("Pending contact");
    if (method === "PUT") await choosePng(page, 23);
    const other = await context.newPage();
    await other.goto("/dashboard/dashboard");
    await other.getByRole("banner").getByRole("button", { name: "登出", exact: true }).click();
    await expect(other).toHaveURL(/\/account\/login$/);
    await signIn(other, b);
    await expect(section(page).getByLabel("姓名")).toHaveValue("Pending name");

    // The platform refuses such a write by itself, whatever a page sends.
    const endpoint = method === "PATCH" ? profileApi : avatarApi;
    const fields = { name: "Pending name", contactInfo: "Pending contact" };
    const cookies = await context.cookies();
    const headers = {
      "X-Expected-Account-Id": owner,
      "X-CSRF-Token": cookies.find(({ name }) => name === "__Host-ls_csrf")?.value ?? "",
    };
    const refused =
      method === "PATCH"
        ? await context.request.patch(origin + endpoint, { headers, data: fields })
        : await context.request.put(origin + endpoint, {
            headers,
            multipart: { ...fields, avatarAction: "remove" },
          });
    expect(refused.status()).toBe(403);
    expect(await refused.json()).toMatchObject({ code: "PERMISSION_DENIED" });

    // The page asks who is signed in before it sends anything, and starts anew as that account.
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET") writes.push(`${request.method()} ${request.url()}`);
    });
    await save(page).click();

    await expect(page.locator("[data-slot='toast']")).toHaveText(
      "已改用另一個帳號登入。上一個帳號還沒送出的內容已經清掉。",
    );
    await expect(section(page).getByLabel("姓名")).toHaveValue(b.name);
    await expect(section(page).getByLabel("聯絡方式")).toHaveValue(original.contactInfo);
    await hasImage(preview(page), 47);
    await expect(page.getByText("Pending", { exact: false })).toHaveCount(0);
    expect(writes).toEqual([]);
    expect(await persistedProfile(context.request, origin)).toEqual(original);
  });
}
