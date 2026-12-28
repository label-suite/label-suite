/**
 * Locators and steps the member management journeys share
 * (task-members-settings tasks 6.1; design D19): opening the tab, its three
 * cards, the search, the member list's rows, the confirmation, and the
 * invitation link read back from the mail stub. What an unanswered invitation
 * shows is read in both interface languages ({@link INVITATION_WORDS}). Memberships a journey needs
 * before it starts are written with shared/tasks.ts; everything a Scenario is
 * about goes through the real page. Waits are web-first assertions or
 * expect.poll; there is no fixed sleep.
 */
import type { Locator, Page } from "@playwright/test";

import { expect, type Mailbox, type StubMail } from "./fixtures/index.ts";
import { detailHref, detailTab, panelOf, title } from "./task-detail-page.ts";
import type { TestTask } from "./tasks.ts";

/** The member management tab's `tab` value. */
export const MEMBERS_TAB = "&tab=member-management";

/** The three cards from top to bottom. */
export const CARDS = ["加入成員", "目前成員清單", "審核指派"] as const;

/** The member list's columns, in order. */
export const LIST_COLUMNS = [
  "姓名",
  "電子郵件",
  "任務角色",
  "審核負荷",
  "狀態",
  "加入時間",
  "最後活動",
  "操作",
];

/** The search result's columns, in order. */
export const SEARCH_COLUMNS = ["帳號", "姓名", "電子郵件", "目前已在任務數量", "操作"];

export const UPDATED = "成員設定已更新";
export const INVITED = "邀請已寄出，等待對方接受後加入任務";
export const SEARCH_HINT = "請輸入至少 2 個字";
export const SEARCH_EMPTY = "找不到符合的成員。可以改用電子郵件邀請。";
export const LAST_LEADER = "最後一位專案負責人不能停用或移除";
export const INVITE_INVALID = "請輸入有效的電子郵件";
export const INVITE_NOT_SENT = "邀請沒有寄出，請稍後再試。";
export const NO_MAIL = "這個平台沒有設定寄信服務，無法寄送邀請。請改用搜尋加入已有帳號的成員。";

/** The interface languages. */
export const LANGUAGES = ["zh-TW", "en"] as const;

/** An interface language. */
export type Language = (typeof LANGUAGES)[number];

/** What the member list and the dashboard say about an invitation, in each language. */
export const INVITATION_WORDS = {
  "zh-TW": {
    table: "目前成員清單",
    active: "啟用",
    invited: "邀請中",
    expired: "邀請已過期",
    remove: "移除",
    resend: "重寄邀請",
    resent: "邀請已重寄，先前的連結已失效",
    notSent: "邀請沒有寄出，請稍後再試。",
    changed: "這位成員的狀態已經改變，清單已更新。",
    noMail: "這個平台沒有設定寄信服務，無法重寄邀請。",
    linkInvalid: "邀請已失效，請聯絡專案負責人重寄。",
  },
  en: {
    table: "Current members",
    active: "Active",
    invited: "Invited",
    expired: "Invitation expired",
    remove: "Remove",
    resend: "Resend invite",
    resent: "Invitation resent. The previous link no longer works",
    notSent: "The invitation was not sent. Please try again later.",
    changed: "This member's status has changed. The list has been refreshed.",
    noMail: "This platform has no mail service set up, so invitations cannot be resent.",
    linkInvalid: "This invitation is no longer valid. Please ask the project leader to resend it.",
  },
} as const satisfies Record<Language, Record<string, string>>;

/** The two sentences every invitation mail says about its limit. */
export const MAIL_LIMIT = ["這個連結 7 天內有效。", "This link is valid for 7 days."] as const;

/** A task role as the page reads it. */
export type RoleName = "專案負責人" | "審核員" | "標記員";

/** The address of member management of `taskId`, with `extra` appended. */
export function membersHref(taskId: string, extra = ""): string {
  return detailHref(taskId, `${MEMBERS_TAB}${extra}`);
}

/** The member management panel. */
export function membersPanel(page: Page): Locator {
  return panelOf(page, "成員管理");
}

/** One of the three cards, by its title. */
export function card(page: Page, name: (typeof CARDS)[number]): Locator {
  return membersPanel(page)
    .getByRole("region", { name, exact: true })
    .and(page.locator("[data-slot='card']"));
}

/** 「搜尋平台成員」 inside 「加入成員」. */
export function searchEntry(page: Page): Locator {
  return card(page, "加入成員").getByRole("region", { name: "搜尋平台成員", exact: true });
}

/** 「電子郵件邀請」 inside 「加入成員」. */
export function inviteEntry(page: Page): Locator {
  return card(page, "加入成員").getByRole("region", { name: "電子郵件邀請", exact: true });
}

/** The search box. */
export function searchBox(page: Page): Locator {
  return searchEntry(page).getByRole("searchbox", { name: "搜尋平台成員" });
}

/** The search result table. */
export function searchTable(page: Page): Locator {
  return searchEntry(page).getByRole("table", { name: "搜尋平台成員結果" });
}

/** The search result rows (the header row excluded). */
export function searchRows(page: Page): Locator {
  return searchTable(page).locator("tbody tr");
}

