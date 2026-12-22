/**
 * The Google callback (ui-design §元件樹 › Google 回調; spec account-login
 * "Google 驗證沒通過時安靜回到登入頁", "Google 登入被拒一律同一句"; spec
 * auth-guard 「Google 回程頁不經過守門」; spec google-account-link, the callback
 * half; profile-settings task 12.2). The callback sits outside both guards,
 * as in the app's router; the sign-in page stays inside PublicOnlyRoute.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { StrictMode } from "react";
import { createMemoryRouter, useLocation } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { TEST_API_BASE_URL, errorBody } from "@/test/envelope-fixtures";
import { sessionSignal } from "@/lib/session-signal";
import { server } from "@/test/msw-server";
import { GOOGLE_LINKS_URL, profileErrorResponse } from "@/test/profile-fixtures";
import {
  CURRENT_SESSION_URL,
  GOOGLE_SESSIONS_URL,
  accountErrorResponse,
  sessionBody,
  SESSION_REFRESH_URL,
  sessionCreatedResponse,
  signedInHandler,
  signedOutHandlers,
} from "@/test/session-fixtures";

import { GoogleCallbackHandler } from "./google-callback-handler";
import { PublicOnlyRoute } from "./route-guards";
import { stashTaskInvitation, takeStashedTaskInvitation } from "./task-invitation";

type Router = ReturnType<typeof createMemoryRouter>;

/** Shows the navigation state the sign-in page was opened with. */
function LoginProbe() {
  const location = useLocation();
  return <p>login page {JSON.stringify(location.state)}</p>;
}

/** Shows the navigation state the profile page was opened with. */
function ProfileProbe() {
  const location = useLocation();
  return <p>profile page {JSON.stringify(location.state)}</p>;
}

/** Opens the callback at `search`, with `before` ahead of it in the history. */
function renderCallback(
  search: string,
  {
    before = "/account/login",
    client = createQueryClient(),
  }: { before?: string; client?: QueryClient } = {},
): Router {
  const router = createMemoryRouter(
    [
      {
        element: <PublicOnlyRoute />,
        children: [{ path: "/account/login", element: <LoginProbe /> }],
      },
      { path: "/account/google/callback", element: <GoogleCallbackHandler /> },
      { path: "/account/profile", element: <ProfileProbe /> },
      { path: "/dashboard/dashboard", element: <p>landing</p> },
    ],
    { initialEntries: [before, `/account/google/callback${search}`], initialIndex: 1 },
  );
  render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <RouterProvider useTransitions={false} router={router} />
      </QueryClientProvider>
    </StrictMode>,
  );
  return router;
}

/** Counts the requests that finish a Google link, answering with `respond`. */
function countLinks(respond: () => Response): { count: () => number; bodies: unknown[] } {
  let requests = 0;
  const bodies: unknown[] = [];
  server.use(
    http.post(GOOGLE_LINKS_URL, async ({ request }) => {
      requests += 1;
      bodies.push(await request.json());
      return respond();
    }),
  );
  return { count: () => requests, bodies };
}

/** Counts the requests that complete the Google sign-in, answering with `respond`. */
function countCompletions(respond: () => Response): { count: () => number; bodies: unknown[] } {
  let requests = 0;
  const bodies: unknown[] = [];
  server.use(
    http.post(GOOGLE_SESSIONS_URL, async ({ request }) => {
      requests += 1;
      bodies.push(await request.json());
      return respond();
    }),
  );
  return { count: () => requests, bodies };
}

/** Waits for the router to reach `pathname`. */
async function expectPath(router: Router, pathname: string): Promise<void> {
  await waitFor(() => {
    expect(router.state.location.pathname).toBe(pathname);
  });
}

beforeEach(() => {
  server.use(...signedOutHandlers());
});

