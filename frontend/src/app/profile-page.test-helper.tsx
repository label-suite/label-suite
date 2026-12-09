/**
 * Shared set-up for the profile page tests that narrow its permissions (spec
 * account-profile 「權限設定收窄這一頁時」; profile-permission-narrowing tasks
 * 5.1, 6.1–6.3). The real router, guards and signed-in shell are rendered;
 * MSW answers the endpoints and only drives the screen states, never the
 * authorisation itself (testing-agent-rules T1, design D16).
 */
import { onlineManager, type QueryClient } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { http, HttpResponse, type HttpHandler } from "msw";
import { afterEach, beforeEach } from "vitest";

import { clearWorkspaceTabs, dismissToast } from "@/features/app-shell";
import { server } from "@/test/msw-server";
import {
  CURRENT_PROFILE_URL,
  NOTIFICATION_PREFERENCES_URL,
  SPEC_PROFILE,
  preferencesHandler,
  profileErrorResponse,
  profileHandler,
} from "@/test/profile-fixtures";
import {
  CURRENT_SESSION_URL,
  SPEC_MEMBER,
  authOptionsHandler,
  sessionBody,
  signedInHandler,
} from "@/test/session-fixtures";
import type { ProfileData } from "@/api/generated/label-suite.schemas";

import { App } from "./app";
import { createQueryClient } from "./query-client";
import { createAppRouter, type AppRouter } from "./router";

export const PROFILE_PATH = "/account/profile";
export const DASHBOARD_PATH = "/dashboard/dashboard";
export const BLOCKED_TITLE = "無法開啟個人設定";
export const BLOCKED_DESCRIPTION =
  "目前的權限設定讓你無法使用這一頁。請聯絡平台維運人員檢查權限設定。";
export const VIEW_NOTICE = "無權限檢視個人設定";
export const UNAVAILABLE = "平台暫時沒有回應，請稍後再試。";
export const LOCKED_NOTICE =
  "目前的權限設定讓你無法修改個人資料與密碼。請聯絡平台維運人員檢查權限設定。";

let router: AppRouter | undefined;

/** Opens `path` in a fresh browser tab with `client`, through the real router. */
export function openAt(path: string, client: QueryClient = createQueryClient()): AppRouter {
  window.history.replaceState(null, "", path);
  router = createAppRouter();
  render(<App router={router} queryClient={client} />);
  return router;
}

/** The pathname the router is on. */
export function currentPath(): string {
  if (router === undefined) throw new Error("no page is open");
  return router.state.location.pathname;
}

/** The router state of the current location, which carries a blocked notice. */
export function currentState(): unknown {
  if (router === undefined) throw new Error("no page is open");
  return router.state.location.state;
}

/** A promise a handler can wait on, and the way to let it through. */
export interface Gate {
  /** Resolves once the gate is opened. */
  wait: Promise<void>;
  /** Lets every waiter through. */
  open: () => void;
}

/** A closed gate. */
export function gate(): Gate {
  let open: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

/** A handler plus how many requests it has answered so far. */
export interface Counted {
  /** The handler to pass to `server.use`. */
  handler: HttpHandler;
  /** The number of requests that reached it. */
  count: () => number;
}

/** Answers GET of the profile with `answer(n)` for the n-th request (1-based). */
export function countingProfile(answer: (n: number) => Response | Promise<Response>): Counted {
  let n = 0;
  return {
    handler: http.get(CURRENT_PROFILE_URL, () => {
      n += 1;
      return answer(n);
    }),
    count: () => n,
  };
}

/** Answers GET of the notification preferences with `answer(n)` for the n-th request. */
export function countingPreferences(answer: (n: number) => Response | Promise<Response>): Counted {
  let n = 0;
  return {
    handler: http.get(NOTIFICATION_PREFERENCES_URL, () => {
      n += 1;
      return answer(n);
    }),
    count: () => n,
  };
}

/** Counts GET of the session without changing its answer. */
export function countingSession(user = SPEC_MEMBER): Counted {
  let n = 0;
  return {
    handler: http.get(CURRENT_SESSION_URL, () => {
      n += 1;
      return HttpResponse.json(sessionBody(user));
    }),
    count: () => n,
  };
}

/** A 403 PERMISSION_DENIED answer, which is what a closed permission cell returns. */
export function denied(): Response {
  return profileErrorResponse("PERMISSION_DENIED", 403);
}

/** A 200 answer for the profile with `edit` set to `canEdit`. */
export function profileWith(canEdit: boolean, profile: ProfileData = SPEC_PROFILE): HttpHandler {
  return profileHandler({ ...profile, canEdit });
}

/** Makes every read of the profile and of the preferences a 403. */
export function viewClosed(): void {
  server.use(
    http.get(CURRENT_PROFILE_URL, () => denied()),
    http.get(NOTIFICATION_PREFERENCES_URL, () => denied()),
  );
}

/** Waits for the profile page's own heading. */
export async function pageHeading(name = "個人設定"): Promise<HTMLElement> {
  return screen.findByRole("heading", { level: 1, name });
}

/** Leaves the page for the dashboard tab and comes back through the sidebar. */
export async function leaveAndReturn(user: UserEvent): Promise<void> {
  await user.click(screen.getByRole("link", { name: "儀表板" }));
  await pageHeading("儀表板");
  await user.click(screen.getByRole("link", { name: "前往個人設定" }));
}

/** Records whether any of the profile's own content was ever drawn while it watched. */
export interface ContentWatch {
  /** True once the masked Email text or a field holding the name was in the document. */
  seen: () => boolean;
  /** Stops watching. */
  stop: () => void;
}

/** Watches every DOM change for the profile's masked Email and its name in a field (S174). */
export function watchProfileContent(): ContentWatch {
  let found = false;
  const check = () => {
    const inFields = Array.from(document.querySelectorAll("input")).some(
      (input) => input.value === SPEC_PROFILE.name,
    );
    if (inFields || document.body.textContent.includes(SPEC_PROFILE.maskedEmail)) found = true;
  };
  const observer = new MutationObserver(check);
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  return {
    seen: () => {
      check();
      return found;
    },
    stop: () => {
      observer.disconnect();
    },
  };
}

/** The text of the page body, whatever it draws. */
export function mainText(): string {
  return screen.getByRole("main").textContent;
}

beforeEach(() => {
  server.use(
    signedInHandler(SPEC_MEMBER),
    authOptionsHandler(),
    profileHandler(),
    preferencesHandler(),
  );
});

afterEach(() => {
  // The shell's one toast lives in a module-level store.
  dismissToast();
  router?.dispose();
  router = undefined;
  onlineManager.setOnline(true);
  document.title = "";
  window.history.replaceState(null, "", "/");
  window.sessionStorage.clear();
  clearWorkspaceTabs();
});