/** The role select of an entry. */
export function roleSelect(entry: Locator): Locator {
  return entry.getByRole("combobox", { name: "要指派的任務角色" });
}

/** The invitation Email field. */
export function inviteField(page: Page): Locator {
  return inviteEntry(page).getByRole("textbox", { name: "邀請的電子郵件" });
}

/** 「寄送邀請」. */
export function inviteButton(page: Page): Locator {
  return inviteEntry(page).getByRole("button", { name: "寄送邀請" });
}

/** The line under the invitation field. */
export function inviteError(page: Page): Locator {
  return page.getByTestId("member-invite-error");
}

/** The member list table. */
export function memberTable(page: Page): Locator {
  return card(page, "目前成員清單").getByRole("table", { name: "目前成員清單" });
}

/** The member list's rows (the header row excluded). */
export function memberRows(page: Page): Locator {
  return memberTable(page).locator("tbody tr");
}

/** The member list row of `name` as `role`. */
export function memberRow(page: Page, name: string, role: RoleName): Locator {
  return memberRows(page)
    .filter({ has: page.getByRole("cell", { name, exact: true }) })
    .filter({ has: page.getByText(role, { exact: true }) });
}

/** The member list's rows named `name`, in the interface language on show. */
export function rowsNamed(page: Page, name: string, language: Language): Locator {
  return page
    .getByRole("table", { name: INVITATION_WORDS[language].table, exact: true })
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name, exact: true }) });
}

/** 「重寄邀請」 of `row`, found by its text: its name carries the Email and the role. */
export function resendButton(row: Locator, language: Language): Locator {
  return row.getByRole("button").filter({ hasText: INVITATION_WORDS[language].resend });
}

/** The cells of `row`, left to right. */
export function cellsOf(row: Locator): Locator {
  return row.getByRole("cell");
}

/** A row's button: 「移除」, 「停用」 or 「啟用」, named with the person and role. */
export function rowButton(
  page: Page,
  action: "移除" | "停用" | "啟用",
  name: string,
  role: RoleName,
): Locator {
  return memberTable(page).getByRole("button", {
    name: `${action}${name}（${role}）`,
    exact: true,
  });
}

/** The review assignment table. */
export function assignmentTable(page: Page): Locator {
  return card(page, "審核指派").getByRole("table", { name: "審核指派" });
}

/** The open confirmation. */
export function confirmDialog(page: Page): Locator {
  return page.getByRole("alertdialog");
}

/** The search result row of `name`. */
export function searchRow(page: Page, name: string): Locator {
  return searchRows(page).filter({ has: page.getByRole("cell", { name, exact: true }) });
}

/** The pagination of the member list. */
export function memberPagination(page: Page): Locator {
  return card(page, "目前成員清單").getByRole("navigation", { name: "成員清單分頁" });
}

/** Opens member management of `task` with `extra` and waits until the list is drawn. */
export async function openMembers(page: Page, task: TestTask, extra = ""): Promise<void> {
  await page.goto(membersHref(task.id, extra));
  await expect(title(page)).toHaveText(task.name);
  await expect(detailTab(page, "成員管理")).toHaveAttribute("aria-selected", "true");
  await expect(memberTable(page)).toBeVisible();
}

/** Types `keyword` into the search with `role` chosen and waits for the search to end. */
export async function search(
  page: Page,
  keyword: string,
  role: "審核員" | "標記員" = "標記員",
): Promise<void> {
  await roleSelect(searchEntry(page)).selectOption({ label: role });
  await searchBox(page).fill(keyword);
  await expect(searchTable(page)).not.toHaveAttribute("aria-busy", "true");
}

/** Sends an invitation of `email` as `role` from the page; does not wait for its result. */
export async function sendInvitation(
  page: Page,
  email: string,
  role: "審核員" | "標記員" = "標記員",
): Promise<void> {
  await inviteField(page).fill(email);
  await roleSelect(inviteEntry(page)).selectOption({ label: role });
  await inviteButton(page).click();
}

/** The `taskInvitation` link of `mail`, as a path relative to the base URL. */
export function invitationPath(mail: StubMail): string {
  const found = /https?:\/\/\S+?taskInvitation=[A-Za-z0-9_-]+/.exec(mail.text);
  if (found === null) throw new Error("The mail carries no task invitation link.");
  const url = new URL(found[0]);
  return `${url.pathname}${url.search}`;
}

/** Waits until `email` was sent `count` invitation mails, and returns the newest. */
export async function nthInvitation(
  mailbox: Mailbox,
  email: string,
  count: number,
): Promise<StubMail> {
  await expect
    .poll(async () => (await mailbox.messagesTo(email)).length, { message: "the invitations" })
    .toBe(count);
  const last = (await mailbox.messagesTo(email)).at(-1);
  if (last === undefined) throw new Error("No mail reached the stub.");
  return last;
}

/** Waits for the newest invitation mail sent to `email` and returns it. */
export async function latestInvitation(mailbox: Mailbox, email: string): Promise<StubMail> {
  await expect
    .poll(async () => (await mailbox.messagesTo(email)).length, { message: "an invitation" })
    .toBeGreaterThan(0);
  const all = await mailbox.messagesTo(email);
  const last = all.at(-1);
  if (last === undefined) throw new Error("No mail reached the stub.");
  return last;
}
