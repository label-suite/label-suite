/**
 * Handling an invitation link after the sign-in (spec task-invitations 「沒有答案
 * 的邀請連結留到下次」「失效的邀請連結在儀表板說明一次」; system-design §連結怎麼撐
 * 過登入), through the real router, guards and shell. The CSRF cookie's value
 * stands for the session, and MSW only plays the platform: whether an
 * invitation is really accepted is the backend's business.
 */
import { act, cleanup, configure, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { forgetSessionEnd } from "@/api/session-end";
import { rememberSession } from "@/api/session-watch";
import { getGetCurrentSessionQueryKey } from "@/api/generated/label-suite";
import type { SessionUserData } from "@/api/generated/label-suite.schemas";
import { dismissToast, getToastSnapshot } from "@/features/app-shell/toast-store";
import { dropTaskInvitation, keptTaskInvitation } from "@/features/auth";
import {
  clearInvalidInvitation,
  markInvalidInvitation,
  takeInvalidInvitation,
} from "@/lib/invalid-invitation";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import {
  CURRENT_SESSION_URL,
  GOOGLE_SESSIONS_URL,
  REGISTRATION_VERIFICATIONS_URL,
  SAMPLE_ADMIN,
  SESSIONS_URL,
  SESSION_REFRESH_URL,
  SPEC_MEMBER,
  accountErrorResponse,
  sessionBody,
  sessionCreatedResponse,
} from "@/test/session-fixtures";
import { TASK_ROLE_SUMMARY_URL, taskRoleSummaryBody } from "@/test/task-role-fixtures";

import { createQueryClient } from "./query-client";
import { currentUrl, openAt, openHere } from "./task-list-page.test-helper";

const ACCEPT_URL = `${TEST_API_BASE_URL}/api/v1/task-invitation-acceptances`;
const LANDING = "/dashboard/dashboard";
const LIST = "/task-management/task-list";
const LINK = "/account/login?taskInvitation=abc123";
const INVALID = "邀請已失效，請聯絡專案負責人重寄。";
const LIMIT_MS = 5000;
const OTHER: SessionUserData = { ...SAMPLE_ADMIN, role: "user", name: "乙" };

// As in the app: every effect runs twice, and the link is still sent once.
configure({ reactStrictMode: true, asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20_000 });

/** Who is signed in on this browser, and who signs in next. */
let user: SessionUserData | null = null;
let next: SessionUserData = SPEC_MEMBER;
let sessions = 0;
/** The codes the platform was sent, in order. */
let sent: string[] = [];

function signInOnPlatform(): Response {
  user = next;
  sessions += 1;
  return sessionCreatedResponse(user);
}

const refused = () => accountErrorResponse("AUTH_REQUIRED", 401);

const answered = (accepted: boolean, linkInvalid: boolean) =>
  HttpResponse.json({
    success: true,
    code: "OK",
    message: "Success",
    data: { accepted, linkInvalid },
    timestamp: "2026-12-24T08:00:00.000Z",
    traceId: "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d",
  });
const joined = () => answered(true, false);
const nothingToSay = () => answered(false, false);
const dead = () => answered(false, true);

/** The platform answers every link with `answer`. */
function links(answer: () => Response | Promise<Response>): void {
  server.use(
    http.post<never, { token: string }>(ACCEPT_URL, async ({ request }) => {
      sent.push((await request.json()).token);
      return answer();
    }),
  );
}

/** An answer that waits for the test. */
function held(answer: () => Response): { respond: () => Promise<Response>; release: () => void } {
  let release: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    respond: async () => {
      await wait;
      return answer();
    },
    release: () => {
      release();
    },
  };
}

async function signInByEmail(): Promise<void> {
  const actor = userEvent.setup();
  await actor.type(await screen.findByLabelText("電子郵件"), "user@example.com");
  await actor.type(screen.getByLabelText("密碼"), "any-phrase");
  await actor.click(screen.getByRole("button", { name: "登入" }));
}

