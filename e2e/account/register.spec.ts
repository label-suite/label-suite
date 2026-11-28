/**
 * The register page against the real backend and the mail stub (spec
 * e2e-testing 「自行註冊旅程」; spec 01-02 「送出成功顯示驗證信已寄出」「已有帳
 * 號的 Email 看不出差別」). Following the link in the mail is verify-email.spec.ts.
 */
import { expect, test } from "../shared/fixtures/index.ts";
import {
  newRegistrant,
  registerCard,
  sentNoticeText,
  submitRegistration,
  verificationPathIn,
} from "../shared/registration.ts";
import { readSeederAccount } from "../shared/seeder-account.ts";

const LOGIN_PATH = "/account/login";
const REGISTER_PATH = "/account/register";

/** Matches a path on the base URL with no query string. */
function pathIs(pathname: string): RegExp {
  return new RegExp(`^[^?#]*${pathname.replaceAll("/", "\\/")}$`);
}

test("從登入頁前往註冊，送出後看到驗證信已寄出", async ({ page, mailbox }) => {
  const who = newRegistrant();
  await page.goto(LOGIN_PATH);
  await page.getByRole("region", { name: "登入" }).getByRole("link", { name: "前往註冊" }).click();
  await expect(page).toHaveURL(pathIs(REGISTER_PATH));

  await submitRegistration(page, who);

  await expect(page).toHaveURL(pathIs(REGISTER_PATH));
  const card = registerCard(page);
  await expect(card.getByRole("heading", { level: 1 })).toHaveText("驗證信已寄出");
  await expect(page.getByRole("status")).toHaveText(sentNoticeText(who.email));
  await expect.poll(async () => (await mailbox.messagesTo(who.email)).length).toBe(1);
  const [mail] = await mailbox.messagesTo(who.email);
  expect(verificationPathIn(mail?.text ?? ""), "the mail carries a link").not.toBeNull();
});

test("已有帳號的 Email 送出時畫面相同且信不帶連結", async ({ page, mailbox }) => {
  const existing = readSeederAccount();
  await page.goto(REGISTER_PATH);

  await submitRegistration(page, { ...newRegistrant(), email: existing.email });

  await expect(page).toHaveURL(pathIs(REGISTER_PATH));
  await expect(registerCard(page).getByRole("heading", { level: 1 })).toHaveText("驗證信已寄出");
  await expect(page.getByRole("status")).toHaveText(sentNoticeText(existing.email));
  await expect.poll(async () => (await mailbox.messagesTo(existing.email)).length).toBe(1);
  const [mail] = await mailbox.messagesTo(existing.email);
  expect(mail?.text ?? "").not.toContain("/account/verify-email");
});
