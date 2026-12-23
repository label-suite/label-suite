/**
 * A sign-in that ends in the middle of the work (session-expired design D1 to
 * D4, D8; specs frontend-api-client, login-session, task-creation), through the
 * real router, guards and shell. Every page leads to the sign-in page, which
 * says why; a failure with a good sign-in stays on the page. MSW only plays the
 * platform: here the CSRF cookie's value stands for the session, and the
 * platform gives the reason to the first renewal only, as the real one does.
 */
import type { QueryClient } from "@tanstack/react-query";
import { act, configure, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { forgetSessionEnd } from "@/api/session-end";
import { rememberSession } from "@/api/session-watch";
import { getToastSnapshot } from "@/features/app-shell/toast-store";
import {
  envelope,
  impactData,
  leaderRow,
  memberRow,
  memberUrl,
  overviewData,
} from "@/features/task-management/task-detail/members/member-fixtures.test-helper";
import { overviewHandler } from "@/features/task-management/task-detail/overview/overview-fixtures.test-helper";
import {
  datasetHandler,
  detailHandler,
  settingsData,
  settingsOptionsHandler,
  settingsUrl,
} from "@/features/task-management/task-detail/settings/settings-fixtures.test-helper";
import {
  TASK_ID,
  TASK_NAME,
  getTaskHandler,
  taskData,
  taskUrl,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import { server } from "@/test/msw-server";
import {
  CURRENT_SESSION_URL,
  SESSIONS_URL,
  SESSION_REFRESH_URL,
  SPEC_MEMBER,
  accountErrorResponse,
  sessionBody,
  sessionCreatedResponse,
} from "@/test/session-fixtures";

import { createQueryClient } from "./query-client";
import { currentPath, currentUrl, openAt } from "./task-list-page.test-helper";

const LOGIN = "/account/login";
const DETAIL_URL = `/task-management/task-detail?task_id=${TASK_ID}`;
const SETTINGS_URL = `${DETAIL_URL}&tab=settings`;
const MEMBERS_URL = `${DETAIL_URL}&tab=member-management`;
const INVALID = "驗證失敗，請重新登入";
const LOAD_FAILED = "任務詳情載入失敗";
const HUA = memberRow({ name: "林小華" });

const OVERVIEW_READ = taskUrl() + "/task-overview";
const SETTINGS_READ = settingsUrl("task-settings-detail");
const MEMBERS_READ = memberUrl("task-member-overview");

/** Each test signs in to a session of its own; "" while the browser holds none. */
let session = "";
let sessions = 0;
/** How often the platform was asked who is signed in. */
let asked = 0;
let client: QueryClient;

const refused = () => accountErrorResponse("AUTH_REQUIRED", 401);

/** Somebody signs in on this browser. */
function newSession(): void {
  sessions += 1;
  session = `session-${String(sessions)}`;
}

/** The answer to who is signed in, counted. */
function sessionAnswers(answer: () => Response): void {
  server.use(
    http.get(CURRENT_SESSION_URL, () => {
      asked += 1;
      return answer();
    }),
  );
}

const signedIn = () => HttpResponse.json(sessionBody(SPEC_MEMBER));

/** Every request to `urls` is refused, whatever its method. */
function refuse(urls: readonly string[]): { count: () => number } {
  let count = 0;
  server.use(
    ...urls.map((url) =>
      http.all(url, () => {
        count += 1;
        return refused();
      }),
    ),
  );
  return { count: () => count };
}

/**
 * The sign-in ends on the platform: `urls` and the question who is signed in
 * are refused. The first renewal hears why and loses the cookies; the ones
 * after it have nothing to renew.
 */
function endSignIn(
  urls: readonly string[],
  code: "ACCOUNT_SESSION_EXPIRED" | "ACCOUNT_SESSION_INVALID" = "ACCOUNT_SESSION_INVALID",
): { count: () => number } {
  const counted = refuse(urls);
  sessionAnswers(refused);
  server.use(
    http.post(SESSION_REFRESH_URL, () => {
      const first = session !== "";
      session = "";
      return first ? accountErrorResponse(code, 401) : refused();
    }),
  );
  asked = 0;
  return counted;
}

/** Everything the page drew from now on that says a request failed. */
function watchFailures(): () => string[] {
  const seen = new Set<string>();
  const words = /重試|載入失敗|無法開啟|無權限|沒有回應|沒辦法|失敗，請稍後/g;
  const look = () => {
    for (const word of document.body.textContent.match(words) ?? []) seen.add(word);
    const toast = getToastSnapshot();
    if (toast !== null) seen.add(`notice: ${toast.message}`);
  };
  const observer = new MutationObserver(look);
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  return () => {
    look();
    observer.disconnect();
    return [...seen];
  };
}

/** On the sign-in page with `sentence`, or with no banner for null; the URL carries nothing. */
async function expectSignInPage(sentence: string | null): Promise<void> {
  await waitFor(() => {
    expect(currentUrl()).toBe(LOGIN);
  });
  await screen.findByRole("button", { name: "登入" });
  if (sentence === null) expect(screen.queryByRole("alert")).toBeNull();
  else expect(screen.getByRole("alert")).toHaveTextContent(sentence);
}

/** Lets everything that could still follow a failure have its turn. */
async function settle(): Promise<void> {
  await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
}

/** Opens `url` signed in and waits for the task's page. */
async function openTask(url: string): Promise<UserEvent> {
  openAt(url, client);
  await screen.findByRole("heading", { level: 1, name: TASK_NAME });
  return userEvent.setup();
}

beforeAll(() => {
  // A page of the shell loads its own code first; a busy machine takes its time.
  configure({ asyncUtilTimeout: 5000 });
  vi.setConfig({ testTimeout: 20_000 });
});

afterAll(() => {
  configure({ asyncUtilTimeout: 1000 });
  vi.resetConfig();
});

beforeEach(() => {
  newSession();
  asked = 0;
  client = createQueryClient();
  vi.spyOn(document, "cookie", "get").mockImplementation(() =>
    session === "" ? "" : `__Host-ls_csrf=${session}`,
  );
  sessionAnswers(signedIn);
  server.use(
    getTaskHandler(taskData()).handler,
    overviewHandler().handler,
    detailHandler(settingsData()).handler,
    settingsOptionsHandler().handler,
    datasetHandler().handler,
    http.get(MEMBERS_READ, () => HttpResponse.json(envelope(overviewData([leaderRow(), HUA])))),
  );
});

afterEach(() => {
  forgetSessionEnd();
  rememberSession(null);
  vi.restoreAllMocks();
});

describe("the task detail", () => {
  it.each([
    { block: "the page", start: DETAIL_URL, urls: [taskUrl()], tab: "成員管理" },
    { block: "the overview", start: SETTINGS_URL, urls: [OVERVIEW_READ], tab: "概覽" },
    { block: "the settings", start: DETAIL_URL, urls: [SETTINGS_READ], tab: "設定" },
    { block: "the members", start: DETAIL_URL, urls: [MEMBERS_READ], tab: "成員管理" },
  ])("$block: a read leads to the sign-in page, which says why", async ({ start, urls, tab }) => {
    const user = await openTask(start);
    endSignIn(urls);
    const failures = watchFailures();

    await user.click(screen.getByRole("tab", { name: tab }));

    await expectSignInPage(INVALID);
    await settle();
    expect(failures()).toEqual([]);
    expect(asked).toBe(1);
  });

  it("three reads refused together ask once", async () => {
    const user = await openTask(DETAIL_URL);
    const reads = endSignIn([taskUrl(), SETTINGS_READ, settingsUrl("task-settings-options")]);
    const failures = watchFailures();

    await user.click(screen.getByRole("tab", { name: "設定" }));

    await expectSignInPage(INVALID);
    await settle();
    expect(failures()).toEqual([]);
    expect(asked).toBe(1);
    expect(reads.count()).toBeGreaterThanOrEqual(2);
  });

  it("disabling a member: the screen changes before the write fails", async () => {
    server.use(
      http.get(memberUrl(`task-membership-impacts/${HUA.id}`), () =>
        HttpResponse.json(envelope(impactData())),
      ),
    );
    const user = await openTask(MEMBERS_URL);
    await user.click(await screen.findByRole("button", { name: "停用林小華（標記員）" }));
    const confirm = await screen.findByRole("button", { name: "停用" });
    const writes = endSignIn([memberUrl(`task-membership-statuses/${HUA.id}`)]);
    const reads = refuse([MEMBERS_READ, taskUrl()]);
    const failures = watchFailures();
    // The write's failure is what the page would act on; its table has to be gone by then.
    const tableThen: boolean[] = [];
    client.getMutationCache().subscribe((event) => {
      if (event.type !== "updated" || event.action.type !== "error") return;
      tableThen.push(screen.queryByText(/林小華/) !== null);
    });

    await user.click(confirm);

    await expectSignInPage(INVALID);
    await settle();
    expect(tableThen).toEqual([false]);
    expect(failures()).toEqual([]);
    expect(writes.count()).toBe(1);
    expect(reads.count()).toBe(0);
  });

  it("a read refused with a good sign-in fails on the page, asked once", async () => {
    const user = await openTask(DETAIL_URL);
    refuse([taskUrl()]);
    server.use(http.post(SESSION_REFRESH_URL, () => sessionCreatedResponse(SPEC_MEMBER)));
    asked = 0;

    await user.click(screen.getByRole("tab", { name: "成員管理" }));

    expect(await screen.findByText(LOAD_FAILED)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /重試|重新載入/ })).toBeInTheDocument();
    await settle();
    expect(asked).toBe(1);
    expect(currentPath()).toBe("/task-management/task-detail");
  });

  it.each([
    ["403", () => accountErrorResponse("CSRF_FAILED", 403)],
    ["404", () => accountErrorResponse("ACCOUNT_LINK_UNUSABLE", 404)],
    ["503", () => accountErrorResponse("ACCOUNT_GOOGLE_UNAVAILABLE", 503)],
    ["a lost connection", () => HttpResponse.error()],
  ])("%s asks nothing and stays on the page", async (_, answer) => {
    const user = await openTask(DETAIL_URL);
    server.use(http.get(taskUrl(), answer));
    asked = 0;

    await user.click(screen.getByRole("tab", { name: "成員管理" }));

    expect(await screen.findByText(LOAD_FAILED)).toBeInTheDocument();
    await settle();
    expect(asked).toBe(0);
  });
});