async function signOut(): Promise<void> {
  const actor = userEvent.setup();
  await actor.click(screen.getByRole("button", { name: "登出" }));
  await onLoginPage();
}

async function onLoginPage(): Promise<void> {
  await screen.findByRole("button", { name: "登入" });
}

async function onDashboard(): Promise<void> {
  await screen.findByRole("heading", { level: 1, name: "儀表板" });
}

/** Opens `path` as a new page load of the same browser tab. */
function reloadAt(path: string): void {
  cleanup();
  openAt(path);
}

/** Lets whatever could still follow have its turn. */
async function settle(): Promise<void> {
  await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
}

beforeEach(() => {
  user = null;
  next = SPEC_MEMBER;
  sessions = 0;
  sent = [];
  vi.spyOn(document, "cookie", "get").mockImplementation(() =>
    user === null ? "" : `__Host-ls_csrf=session-${String(sessions)}`,
  );
  server.use(
    http.get(CURRENT_SESSION_URL, () =>
      user === null ? refused() : HttpResponse.json(sessionBody(user)),
    ),
    http.post(SESSION_REFRESH_URL, refused),
    http.post(SESSIONS_URL, signInOnPlatform),
    http.post(GOOGLE_SESSIONS_URL, signInOnPlatform),
    http.post(REGISTRATION_VERIFICATIONS_URL, signInOnPlatform),
    http.delete(CURRENT_SESSION_URL, () => {
      user = null;
      return new HttpResponse(null, { status: 204 });
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  dropTaskInvitation();
  clearInvalidInvitation();
  forgetSessionEnd();
  rememberSession(null);
});

describe("one link, whichever way the person signs in", () => {
  const WAYS: Array<[string, () => Promise<void>]> = [
    [
      "by Email",
      async () => {
        openAt(LINK);
        await signInByEmail();
      },
    ],
    [
      "by Google",
      async () => {
        openAt(LINK);
        await onLoginPage();
        reloadAt("/account/google/callback?code=c&state=s");
      },
    ],
    [
      "by Email after giving up at Google",
      async () => {
        openAt(LINK);
        await onLoginPage();
        reloadAt("/account/google/callback?error=access_denied&state=s");
        await signInByEmail();
      },
    ],
    [
      "by registering in the same tab",
      async () => {
        openAt(LINK);
        await onLoginPage();
        reloadAt("/account/verify-email#token=v");
        expect(await screen.findByText(/帳號已建立/)).toBeInTheDocument();
        expect(sent).toEqual([]);
      },
    ],
    [
      "signed in already",
      () => {
        user = SPEC_MEMBER;
        openAt(LINK);
        return Promise.resolve();
      },
    ],
  ];

  it.each(WAYS)("%s: sent once, before the dashboard is drawn", async (_way, enter) => {
    const answer = held(dead);
    links(answer.respond);

    await enter();

    await waitFor(() => {
      expect(sent).toEqual(["abc123"]);
    });
    await waitFor(() => {
      expect(currentUrl()).toBe(LANDING);
    });
    expect(document.body.textContent).toBe("");
    answer.release();
    await onDashboard();
    await settle();
    expect(sent).toEqual(["abc123"]);
    expect(keptTaskInvitation()).toBeNull();
  });

  it("reads the task roles after the answer, not before", async () => {
    const order: string[] = [];
    links(() => {
      order.push("link");
      return joined();
    });
    server.use(
      http.get(TASK_ROLE_SUMMARY_URL, () => {
        order.push("roles");
        return HttpResponse.json(taskRoleSummaryBody(["annotator"]));
      }),
    );
    user = SPEC_MEMBER;
    openAt(LINK);
    await onDashboard();
    await waitFor(() => {
      expect(order.length).toBeGreaterThan(1);
    });

    expect(order[0]).toBe("link");
  });

  it("先後打開兩個連結只處理後開的", async () => {
    links(joined);
    openAt(LINK);
    await onLoginPage();
    reloadAt("/account/login?taskInvitation=second");
    await signInByEmail();
    await onDashboard();

    expect(sent).toEqual(["second"]);
  });

  it("opens the page at once without a link", async () => {
    links(joined);
    user = SPEC_MEMBER;
    openAt(LIST);
    await screen.findByRole("heading", { level: 1, name: "任務列表" });

    expect(sent).toEqual([]);
  });
});

describe("going back to the link's own address", () => {
  /** Leaves the open page for `path` as a link or Google does: a new entry, a new page load. */
  function leaveFor(path: string): void {
    cleanup();
    window.history.pushState(null, "", path);
    openAt(path);
  }

  /**
   * Presses Back until the link's own entry is reached, and lets the page settle.
   * Google and the mail were page loads, so Back leaves the open page and loads
   * the link's anew; within one page load the shell keeps such an entry away
   * (tab-history-back).
   */
  async function backToTheLink(): Promise<void> {
    cleanup();
    const reached: string[] = [];
    const note = () => reached.push(`${window.location.pathname}${window.location.search}`);
    window.addEventListener("popstate", note);
    for (let presses = 0; presses < 3 && !reached.includes(LINK); presses += 1) {
      const before = reached.length;
      act(() => {
        window.history.back();
      });
      await waitFor(() => {
        expect(reached.length).toBeGreaterThan(before);
      });
    }
    window.removeEventListener("popstate", note);
    expect(reached).toContain(LINK);
    openHere();
    await onDashboard();
    await settle();
  }

  const WAYS: Array<[string, () => Promise<void>]> = [
    [
      "Google",
      () => {
        leaveFor("/account/google/callback?code=c&state=s");
        return Promise.resolve();
      },
    ],
    [
      "a registration",
      async () => {
        await userEvent.setup().click(await screen.findByRole("link", { name: "前往註冊" }));
        await waitFor(() => {
          expect(currentUrl()).toBe("/account/register");
        });
        leaveFor("/account/verify-email#token=v");
      },
    ],
  ];

  it.each(WAYS)("after %s: not sent and not said again", async (_way, signInThere) => {
    links(dead);
    openAt(LINK);
    await onLoginPage();
    await signInThere();
    expect(await screen.findByText(INVALID)).toBeVisible();
    act(() => {
      dismissToast();
    });

    await backToTheLink();

    expect(sent).toEqual(["abc123"]);
    expect(getToastSnapshot()).toBeNull();
  });

  it("keeps the link through a reload of the sign-in page", async () => {
    links(joined);
    openAt(LINK);
    await onLoginPage();
    cleanup();
    openHere();
    await signInByEmail();
    await onDashboard();

    expect(sent).toEqual(["abc123"]);
  });

  it("keeps it through a reload without storage too, where only the address has it", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    links(joined);
    openAt(LINK);
    await onLoginPage();
    cleanup();
    // A new page load: the memory of the one before is gone, and time has another origin.
    dropTaskInvitation();
    vi.spyOn(performance, "timeOrigin", "get").mockReturnValue(1);
    openHere();
    await signInByEmail();
    await onDashboard();

    expect(sent).toEqual(["abc123"]);
  });

  it("handles the link again when it is opened again", async () => {
    links(dead);
    user = SPEC_MEMBER;
    openAt(LINK);
    await onDashboard();
    reloadAt(LINK);
    await onDashboard();

    expect(sent).toEqual(["abc123", "abc123"]);
  });
});

describe("what the answer means", () => {
  it.each([
    ["joined", joined, false],
    ["in the task already, or somebody else's link", nothingToSay, false],
    ["stopped working", dead, true],
  ])("%s: the link is used up", async (_what, answer, marked) => {
    links(answer);
    user = SPEC_MEMBER;
    openAt(LIST);
    await screen.findByRole("heading", { level: 1, name: "任務列表" });
    // On a page that says nothing about it, so the mark can be looked at.
    act(() => {
      window.sessionStorage.setItem(
        "label-suite:task-invitation",
        JSON.stringify({ token: "abc123", accountId: null }),
      );
    });
    reloadAt(LIST);
    await screen.findByRole("heading", { level: 1, name: "任務列表" });

    expect(keptTaskInvitation()).toBeNull();
    expect(takeInvalidInvitation()).toBe(marked);
    reloadAt(LANDING);
    await onDashboard();
    expect(sent).toEqual(["abc123"]);
  });

  it.each([
    ["500", () => HttpResponse.json({}, { status: 500 })],
    ["403", () => accountErrorResponse("CSRF_FAILED", 403)],
    ["a lost connection", () => HttpResponse.error()],
  ])("%s is no answer: silent, tried again on the next page load only", async (_what, answer) => {
    links(answer);
    user = SPEC_MEMBER;
    const router = openAt(LINK);
    await onDashboard();
    expect(takeInvalidInvitation()).toBe(false);
    expect(document.body.textContent).not.toMatch(/邀請已/);

    // Out of the guard and back in: still the same page load.
    await act(async () => {
      await router.navigate("/account/register");
    });
    await onDashboard();
    await act(async () => {
      await router.navigate(LIST);
    });
    await screen.findByRole("heading", { level: 1, name: "任務列表" });
    expect(sent).toHaveLength(1);

    links(joined);
    reloadAt(LIST);
    await screen.findByRole("heading", { level: 1, name: "任務列表" });
    expect(sent).toEqual(["abc123", "abc123"]);
    expect(keptTaskInvitation()).toBeNull();
  });
});

describe("平台沒有回答時先開頁面", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    user = SPEC_MEMBER;
  });

  async function opensAfterTheLimit(): Promise<void> {
    openAt(LINK);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    await act(() => vi.advanceTimersByTimeAsync(LIMIT_MS - 1500));
    expect(document.body.textContent).toBe("");
    await act(() => vi.advanceTimersByTimeAsync(1500));
    // At once: a query that waits would let a longer limit pass, since the clock runs on.
    expect(screen.getByRole("heading", { level: 1, name: "儀表板" })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/邀請已/);
    expect(keptTaskInvitation()?.token).toBe("abc123");
  }

  it("a request that hangs", async () => {
    links(() => new Promise<Response>(() => undefined));

    await opensAfterTheLimit();
  });

  it("a renewal of the sign-in that hangs counts too", async () => {
    links(refused);
    const renewal = held(refused);
    server.use(http.post(SESSION_REFRESH_URL, renewal.respond));

    await opensAfterTheLimit();
    // One renewal is shared by the whole page load: it must not outlive this test.
    renewal.release();
    await act(() => vi.advanceTimersByTimeAsync(500));
  });

  it("an answer after the limit is not heard", async () => {
    const answer = held(dead);
    links(answer.respond);

    await opensAfterTheLimit();
    answer.release();
    await act(() => vi.advanceTimersByTimeAsync(500));

    expect(takeInvalidInvitation()).toBe(false);
    expect(keptTaskInvitation()?.token).toBe("abc123");
  });
});

