/**
 * The verification-link landing page, end to end (spec e2e-testing 「自行註冊旅
 * 程」 Scenario 「從登入頁註冊到進入儀表板」; spec 01-02 「點驗證連結後帳號才建
 * 立」「點驗證連結後直接進儀表板」). The link comes from the mail stub, and only
 * its path and fragment are opened, relative to baseURL.
 */
import { expect, test } from "../shared/fixtures/index.ts";
import {
  newRegistrant,
  registerCard,
  submitRegistration,
  verificationPathIn,
} from "../shared/registration.ts";

const LOGIN_PATH = "/account/login";
const REGISTER_PATH = "/account/register";
const LANDING_PATH = "/dashboard/dashboard";

/** Matches a path on the base URL with no query string. */
function pathIs(pathname: string): RegExp {
  return new RegExp(`^[^?#]*${pathname.replaceAll("/", "\\/")}$`);
}

test("從登入頁註冊、點信裡的連結進入儀表板，再以同一組帳密登入", async ({ page, mailbox }) => {
  const who = newRegistrant();
  await page.goto(LOGIN_PATH);
  await page.getByRole("region", { name: "登入" }).getByRole("link", { name: "前往註冊" }).click();
  await expect(page).toHaveURL(pathIs(REGISTER_PATH));
  await submitRegistration(page, who);
  await expect(registerCard(page).getByRole("heading", { level: 1 })).toHaveText("驗證信已寄出");

  await expect.poll(async () => (await mailbox.messagesTo(who.email)).length).toBe(1);
  const [mail] = await mailbox.messagesTo(who.email);
  const link = verificationPathIn(mail?.text ?? "");
  if (link === null) {
    throw new Error("The verification mail carries no link.");
  }

  await page.goto(link);
  await expect(page.getByText("帳號已建立")).toBeVisible();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  await expect(
    page.getByRole("main").getByRole("heading", { level: 1, name: "儀表板", exact: true }),
  ).toBeVisible();

  await page.getByRole("banner").getByRole("button", { name: "登出" }).click();
  await expect(page).toHaveURL(pathIs(LOGIN_PATH));
  await page.getByLabel("電子郵件").fill(who.email);
  await page.getByLabel("密碼", { exact: true }).fill(who.passphrase);
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));

  // The link was used once; opening it again shows the one-time-link panel.
  await page.goto(link);
  await expect(page.getByText("連結無法使用，請重新申請")).toBeVisible();
  await expect(page.getByRole("link", { name: "重新註冊" })).toHaveAttribute("href", REGISTER_PATH);
});
