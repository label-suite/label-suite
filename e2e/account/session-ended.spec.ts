/**
 * A sign-in that ends while the platform is open (session-expired; spec 01-05
 * §登入狀態能撐多久, §不能通行的登入狀態不說明原因), in a real browser against the
 * real backend. No answer is replaced: the helper script ages or revokes the
 * session in the database, and the platform itself refuses it and says why.
 *
 * A sign-in that timed out has also passed in the browser, which drops each
 * cookie at the end the platform gave it (`outliveSignIn`). Without the refresh
 * cookie that is kept 30 days longer, nobody could say that it expired, and the
 * two journeys of a timed-out sign-in fail.
 */
import type { Page } from "@playwright/test";

import {
  ageSessions,
  outliveSignIn,
  revokeSessions,
  type TestAccount,
} from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, SIGN_IN_PATH, pathIs, signIn } from "../shared/fixtures/roles.ts";
import { detailHref } from "../shared/task-detail-page.ts";
import { LIST_PATH, listHeading, member } from "../shared/task-list-page.ts";
import { createTask, journeyTag, type TestTask } from "../shared/tasks.ts";

/** The attribute the page's own watch leaves on the document once 「重試」 was drawn. */
const RETRY_DRAWN = "data-journey-retry-drawn";

/** Signs in and changes the interface to English. */
async function signInInEnglish(page: Page, account: TestAccount): Promise<void> {
  await signIn(page, account);
  await page.getByRole("button", { name: /ZH/ }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
}

/** A task `account` leads. */
function ledTask(account: TestAccount): TestTask {
  return createTask({
    creator: account,
    name: `登入結束 ${journeyTag()}`,
    members: [{ account, role: "project_leader" }],
  });
}

/** Marks the document as soon as a retry button is drawn, however short. */
async function watchForRetry(page: Page): Promise<void> {
  await page.evaluate((mark) => {
    const look = () => {
      const words = [...document.querySelectorAll("button")].map((each) => each.textContent);
      if (words.some((word) => /^(Retry|Try again|重試)$/.test(word.trim()))) {
        document.documentElement.setAttribute(mark, "true");
      }
    };
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true });
    look();
  }, RETRY_DRAWN);
}

test("[01-05-S06][01-05-S27] 任務列表用到一半滿 90 天: 搜尋時回到登入頁，英文那句說明已過期", async ({
  page,
  context,
}) => {
  const account = member();
  const task = ledTask(account);
  await signInInEnglish(page, account);
  await page.goto(LIST_PATH);
  await expect(page.getByRole("link", { name: task.name, exact: true })).toBeVisible();
  ageSessions(account.email, 90, 0);
  await outliveSignIn(context);

  await page.getByRole("searchbox").fill("登入");

  await expect(page).toHaveURL(pathIs(SIGN_IN_PATH));
  await expect(page.getByRole("alert")).toHaveText("Session expired, please sign in again");
  expect(new URL(page.url()).search).toBe("");
});

test("[01-05-S07] 閒置超過 7 天後重新開啟平台: 回到登入頁說明已過期，重新整理後沒有", async ({
  page,
  context,
}) => {
  const account = member();
  await signIn(page, account);
  await page.close();
  ageSessions(account.email, 8, 8);
  await outliveSignIn(context);

  const reopened = await context.newPage();
  await reopened.goto("/");

  await expect(reopened).toHaveURL(pathIs(SIGN_IN_PATH));
  await expect(reopened.getByRole("alert")).toHaveText("登入已過期，請重新登入");

  await reopened.reload();
  await expect(reopened.getByRole("region", { name: "登入", exact: true })).toBeVisible();
  await expect(reopened.getByRole("alert")).toHaveCount(0);
});

test("[01-05-S28] 任務詳情用到一半登入狀態被撤銷: 點設定直接到登入頁，沒有出現重試，重新登入後照常使用", async ({
  page,
}) => {
  const account = member();
  const task = ledTask(account);
  await signInInEnglish(page, account);
  await page.goto(detailHref(task.id));
  await expect(page.getByRole("heading", { level: 1, name: task.name })).toBeVisible();
  await watchForRetry(page);
  revokeSessions(account.email);

  await page.getByRole("tab", { name: "Settings", exact: true }).click();

  await expect(page).toHaveURL(pathIs(SIGN_IN_PATH));
  await expect(page.getByRole("alert")).toHaveText("Authentication failed, please sign in");
  await expect(page.locator("html")).not.toHaveAttribute(RETRY_DRAWN);

  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.passphrase);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  await page.goto(LIST_PATH);
  await expect(listHeading(page, "Task List")).toBeVisible();
  await expect(page.getByRole("link", { name: task.name, exact: true })).toBeVisible();
});
