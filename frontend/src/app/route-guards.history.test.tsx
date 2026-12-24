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
  /** Tells React about the first redirect; null until the router has made it. */
  drawRedirect: (() => void) | null;
}

const pages: AppRouter[] = [];

/** Notes every redirect of `router`; with `held`, React hears of the first one only from `drawRedirect`. */
function watchRedirects(router: AppRouter, held: boolean): PageLoad {
  const page: PageLoad = { router, sentTo: [], drawRedirect: null };
  const isRedirect = ({ location, historyAction }: AppRouter["state"]) =>
    historyAction === NavigationType.Replace && address() === location.pathname + location.search;
  const subscribe = router.subscribe.bind(router);
  subscribe((state) => {
    if (isRedirect(state)) page.sentTo.push(state.location.pathname);
  });
  router.subscribe = (listener) =>
    subscribe((state, options) => {
      if (held && page.drawRedirect === null && isRedirect(state)) {
        page.drawRedirect = () => {
          listener(state, options);
        };
      } else listener(state, options);
    });
  return page;
}

/** Loads the page the browser stands on; `strict` runs every effect twice. */
function loadPage({ holdRedirect = false, strict = false } = {}): PageLoad {
  const router = createAppRouter();
  const page = watchRedirects(router, holdRedirect);
  const app = <App router={router} queryClient={createQueryClient()} />;
  render(strict ? <StrictMode>{app}</StrictMode> : app);
  pages.push(router);
  return page;
}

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
 * Back to the second of them, which loads the page anew, and Back again after
 * its redirect: React hears of both at once, so nothing is drawn between them.
 */
async function backTwice(strict = false): Promise<PageLoad> {
  await browserBack();
  const page = loadPage({ holdRedirect: true, strict });
  await vi.waitFor(() => {
    expect(page.drawRedirect).not.toBeNull();
  });
  await act(async () => {
    page.drawRedirect?.();
    await browserBack();
  });
  return page;
}

/** The visitor stays at `path`: nothing left to do sends them on, and there are not more than `entries`. */
async function expectSettled(page: PageLoad, path: string, entries: number): Promise<void> {
  await vi.waitFor(() => {
    expect(page.router.state.navigation.state).toBe("idle");
    expect(address()).toBe(path);
  });
  const redirects = page.sentTo.length;
  // Runs every effect and update that is left; a loop would not come to an end here.
  await act(async () => {});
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
