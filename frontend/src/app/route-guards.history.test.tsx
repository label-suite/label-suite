/**
 * A guard on two history entries in a row (public-route-redirect design D1 to
 * D3): Back may arrive when the router has sent the visitor on already and
 * React has not drawn it yet. The two entries then share one guard on screen,
 * and the second has to be sent on as well. The app's own router, guards and
 * shell on jsdom's history; MSW only says who is signed in.
 */
import { act, render, screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { StrictMode } from "react";
import { NavigationType } from "react-router";
import { describe, expect, it, vi } from "vitest";

import type { SessionUserData } from "@/api/generated/label-suite.schemas";
import { dismissToast, getToastSnapshot } from "@/features/app-shell/toast-store";
import {
  DASHBOARD_HREF,
  PROFILE_HREF,
  TASK_LIST_HREF,
  USER_MANAGEMENT_HREF,
} from "@/lib/route-paths";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import { SPEC_MEMBER, signedInHandler, signedOutHandlers } from "@/test/session-fixtures";

import { App } from "./app";
import { createQueryClient } from "./query-client";
import { createAppRouter, type AppRouter } from "./router";
import { address, leave, reached, titled } from "./tab-history.test-helper";

const LOGIN = "/account/login";
const REGISTER = "/account/register";

/** The browser's page: one router, as a page load makes one. */
interface PageLoad {
  /** Its router. */
  router: AppRouter;
  /** The paths the router was sent on to, in order. */
  sentTo: string[];
}

/** Loads the page the browser stands on; `strict` runs every effect twice. */
function loadPage({ backInTheGap = false, strict = false } = {}): PageLoad {
  const router = createAppRouter();
  const sentTo: string[] = [];
  let armed = backInTheGap;
  // Before the app subscribes: the router tells the first listener first.
  router.subscribe(({ location, historyAction }) => {
    if (
      historyAction !== NavigationType.Replace ||
      address() !== location.pathname + location.search
    )
      return;
    sentTo.push(location.pathname);
    if (!armed) return;
    armed = false;
    pressedInTheGap = act(async () => {
      // While this runs React draws nothing, so Back comes before the redirect is drawn.
      await browserBack();
    });
  });
  const app = <App router={router} queryClient={createQueryClient()} />;
  render(strict ? <StrictMode>{app}</StrictMode> : app);
  pages.push(router);
  return { router, sentTo };
}

/** Settles when the Back that was pressed in the gap has arrived and is drawn. */
let pressedInTheGap: PromiseLike<void> | null = null;
const pages: AppRouter[] = [];

/** Presses the browser's Back and waits until it is at the entry. */
async function browserBack(): Promise<void> {
  const before = reached.count;
  window.history.back();
  await vi.waitFor(() => {
    expect(reached.count).toBe(before + 1);
  });
}

/** Takes the page away as leaving its document does; the browser's history stays. */
function unloadPage(): void {
  leave();
  for (const router of pages.splice(0)) router.dispose();
}

/** Waits until the page at `path` is drawn. */
async function drawn(path: string): Promise<void> {
  await vi.waitFor(() => {
    expect(document.querySelector("h1")).not.toBeNull();
    expect(address()).toBe(path);
  });
}

/** Sees `paths` one after the other in one page load, and leaves on `last`, another one. */
async function visited(paths: readonly [string, string], last: string): Promise<void> {
  window.history.pushState(null, "", paths[0]);
  const { router } = loadPage();
  await act(() => drawn(paths[0]));
  const { key } = router.state.location;
  await act(async () => {
    await router.navigate(paths[1]);
  });
  await act(() => drawn(paths[1]));
  // Page loads all have the key `default`; two entries a guard can meet in a row never do.
  expect(router.state.location.key).not.toBe(key);
  unloadPage();
  window.history.pushState(null, "", last);
}

/**
 * Back to the second of them, which loads the page anew, and Back again in the
 * gap after its redirect.
 */
async function backTwice(strict = false): Promise<PageLoad> {
  await browserBack();
  pressedInTheGap = null;
  const page = loadPage({ backInTheGap: true, strict });
  await vi.waitFor(() => {
    expect(pressedInTheGap).not.toBeNull();
  });
  await Promise.resolve(pressedInTheGap);
  return page;
}

/** The visitor stays at `path`: no more redirects, and no more entries than the `entries` before. */
async function expectSettled(page: PageLoad, path: string, entries: number): Promise<void> {
  const redirects = page.sentTo.length;
  await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
  expect(page.sentTo).toHaveLength(redirects);
  expect(address()).toBe(path);
  expect(window.history.length).toBe(entries);
}

function signedIn(user: SessionUserData): void {
  server.use(signedInHandler(user));
}

describe("連按兩次上一頁也會進儀表板", () => {
  it.each([false, true])("sends both entries on and stays there, StrictMode %s", async (strict) => {
    server.use(...signedOutHandlers());
    await visited([LOGIN, REGISTER], DASHBOARD_HREF);
    signedIn(SPEC_MEMBER);
    const entries = window.history.length;

    const page = await backTwice(strict);

    await titled("儀表板");
    expect(screen.queryByLabelText("密碼")).toBeNull();
    await expectSettled(page, DASHBOARD_HREF, entries);
  });
});

describe("連按兩次上一頁不再取用邀請連結", () => {
  it("neither sends the link again nor says anything again", async () => {
    let sent = 0;
    server.use(
      ...signedOutHandlers(),
      http.post(`${TEST_API_BASE_URL}/api/v1/task-invitation-acceptances`, () => {
        sent += 1;
        return HttpResponse.json({
          success: true,
          code: "OK",
          message: "Success",
          data: { accepted: false, linkInvalid: true },
          timestamp: "2026-12-24T08:00:00.000Z",
          traceId: "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d",
        });
      }),
    );
    await visited([`${LOGIN}?taskInvitation=abc123`, REGISTER], DASHBOARD_HREF);
    signedIn(SPEC_MEMBER);
    loadPage();
    await titled("儀表板");
    await vi.waitFor(() => {
      expect(getToastSnapshot()).not.toBeNull();
    });
    expect(sent).toBe(1);
    act(() => {
      dismissToast();
    });
    unloadPage();

    await backTwice();

    await titled("儀表板");
    expect(address()).toBe(DASHBOARD_HREF);
    expect(sent).toBe(1);
    expect(getToastSnapshot()).toBeNull();
  });
});

describe("the other guards, on two entries in a row", () => {
  it("sends a visitor whose sign-in has ended from both pages to the sign-in page", async () => {
    await visited([TASK_LIST_HREF, PROFILE_HREF], LOGIN);
    server.use(...signedOutHandlers());
    const entries = window.history.length;

    const page = await backTwice();

    expect(await screen.findByRole("button", { name: "登入" })).toBeInTheDocument();
    await expectSettled(page, LOGIN, entries);
  });

  it("sends a demoted administrator from two filters of one page to the dashboard", async () => {
    signedIn({ ...SPEC_MEMBER, role: "super_admin" });
    await visited([USER_MANAGEMENT_HREF, `${USER_MANAGEMENT_HREF}?page=2`], DASHBOARD_HREF);
    signedIn(SPEC_MEMBER);
    const entries = window.history.length;

    const page = await backTwice();

    await titled("儀表板");
    await expectSettled(page, DASHBOARD_HREF, entries);
  });
});
