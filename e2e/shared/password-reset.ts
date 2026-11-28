/**
 * The forgot-password and set-password pages as the reset journeys use them
 * (reset-password design D14; spec e2e-testing 「重設密碼旅程」「設定密碼頁以測
 * 試資料產生的連結驗證」). New passwords are made up at run time, so no
 * password is written to a data file.
 */
import { randomBytes } from "node:crypto";

import type { Locator, Page } from "@playwright/test";

/** The forgot-password (request) page. */
export const FORGOT_PAGE_PATH = "/account/forgot-password";

/** The set-password page a reset or invite link opens. */
export const RESET_PAGE_PATH = "/account/reset-password";

/** The generic sentence after a request, the same whether or not the Email has an account. */
export const SENT_SENTENCE = "若此電子郵件已註冊，重設連結已寄出，請查收信箱。";

/** The dead-link panel's sentence, in Chinese. */
export const UNUSABLE_SENTENCE = "連結無法使用，請重新申請";

/** A fresh random password that meets the policy (8+ characters, upper, lower, digit). */
export function newPassphrase(): string {
  return `Aa1${randomBytes(12).toString("base64url")}`;
}

/** A fresh Email that no account has. */
export function unknownEmail(): string {
  return `nobody-${randomBytes(6).toString("hex")}@example.com`;
}

/** The forgot-password card, in Chinese. */
export function forgotCard(page: Page): Locator {
  return page.getByRole("region", { name: "忘記密碼" });
}

/** The Email field and the submit button of the forgot-password card, in Chinese. */
export function forgotForm(page: Page) {
  const card = forgotCard(page);
  return {
    email: card.getByLabel("電子郵件"),
    submit: card.getByRole("button", { name: "寄送重設連結" }),
    back: card.getByRole("link", { name: "返回登入" }),
  };
}

/** Types `email` on the forgot-password page and presses 寄送重設連結. */
export async function requestReset(page: Page, email: string): Promise<void> {
  const form = forgotForm(page);
  await form.email.fill(email);
  await form.submit.click();
}

/**
 * The set-password card. Its name is 重設密碼 for a reset link and for every
 * state before the link is confirmed usable, and 設定密碼 for a usable invite
 * link (clarification D24).
 */
export function setPasswordCard(page: Page, name: "重設密碼" | "設定密碼" = "重設密碼"): Locator {
  return page.getByRole("region", { name });
}

/** The two password fields of a set-password card, in Chinese. */
export function setPasswordFields(card: Locator) {
  return {
    first: card.getByLabel("新密碼", { exact: true }),
    confirm: card.getByLabel("確認新密碼", { exact: true }),
  };
}

/** Types `passphrase` into both fields and presses the card's submit button, named `submit`. */
export async function setNewPassword(
  card: Locator,
  passphrase: string,
  submit: "更新密碼" | "設定密碼",
): Promise<void> {
  const fields = setPasswordFields(card);
  await fields.first.fill(passphrase);
  await fields.confirm.fill(passphrase);
  await card.getByRole("button", { name: submit, exact: true }).click();
}

/** Every absolute link in a mail's plain-text body, in order. */
export function linksIn(text: string): URL[] {
  return Array.from(text.matchAll(/https?:\/\/[^\s<>"]+/g), (match) => new URL(match[0]));
}

/**
 * The set-password link in a reset mail's plain-text body, reduced to its path
 * and fragment so the journey opens it relative to baseURL (spec e2e-testing
 * 「位址設定只集中在一處」). Null when the body holds no such link.
 */
export function resetLinkPathIn(text: string): string | null {
  const link = linksIn(text).find((url) => url.pathname === RESET_PAGE_PATH);
  return link === undefined ? null : `${link.pathname}${link.hash}`;
}