describe("a failure of an earlier sign-in that arrives late", () => {
  it("neither asks nor moves the person who has signed in again", async () => {
    const user = await openTask(DETAIL_URL);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    let late = 0;
    server.use(
      http.get(SETTINGS_READ, async () => {
        late += 1;
        await held;
        return refused();
      }),
    );
    await user.click(screen.getByRole("tab", { name: "設定" }));
    await waitFor(() => {
      expect(late).toBe(1);
    });
    endSignIn([taskUrl()]);
    await user.click(screen.getByRole("tab", { name: "成員管理" }));
    await expectSignInPage(INVALID);

    await signInAgain(user);
    asked = 0;
    server.use(
      http.post(SESSION_REFRESH_URL, () => accountErrorResponse("ACCOUNT_SESSION_EXPIRED", 401)),
    );
    release();
    await settle();

    expect(asked).toBe(0);
    expect(currentPath()).not.toBe(LOGIN);
  });
});

/** Signs in through the form and waits for the landing page. */
async function signInAgain(user: UserEvent): Promise<void> {
  newSession();
  sessionAnswers(signedIn);
  server.use(http.post(SESSIONS_URL, () => sessionCreatedResponse(SPEC_MEMBER)));
  await user.type(screen.getByRole("textbox", { name: /電子郵件/ }), SPEC_MEMBER.email);
  await user.type(screen.getByLabelText("密碼", { selector: "input" }), "Password123");
  await user.click(screen.getByRole("button", { name: "登入" }));
  await screen.findByRole("heading", { level: 1, name: "儀表板" });
}

describe("a renewal that keeps conflicting", () => {
  beforeEach(() => {
    server.use(
      http.post(SESSION_REFRESH_URL, () => accountErrorResponse("ACCOUNT_REFRESH_CONFLICT", 409)),
    );
  });

  it("leads to the sign-in page, without a sentence, when the sign-in is over", async () => {
    const user = await openTask(DETAIL_URL);
    refuse([taskUrl()]);
    sessionAnswers(refused);

    await user.click(screen.getByRole("tab", { name: "成員管理" }));

    await expectSignInPage(null);
  });

  it("stays on the page's own failure while the sign-in is good", async () => {
    const user = await openTask(DETAIL_URL);
    refuse([taskUrl()]);
    asked = 0;

    await user.click(screen.getByRole("tab", { name: "成員管理" }));

    expect(await screen.findByText(LOAD_FAILED)).toBeInTheDocument();
    await settle();
    expect(asked).toBe(1);
  });
});
