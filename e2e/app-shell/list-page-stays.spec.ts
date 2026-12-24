/**
 * The list pages keep the person's place while they search and page (change
 * list-page-stays-mounted; #1395; spec workspace-tabs 「只換內容時頁面留著」).
 * Typed the way a person types: a gap after every key, one of them longer
 * than the 0.3 s the search waits, and the next letter only once the address
 * has changed, so the words fall across the moment the search is applied.
 * What must never appear is recorded from the first key to the last, not
 * looked for at the end. Nothing here is particular to one browser engine.
 * Waits are web-first assertions; a slow answer is held until the journey
 * lets it go, never by a fixed sleep.
 */
import { randomBytes } from "node:crypto";

import type { Page } from "@playwright/test";

import { createAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { title } from "../shared/task-detail-page.ts";
import {
  DESKTOP,
  listHeading,
  listUrl,
  mainNav,
  member,
  openList,
  rowOf,
  table,
  tabTitles,
} from "../shared/task-list-page.ts";
import { inviteField, membersHref } from "../shared/task-members.ts";
import { addInvitations, createTask, createTasks } from "../shared/tasks.ts";

test.describe.configure({ timeout: 120_000 });

const TASKS_API = "/api/v1/tasks";
const USERS_PATH = "/admin/user-management";

/** The gap after each key; far below the pause after which a search is applied. */
const KEY_GAP = { delay: 70 };
/** How long the address may take to follow; it answers at once, so the next key falls right after. */
const APPLIED = { timeout: 10_000 };

/** What the page showed between {@link record} and its answer. */
interface Seen {
  /** Every level-1 heading and status line. */
  words: string[];
  /** Every vertical scroll position. */
  scrolls: number[];
}

/** Records, from now on, what must not flash by; the returned function reads it. */
async function record(page: Page): Promise<() => Promise<Seen>> {
  await page.evaluate(() => {
    // Kept on the document element, outside what the observer watches.
    const kept = document.documentElement.dataset;
    const words = new Set<string>();
    const scrolls = new Set<number>([window.scrollY]);
    const note = () => {
      for (const each of document.querySelectorAll("h1, [role='status']")) {
        const text = each.textContent.trim();
        if (text !== "") words.add(text);
      }
      kept.words = JSON.stringify([...words]);
      kept.scrolls = JSON.stringify([...scrolls]);
    };
    note();
    new MutationObserver(note).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    window.addEventListener("scroll", () => {
      scrolls.add(window.scrollY);
      note();
    });
  });
  return () =>
    page.evaluate(() => {
      const { words = "[]", scrolls = "[]" } = document.documentElement.dataset;
      return { words: JSON.parse(words) as string[], scrolls: JSON.parse(scrolls) as number[] };
    });
}

/** Holds every read of the task list that carries a keyword until it is let go. */
async function holdSearches(page: Page): Promise<() => void> {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname === TASKS_API && url.searchParams.has("keyword"),
    async (route) => {
      await held;
      await route.continue();
    },
  );
  return release;
}