describe("the sign-in ends while the link has no answer", () => {
  /** The platform ends the sign-in as the link arrives. */
  function endsOnTheLink(): void {
    links(() => {
      user = null;
      return refused();
    });
  }

  it("登入狀態結束後再登入會再處理: the same person, the same code", async () => {
    user = SPEC_MEMBER;
    endsOnTheLink();
    openAt(LINK);
    await onLoginPage();
    expect(sent).toEqual(["abc123"]);

    links(joined);
    await signInByEmail();
    await onDashboard();

    expect(sent).toEqual(["abc123", "abc123"]);
    expect(keptTaskInvitation()).toBeNull();
  });

  it("登入狀態結束，另一個人登入: dropped, for both of them", async () => {
    user = SPEC_MEMBER;
    endsOnTheLink();
    openAt(LINK);
    await onLoginPage();

    links(dead);
    next = OTHER;
    await signInByEmail();
    await onDashboard();
    expect(sent).toEqual(["abc123"]);
    expect(keptTaskInvitation()).toBeNull();
    expect(document.body.textContent).not.toMatch(/邀請已/);

    await signOut();
    next = SPEC_MEMBER;
    await signInByEmail();
    await onDashboard();
    expect(sent).toEqual(["abc123"]);
  });

  it("下一個人在同一個分頁登入不會用到: signing out drops it", async () => {
    user = SPEC_MEMBER;
    links(() => HttpResponse.error());
    openAt(LINK);
    await onDashboard();

    await signOut();
    links(dead);
    next = OTHER;
    await signInByEmail();
    await onDashboard();

    expect(sent).toEqual(["abc123"]);
    expect(document.body.textContent).not.toMatch(/邀請已/);
  });
});

