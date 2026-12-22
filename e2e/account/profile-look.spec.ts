/**
 * The profile's card titles and the sent card's title in the prototype's
 * typeface (#1176; spec design-token-mapping 「個人設定的卡片標題」), measured in a
 * real browser at 1470 and 390 pixels, in both themes and both languages.
 * Real backend, Vite dev server and mail stub.
 */
import { randomBytes } from "node:crypto";

import { createAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { HEADING, expectHeadings, expectOneLine, inEachView } from "../shared/prototype-look.ts";
import { boxOf } from "../shared/task-list-page.ts";

const PROFILE_PATH = "/account/profile";
/** The titles of the profile's cards, top to bottom. */
const CARDS = ["個人資料", "連結 Google 帳號", "偏好設定", "密碼設定", "通知設定"];

test("個人設定的卡片標題：都是襯線體、一樣大，說明仍是無襯線", async ({ page }) => {
  await signIn(page, createAccount());
  await page.goto(PROFILE_PATH);
  const titles = page.locator("main h2");
  await expect(titles).toHaveCount(CARDS.length);
  expect((await titles.allTextContents()).toSorted()).toEqual(CARDS.toSorted());

  await inEachView(page, async () => {
    await expectHeadings(page, page.locator("h1"), 1, HEADING.page);
    await expectHeadings(page, titles, CARDS.length, HEADING.cardSemibold);
    await expectOneLine(page, titles);
  });
  for (const description of await page.locator("main h2 + p").all()) {
    await expect(description).toHaveCSS("font-family", /^Inter/);
  }
});

test("換 Email 後的「驗證信已寄送」是襯線體，下方間距 8px", async ({ page }) => {
  const account = createAccount();
  await signIn(page, account);
  await page.goto(PROFILE_PATH);
  await page.getByRole("button", { name: "變更電子郵件" }).click();
  await page.getByLabel("新電子郵件").fill(`look-${randomBytes(6).toString("hex")}@example.com`);
  await page.getByLabel("現有密碼", { exact: true }).fill(account.passphrase);
  await page.getByRole("button", { name: "下一步" }).click();
  const title = page.getByRole("status").locator("h2");
  await expect(title).toHaveText("驗證信已寄送");

  await inEachView(page, async () => {
    await expectHeadings(page, title, 1, HEADING.sentMail);
    await expectOneLine(page, title);
    const [above, below] = [await boxOf(title), await boxOf(title.locator("+ p"))];
    expect(below.y - (above.y + above.height)).toBeCloseTo(8, 0);
  });
});