test("打字時頁面留著: every letter, the focus and the scroll position stay", async ({ page }) => {
  const leader = member("打字旅程");
  const members = [{ account: leader, role: "project_leader" as const }];
  createTasks({ creator: leader, name: "news item", count: 25, members });
  const [other] = createTasks({ creator: leader, name: "zebra", members });
  if (other === undefined) throw new Error("no other task");
  await page.setViewportSize({ width: DESKTOP.width, height: 600 });
  await signIn(page, leader);
  await openList(page);
  await expect(rowOf(page, other.name)).toBeVisible();
  const tabs = await tabTitles(page);
  const box = page.getByRole("searchbox");
  await box.click();
  await page.evaluate(() => {
    window.scrollTo(0, 60);
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(60);
  const release = await holdSearches(page);
  const seen = await record(page);

  await page.keyboard.type("new", KEY_GAP);
  await page.waitForURL(listUrl("?keyword=new"), APPLIED);
  await page.keyboard.type("s ", KEY_GAP);
  await page.waitForURL(listUrl("?keyword=news"), APPLIED);
  await page.keyboard.type("item", KEY_GAP);
  await expect(box).toHaveValue("news item");
  await expect(box).toBeFocused();
  // No answer yet: the old rows are still there and say that newer ones are coming.
  await expect(rowOf(page, other.name)).toBeVisible();
  await expect(table(page)).toHaveAttribute("aria-busy", "true");
  release();

  await expect(page).toHaveURL(listUrl("?keyword=news+item"));
  await expect(rowOf(page, other.name)).toHaveCount(0);
  await expect(rowOf(page, "news item 25").or(rowOf(page, "news item 01")).first()).toBeVisible();
  await expect(box).toHaveValue("news item");
  await expect(box).toBeFocused();
  await expect(table(page)).not.toHaveAttribute("aria-busy", "true");
  const { words, scrolls } = await seen();
  expect(words).not.toContain("載入中");
  expect(scrolls).toEqual([60]);
  expect(await tabTitles(page)).toEqual(tabs);
});

test("結尾的空白留著: the address has none, the next word is not stuck to the last", async ({
  page,
}) => {
  const leader = member("空白旅程");
  const members = [{ account: leader, role: "project_leader" as const }];
  createTasks({ creator: leader, name: "news item", members });
  await page.setViewportSize(DESKTOP);
  await signIn(page, leader);
  await openList(page);
  const box = page.getByRole("searchbox");
  await box.click();

  await page.keyboard.type("news ", KEY_GAP);
  await expect(page).toHaveURL(listUrl("?keyword=news"));
  await expect(rowOf(page, "news item")).toBeVisible();
  await expect(box).toHaveValue("news ");

  await page.keyboard.type("i", KEY_GAP);
  await expect(page).toHaveURL(listUrl("?keyword=news+i"));
  await expect(box).toHaveValue("news i");
  await expect(box).toBeFocused();
});

test("用鍵盤換到最後一頁: focus on the page number, the view does not jump", async ({ page }) => {
  const leader = member("換頁旅程");
  const members = [{ account: leader, role: "project_leader" as const }];
  createTasks({ creator: leader, name: "paged task", count: 40, members });
  await page.setViewportSize(DESKTOP);
  await signIn(page, leader);
  await openList(page);
  const next = page.getByRole("button", { name: "下一頁" });
  await next.scrollIntoViewIfNeeded();
  await next.focus();
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(0);
  const seen = await record(page);

  await page.keyboard.press("Enter");

  await expect(page).toHaveURL(listUrl("?page=2"));
  await expect(table(page)).not.toHaveAttribute("aria-busy", "true");
  await expect(next).toBeDisabled();
  await expect(page.getByRole("button", { name: "2", exact: true })).toBeFocused();
  const { words, scrolls } = await seen();
  expect(words).not.toContain("載入中");
  expect(scrolls).toEqual([before]);
});

test("在列表按上一頁離開又被導回: the list is back at its page, the dashboard never shows", async ({
  page,
}) => {
  const leader = member("上一頁旅程");
  const members = [{ account: leader, role: "project_leader" as const }];
  createTasks({ creator: leader, name: "paged task", count: 21, members });
  await page.setViewportSize(DESKTOP);
  await signIn(page, leader);
  await mainNav(page).getByRole("link", { name: "任務管理" }).click();
  await expect(listHeading(page)).toBeVisible();
  await page.getByRole("button", { name: "下一頁" }).click();
  await expect(page).toHaveURL(listUrl("?page=2"));
  const seen = await record(page);

  await page.goBack();

  await expect(page).toHaveURL(listUrl("?page=2"));
  await expect(listHeading(page)).toBeVisible();
  await expect(table(page).locator("tbody tr[data-task-id]")).toHaveCount(1);
  const { words } = await seen();
  expect(words).not.toContain("儀表板");
  expect(await tabTitles(page)).toEqual(["儀表板", "任務列表"]);
  // The page that came back takes typing like any other.
  await page.getByRole("searchbox").click();
  await page.keyboard.type("paged", KEY_GAP);
  await expect(page).toHaveURL(listUrl("?keyword=paged"));
  await expect(page.getByRole("searchbox")).toHaveValue("paged");

  // Letters the search has not applied yet stay as well, on a list opened from the dashboard again.
  await mainNav(page).getByRole("link", { name: "儀表板" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "儀表板" })).toBeVisible();
  await mainNav(page).getByRole("link", { name: "任務管理" }).click();
  await page.getByRole("button", { name: "下一頁" }).click();
  await expect(page).toHaveURL(listUrl("?page=2"));
  const strip = await tabTitles(page);
  const box = page.getByRole("searchbox");
  await box.click();
  await page.keyboard.type("pag");
  await page.goBack();
  await expect(box).toHaveValue("pag");
  await expect(box).toBeFocused();
  await expect(page).toHaveURL(listUrl("?keyword=pag"));
  await expect(box).toHaveValue("pag");
  expect(await tabTitles(page)).toEqual(strip);
});

test("使用者管理打字: every letter and the focus stay", async ({ page }) => {
  const tag = randomBytes(4).toString("hex");
  const found = createAccount({ name: `${tag} lin mei` });
  const admin = createAccount({ name: "打字的管理員", role: "super_admin" });
  await page.setViewportSize(DESKTOP);
  await signIn(page, admin);
  await page.goto(USERS_PATH);
  const accounts = page.getByRole("table", { name: "使用者列表" });
  await expect(accounts).toBeVisible();
  const box = page.getByRole("searchbox");
  await box.click();
  const seen = await record(page);

  await page.keyboard.type(tag, KEY_GAP);
  await page.waitForURL((url) => url.searchParams.get("q") === tag, APPLIED);
  await page.keyboard.type(" lin", KEY_GAP);

  await expect(page).toHaveURL((url) => url.searchParams.get("q") === `${tag} lin`);
  await expect(accounts.getByRole("row").filter({ hasText: found.email })).toBeVisible();
  await expect(accounts.locator("tbody tr")).toHaveCount(1);
  await expect(box).toHaveValue(`${tag} lin`);
  await expect(box).toBeFocused();
  expect((await seen()).words).not.toContain("載入中");
});

test("成員清單換頁不掉邀請 Email", async ({ page }) => {
  const leader = member("成員換頁旅程");
  const task = createTask({
    creator: leader,
    name: `成員換頁 ${randomBytes(4).toString("hex")}`,
    members: [{ account: leader, role: "project_leader" }],
  });
  const emails = Array.from(
    { length: 21 },
    (_, index) => `invited-${randomBytes(4).toString("hex")}-${String(index)}@example.com`,
  );
  addInvitations(task.id, emails, "annotator");
  await page.setViewportSize(DESKTOP);
  await signIn(page, leader);
  await page.goto(membersHref(task.id));
  await expect(title(page)).toHaveText(task.name);
  await inviteField(page).click();
  await page.keyboard.type("someone@example.com", KEY_GAP);
  const pages = page.getByRole("navigation", { name: "成員清單分頁" });

  await pages.getByRole("button", { name: "下一頁" }).focus();
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL((url) => url.searchParams.get("mm_page") === "2");
  await expect(pages).toContainText("第 2 / 2 頁");
  await expect(inviteField(page)).toHaveValue("someone@example.com");
  await expect(pages.getByRole("button", { name: "2", exact: true })).toBeFocused();
});