describe("失效的邀請連結在儀表板說明一次", () => {
  const notice = () => screen.queryByText(INVALID);

  it("stays until it is closed, and does not come back on a new page load", async () => {
    links(dead);
    openAt(LINK);
    await signInByEmail();

    expect(await screen.findByText(INVALID)).toBeVisible();
    expect(currentUrl()).toBe(LANDING);
    expect(getToastSnapshot()).toMatchObject({ variant: "error", placement: "bottom-end" });
    await userEvent.setup().click(screen.getByRole("button", { name: "關閉通知" }));
    await waitFor(() => {
      expect(notice()).toBeNull();
    });
    await settle();
    expect(notice()).toBeNull();

    reloadAt(LANDING);
    await onDashboard();
    await settle();
    expect(notice()).toBeNull();
    expect(sent).toEqual(["abc123"]);
  });

  it.each([
    ["joined", joined],
    ["somebody else's link, or in the task already", nothingToSay],
  ])("says nothing: %s", async (_what, answer) => {
    links(answer);
    user = SPEC_MEMBER;
    openAt(LINK);
    await onDashboard();
    await settle();

    expect(getToastSnapshot()).toBeNull();
  });

  it("waits for the dashboard when another page was loaded", async () => {
    links(() => HttpResponse.error());
    user = SPEC_MEMBER;
    openAt(LINK);
    await onDashboard();
    links(dead);
    cleanup();
    const router = openAt(LIST);
    await screen.findByRole("heading", { level: 1, name: "任務列表" });
    await settle();
    expect(getToastSnapshot()).toBeNull();

    await act(async () => {
      await router.navigate(LANDING);
    });

    expect(await screen.findByText(INVALID)).toBeVisible();
  });

  it("登出之後下一個人看不到", async () => {
    links(dead);
    user = SPEC_MEMBER;
    openAt(LINK);
    await screen.findByText(INVALID);

    await signOut();
    next = OTHER;
    await signInByEmail();
    await onDashboard();
    await settle();

    expect(notice()).toBeNull();
    expect(getToastSnapshot()).toBeNull();
  });

  it("is not said to the next person when the first one never got to the dashboard", async () => {
    user = SPEC_MEMBER;
    openAt(LIST);
    await screen.findByRole("heading", { level: 1, name: "任務列表" });
    markInvalidInvitation();

    await signOut();
    next = OTHER;
    await signInByEmail();
    await onDashboard();
    await settle();

    expect(notice()).toBeNull();
  });

  it("答案晚到而人已經登出: nobody hears it", async () => {
    const answer = held(dead);
    links(answer.respond);
    user = SPEC_MEMBER;
    const client = createQueryClient();
    openAt(LINK, client);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // The sign-in is found to be over while the link is on its way.
    user = null;
    act(() => {
      void client.invalidateQueries({ queryKey: getGetCurrentSessionQueryKey() });
    });
    await onLoginPage();
    answer.release();
    await settle();
    expect(takeInvalidInvitation()).toBe(false);

    next = OTHER;
    await signInByEmail();
    await onDashboard();
    await settle();

    expect(notice()).toBeNull();
    expect(sent).toHaveLength(1);
  });

  it("is not forgotten because nobody is signed in yet", async () => {
    links(nothingToSay);
    markInvalidInvitation();
    openAt(LINK);
    await onLoginPage();
    await settle();

    await signInByEmail();

    expect(await screen.findByText(INVALID)).toBeVisible();
  });
});