describe("GoogleCallbackHandler", () => {
  it("goes quietly back to the sign-in page when Google returns an error", async () => {
    const completions = countCompletions(() => sessionCreatedResponse());

    const router = renderCallback("?error=access_denied");

    await expectPath(router, "/account/login");
    expect(await screen.findByText("login page null")).toBeInTheDocument();
    expect(completions.count()).toBe(0);
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("sends the code and state once, even when mounted twice", async () => {
    let signedIn = false;
    const completions = countCompletions(() => {
      signedIn = true;
      return sessionCreatedResponse();
    });
    server.use(
      http.get(CURRENT_SESSION_URL, () =>
        signedIn ? HttpResponse.json(sessionBody()) : accountErrorResponse("AUTH_REQUIRED", 401),
      ),
    );

    const router = renderCallback("?code=c-1&state=s-1");

    await expectPath(router, "/dashboard/dashboard");
    expect(completions.count()).toBe(1);
    expect(completions.bodies).toEqual([{ code: "c-1", state: "s-1" }]);
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("shows nothing while the sign-in completes", async () => {
    countCompletions(() => sessionCreatedResponse());

    renderCallback("?code=c-1&state=s-1");

    await waitFor(() => {
      expect(document.body).not.toHaveTextContent("c-1");
    });
    expect(document.body).not.toHaveTextContent("s-1");
  });

  it("goes quietly back when the flow is invalid (E1)", async () => {
    countCompletions(() => accountErrorResponse("ACCOUNT_GOOGLE_FLOW_INVALID", 400));

    const router = renderCallback("?code=c-1&state=s-1");

    await expectPath(router, "/account/login");
    expect(await screen.findByText("login page null")).toBeInTheDocument();
  });

  it("asks the sign-in page for the Google sentence when the account is rejected (E2)", async () => {
    countCompletions(() => accountErrorResponse("ACCOUNT_GOOGLE_REJECTED", 401));

    const router = renderCallback("?code=c-1&state=s-1");

    await expectPath(router, "/account/login");
    expect(
      await screen.findByText('login page {"loginNotice":"googleRejected"}'),
    ).toBeInTheDocument();
    expect(router.state.location.search).toBe("");
  });

  it.each([
    [
      "a 503",
      () =>
        HttpResponse.json(errorBody({ code: "DATABASE_UNAVAILABLE", traceId: "9c1d7e2a" }), {
          status: 503,
        }),
      "9c1d7e2a",
    ],
    [
      "Google being unavailable",
      () => accountErrorResponse("ACCOUNT_GOOGLE_UNAVAILABLE", 409),
      "8e3d5f2b-6c4a-4d9e-8f1b-2a3c4d5e6f70",
    ],
  ])(
    "asks for the no-response sentence with the trace id after %s",
    async (_case, respond, traceId) => {
      countCompletions(respond);

      const router = renderCallback("?code=c-1&state=s-1");

      await expectPath(router, "/account/login");
      expect(
        await screen.findByText(`login page {"loginNotice":"unavailable","traceId":"${traceId}"}`),
      ).toBeInTheDocument();
    },
  );

  it("asks for the no-response sentence without a trace id after a failed connection", async () => {
    countCompletions(() => HttpResponse.error());

    const router = renderCallback("?code=c-1&state=s-1");

    await expectPath(router, "/account/login");
    expect(await screen.findByText('login page {"loginNotice":"unavailable"}')).toBeInTheDocument();
  });

  it("[07-01-S74] carries the trace id of a 500 from POST /api/v1/google-sessions to the sign-in page", async () => {
    countCompletions(() =>
      HttpResponse.json(errorBody({ code: "INTERNAL_ERROR", traceId: "9c1d7e2a" }), {
        status: 500,
      }),
    );

    const router = renderCallback("?code=c-1&state=s-1");

    await expectPath(router, "/account/login");
    expect(router.state.location.state).toEqual({
      loginNotice: "unavailable",
      traceId: "9c1d7e2a",
    });
  });

  it("carries the session check's trace id when the session cannot be read afterwards", async () => {
    countCompletions(() => sessionCreatedResponse());
    server.use(
      http.get(CURRENT_SESSION_URL, () =>
        HttpResponse.json(errorBody({ code: "DATABASE_UNAVAILABLE", traceId: "7b6a5c4d" }), {
          status: 503,
        }),
      ),
    );

    const router = renderCallback("?code=c-1&state=s-1");

    await expectPath(router, "/account/login");
    expect(router.state.location.state).toEqual({
      loginNotice: "unavailable",
      traceId: "7b6a5c4d",
    });
  });

  it("asks for the no-response sentence when the session cannot be read afterwards", async () => {
    countCompletions(() => sessionCreatedResponse());
    server.use(http.get(CURRENT_SESSION_URL, () => HttpResponse.error()));

    const router = renderCallback("?code=c-1&state=s-1");

    await expectPath(router, "/account/login");
    expect(await screen.findByText(/"loginNotice":"unavailable"/)).toBeInTheDocument();
  });

  it("goes quietly back when the code or state is missing", async () => {
    const completions = countCompletions(() => sessionCreatedResponse());

    const router = renderCallback("?code=c-1");

    await expectPath(router, "/account/login");
    expect(completions.count()).toBe(0);
  });
});

const LINK = "?code=c-9&state=link.r4nd0m";

describe("Google 回程頁不經過守門", () => {
  it("已登入的人帶連結用途回到回程頁不被帶走: one link request, no sign-in request, no detour", async () => {
    server.use(signedInHandler());
    const links = countLinks(() => profileErrorResponse("ACCOUNT_GOOGLE_LINK_FAILED", 400));
    const sessions = countCompletions(() => sessionCreatedResponse());
    const seen: string[] = [];

    const router = renderCallback(LINK, { before: "/account/profile" });
    router.subscribe((state) => {
      seen.push(state.location.pathname);
    });

    await expectPath(router, "/account/profile");
    expect(links.count()).toBe(1);
    expect(links.bodies).toEqual([{ code: "c-9", state: "link.r4nd0m" }]);
    expect(sessions.count()).toBe(0);
    expect(seen).not.toContain("/dashboard/dashboard");
  });

  it("已登入的人帶登入用途回到回程頁前往儀表板: no sign-in or link request", async () => {
    server.use(signedInHandler());
    const links = countLinks(() => new HttpResponse(null, { status: 204 }));
    const sessions = countCompletions(() => sessionCreatedResponse());

    const router = renderCallback("?code=c-1&state=s-1");

    await expectPath(router, "/dashboard/dashboard");
    expect(router.state.historyAction).toBe("REPLACE");
    expect(sessions.count()).toBe(0);
    expect(links.count()).toBe(0);
  });

  it("a refused link carries the session check's trace id to the sign-in page", async () => {
    countLinks(() => profileErrorResponse("AUTH_REQUIRED", 401));
    server.use(
      http.get(CURRENT_SESSION_URL, () =>
        HttpResponse.json(errorBody({ code: "DATABASE_UNAVAILABLE", traceId: "9c1d7e2a" }), {
          status: 503,
        }),
      ),
    );

    const router = renderCallback(LINK);

    await expectPath(router, "/account/login");
    expect(router.state.location.state).toEqual({
      loginNotice: "unavailable",
      traceId: "9c1d7e2a",
    });
  });

  it("未登入的人帶連結用途回到回程頁: a refused link and refresh end on the sign-in page", async () => {
    const links = countLinks(() => profileErrorResponse("AUTH_REQUIRED", 401));
    const sessions = countCompletions(() => sessionCreatedResponse());

    const router = renderCallback(LINK);

    await expectPath(router, "/account/login");
    expect(links.count()).toBe(1);
    expect(sessions.count()).toBe(0);
  });

  it("未登入的人帶登入用途回到回程頁照常登入: one sign-in request, then the dashboard", async () => {
    let signedIn = false;
    const sessions = countCompletions(() => {
      signedIn = true;
      return sessionCreatedResponse();
    });
    server.use(
      http.get(CURRENT_SESSION_URL, () =>
        signedIn ? HttpResponse.json(sessionBody()) : accountErrorResponse("AUTH_REQUIRED", 401),
      ),
    );

    const router = renderCallback("?code=c-1&state=s-1");

    await expectPath(router, "/dashboard/dashboard");
    expect(sessions.count()).toBe(1);
  });
});

describe("the task invitation stashed before leaving for Google (task-members-settings design D10)", () => {
  const ACCEPT_URL = `${TEST_API_BASE_URL}/api/v1/task-invitation-acceptances`;

  /** Counts acceptances, answering accepted. */
  function countAcceptances(): unknown[] {
    const bodies: unknown[] = [];
    server.use(
      http.post(ACCEPT_URL, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({
          success: true,
          code: "OK",
          message: "Success",
          data: { accepted: true },
          timestamp: "2026-12-17T08:00:00.000Z",
          traceId: "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d",
        });
      }),
    );
    return bodies;
  }

  function signInWorks(): void {
    let signedIn = false;
    countCompletions(() => {
      signedIn = true;
      return sessionCreatedResponse();
    });
    server.use(
      http.get(CURRENT_SESSION_URL, () =>
        signedIn ? HttpResponse.json(sessionBody()) : accountErrorResponse("AUTH_REQUIRED", 401),
      ),
    );
  }

  afterEach(() => {
    window.sessionStorage.clear();
  });

  it("takes the stashed code and accepts it once before the dashboard", async () => {
    const accepted = countAcceptances();
    signInWorks();
    stashTaskInvitation("abc123");

    const router = renderCallback("?code=c-1&state=s-1");

    await expectPath(router, "/dashboard/dashboard");
    expect(accepted).toEqual([{ token: "abc123" }]);
    expect(takeStashedTaskInvitation()).toBeNull();
  });

  it("sends no acceptance when nothing was stashed", async () => {
    const accepted = countAcceptances();
    signInWorks();

    const router = renderCallback("?code=c-1&state=s-1");

    await expectPath(router, "/dashboard/dashboard");
    expect(accepted).toEqual([]);
  });

  it("leaves the stash alone in a link flow", async () => {
    const accepted = countAcceptances();
    server.use(signedInHandler());
    countLinks(() => new HttpResponse(null, { status: 204 }));
    stashTaskInvitation("abc123");

    const router = renderCallback("?code=c-1&state=link.r4nd0m", { before: "/account/profile" });

    await expectPath(router, "/account/login");
    expect(accepted).toEqual([]);
    expect(takeStashedTaskInvitation()).toBe("abc123");
  });
});

describe("連結用途的回程", () => {
  beforeEach(() => {
    server.use(signedInHandler());
  });

  it.each([
    ["?error=access_denied&state=link.r4nd0m", "Google returns an error"],
    ["?state=link.r4nd0m", "there is no code"],
  ])(
    "[01-04-S65] Google 那一側取消後回到個人設定 (%s, %s): no request, back with the failed flag",
    async (search) => {
      const links = countLinks(() => new HttpResponse(null, { status: 204 }));
      const sessions = countCompletions(() => sessionCreatedResponse());

      const router = renderCallback(search, { before: "/account/profile" });

      await expectPath(router, "/account/profile");
      expect(await screen.findByText('profile page {"googleLinkFailed":true}')).toBeInTheDocument();
      expect(router.state.historyAction).toBe("REPLACE");
      expect(links.count()).toBe(0);
      expect(sessions.count()).toBe(0);
    },
  );

  it("前往 Google 時編輯權限被關掉: a 403 PERMISSION_DENIED goes back to the profile with no flag at all", async () => {
    const links = countLinks(() => profileErrorResponse("PERMISSION_DENIED", 403));

    const router = renderCallback(LINK, { before: "/account/profile" });

    await expectPath(router, "/account/profile");
    expect(await screen.findByText("profile page null")).toBeInTheDocument();
    expect(
      screen.queryByText(/googleLinkFailed|googleLinkUnavailable|googleChangeFailed/),
    ).toBeNull();
    expect(router.state.historyAction).toBe("REPLACE");
    expect(router.state.location.search).toBe("");
    expect(links.count()).toBe(1);
  });

  it.each([
    [
      "[01-04-S66] Google 驗證不通過後回到個人設定",
      () => profileErrorResponse("ACCOUNT_GOOGLE_LINK_FAILED", 400),
    ],
    [
      "[01-04-S69] Google 帳號已連在另一個帳號",
      () => profileErrorResponse("ACCOUNT_GOOGLE_LINK_FAILED", 400),
    ],
    ["a 422", () => profileErrorResponse("VALIDATION_FAILED", 422)],
  ])("%s: back to the profile with the failed flag", async (_label, respond) => {
    const links = countLinks(respond);

    const router = renderCallback(LINK, { before: "/account/profile" });

    await expectPath(router, "/account/profile");
    expect(await screen.findByText('profile page {"googleLinkFailed":true}')).toBeInTheDocument();
    expect(router.state.historyAction).toBe("REPLACE");
    expect(router.state.location.search).toBe("");
    expect(links.count()).toBe(1);
  });

  it.each([
    [
      "409",
      () => profileErrorResponse("ACCOUNT_UPDATE_CONFLICT", 409),
      ',"traceId":"4d5e6f7a-8b9c-4d0e-1f2a-3b4c5d6e7f80"',
    ],
    [
      "503",
      () => profileErrorResponse("DATABASE_UNAVAILABLE", 503),
      ',"traceId":"4d5e6f7a-8b9c-4d0e-1f2a-3b4c5d6e7f80"',
    ],
    ["a failed connection", () => HttpResponse.error(), ""],
  ])(
    "[01-04-S104] 完成連結時帳號剛被改過 (%s): back to the profile with the unavailable flag only",
    async (_label, respond, traceKey) => {
      countLinks(respond);

      const router = renderCallback(LINK, { before: "/account/profile" });

      await expectPath(router, "/account/profile");
      expect(
        await screen.findByText(`profile page {"googleLinkUnavailable":true${traceKey}}`),
      ).toBeInTheDocument();
      expect(screen.queryByText(/googleLinkFailed/)).not.toBeInTheDocument();
    },
  );

  it("[07-01-S74] 從 Google 回到個人設定: a 500 from POST /api/v1/google-links carries its trace id", async () => {
    countLinks(() =>
      HttpResponse.json(errorBody({ code: "INTERNAL_ERROR", traceId: "9c1d7e2a" }), {
        status: 500,
      }),
    );

    const router = renderCallback(LINK, { before: "/account/profile" });

    await expectPath(router, "/account/profile");
    expect(router.state.location.state).toEqual({
      googleLinkUnavailable: true,
      traceId: "9c1d7e2a",
    });
  });

  it("[01-04-S77][01-05-S19] 連結 Google 成功後這一台回到登入頁: the cache is cleared, no banner on sign-in", async () => {
    let linked = false;
    countLinks(() => {
      linked = true;
      return new HttpResponse(null, { status: 204 });
    });
    server.use(
      http.get(CURRENT_SESSION_URL, () =>
        linked ? accountErrorResponse("AUTH_REQUIRED", 401) : HttpResponse.json(sessionBody()),
      ),
      http.post(SESSION_REFRESH_URL, () => accountErrorResponse("AUTH_REQUIRED", 401)),
    );
    const client = createQueryClient();
    client.setQueryData(["/api/v1/current-profile"], { data: { name: "sentinel" } });
    const before = sessionSignal(client);

    const router = renderCallback(LINK, { before: "/account/profile", client });

    await expectPath(router, "/account/login");
    expect(before.aborted).toBe(true);
    expect(await screen.findByText("login page null")).toBeInTheDocument();
    expect(router.state.historyAction).toBe("REPLACE");
    expect(client.getQueryData(["/api/v1/current-profile"])).toBeUndefined();
  });

  it("sends the link once even when mounted twice", async () => {
    const links = countLinks(() => profileErrorResponse("ACCOUNT_GOOGLE_LINK_FAILED", 400));

    const router = renderCallback(LINK, { before: "/account/profile" });

    await expectPath(router, "/account/profile");
    expect(links.count()).toBe(1);
  });

  it("shows nothing about the account while the link completes", async () => {
    countLinks(() => profileErrorResponse("ACCOUNT_GOOGLE_LINK_FAILED", 400));

    renderCallback(LINK, { before: "/account/profile" });

    expect(document.body).not.toHaveTextContent("c-9");
    expect(document.body).not.toHaveTextContent(sessionBody().data.user.name);
    await screen.findByText(/profile page/);
  });
});
