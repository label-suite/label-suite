/**
 * Back twice from the dashboard to two public pages (public-route-redirect
 * task 2.1; spec auth-guard 「連按兩次上一頁也會進儀表板」), in a real browser
 * against the real back end. The second Back has to arrive after the first
 * page has sent the visitor on and before that is drawn. That gap is a few
 * milliseconds, so the page itself presses it there and draws nothing until it
 * has arrived; nothing waits for a time.
 */
import type { Page } from "@playwright/test";

import { createAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";

const DASHBOARD = "/dashboard/dashboard";
const ARMED = "e2e:back-in-the-gap";

/**
 * From the next page load on, presses Back once, as the browser's entry becomes
 * the dashboard's. React draws from a message it sends itself, so those are
 * kept until the browser has arrived. The hook takes itself away before Back,
 * and the messages go their usual way after it.
 */
async function pressBackAtTheRedirect(page: Page): Promise<void> {
  await page.addInitScript(
    ({ armed, target }) => {
      if (window.sessionStorage.getItem(armed) === null) return;
      const replace = window.history.replaceState;
      const post = MessagePort.prototype.postMessage;
      const kept: (() => void)[] = [];
      const holdDrawing = () => {
        MessagePort.prototype.postMessage = function (...message: [unknown]) {
          kept.push(() => {
            post.apply(this, message);
          });
        };
        window.addEventListener(
          "popstate",
          () => {
            MessagePort.prototype.postMessage = post;
            for (const send of kept) send();
          },
          { once: true },
        );
      };
      window.history.replaceState = function (...entry: Parameters<History["replaceState"]>) {
        replace.apply(this, entry);
        if (window.location.pathname !== target) return;
        window.history.replaceState = replace;
        window.sessionStorage.setItem(armed, "pressed");
        holdDrawing();
        window.history.back();
      };
    },
    { armed: ARMED, target: DASHBOARD },
  );
  await page.evaluate((armed) => {
    window.sessionStorage.setItem(armed, "armed");
  }, ARMED);
}

test("連按兩次上一頁也會進儀表板: the second Back overtakes the first redirect", async ({
  page,
}) => {
  await page.goto("/account/login");
  await page.getByRole("link", { name: "前往註冊" }).click();
  await expect(page).toHaveURL(/\/account\/register$/);
  // Signed in from another tab of the browser, so that both public pages stay in this one's history.
  const other = await page.context().newPage();
  await signIn(other, createAccount({ name: "連按兩次上一頁" }));
  await other.close();
  await page.goto(DASHBOARD);
  const dashboard = page.getByRole("heading", { level: 1, name: "儀表板" });
  await expect(dashboard).toBeVisible();
  await pressBackAtTheRedirect(page);

  await page.goBack();

  await expect
    .poll(() => page.evaluate((armed) => window.sessionStorage.getItem(armed), ARMED))
    .toBe("pressed");
  await expect(dashboard).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${DASHBOARD}$`));
  await expect(page.getByLabel("密碼", { exact: true })).toHaveCount(0);
});
