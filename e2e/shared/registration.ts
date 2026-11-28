/**
 * The register page as the self-registration journeys use it (self-register
 * design D14; spec e2e-testing 「自行註冊旅程」). Each journey makes up its own
 * Email and password at run time, so runs and parallel journeys never share
 * one, and no password is written to a data file.
 */
import { randomBytes } from "node:crypto";

import type { Locator, Page } from "@playwright/test";

/** A person signing up, made up for one journey. */
export interface Registrant {
  /** The display name typed into 姓名. */
  name: string;
  /** A fresh Email, different on every run. */
  email: string;
  /** A random password that meets the policy (8+ characters, upper, lower, digit). */
  passphrase: string;
}

/** Makes up a registrant with a fresh Email and a random password. */
export function newRegistrant(): Registrant {
  const tag = randomBytes(6).toString("hex");
  return {
    name: "註冊旅程",
    email: `signup-${tag}@example.com`,
    passphrase: `Aa1${randomBytes(12).toString("base64url")}`,
  };
}

/** The register card, in Chinese. */
export function registerCard(page: Page): Locator {
  return page.getByRole("region", { name: "建立帳號" });
}

/** The four fields and the submit button of the register card, in Chinese. */
export function registerForm(page: Page) {
  const card = registerCard(page);
  return {
    name: card.getByLabel("姓名"),
    email: card.getByLabel("電子郵件"),
    secret: card.getByLabel("密碼", { exact: true }),
    confirm: card.getByLabel("確認密碼", { exact: true }),
    submit: card.getByRole("button", { name: "建立帳號" }),
  };
}

/** Fills the four fields with `who` and presses 建立帳號. */
export async function submitRegistration(
  page: Page,
  who: Pick<Registrant, "name" | "email" | "passphrase">,
): Promise<void> {
  const form = registerForm(page);
  await form.name.fill(who.name);
  await form.email.fill(who.email);
  await form.secret.fill(who.passphrase);
  await form.confirm.fill(who.passphrase);
  await form.submit.click();
}

/** The words of 「驗證信已寄出」 for `email`, the same whether or not it has an account. */
export function sentNoticeText(email: string): string {
  return `我們已經寄了一封信到 ${email}。請打開信件並點裡面的連結，你的帳號會在那時候建立。沒收到的話，看一下垃圾郵件匣。`;
}

/**
 * The verification link in a mail's plain-text body, reduced to its path and
 * fragment so the journey opens it relative to baseURL (spec e2e-testing
 * 「位址設定只集中在一處」). Null when the body holds no such link.
 */
export function verificationPathIn(text: string): string | null {
  const match = /\S*\/account\/verify-email#token=[\w-]+/.exec(text);
  if (match === null) {
    return null;
  }
  const link = new URL(match[0]);
  return `${link.pathname}${link.hash}`;
}
