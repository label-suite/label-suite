/**
 * The Google callback for a change of the linked Google account (spec
 * google-account-link, the callback half of 「更換 Google 帳號成功後這一台回到
 * 登入頁」「選到目前連結的 Google 帳號」「更換沒有成功時回到個人設定」;
 * google-account-change api-contract §回程頁的分流, task 6.2). The `change.`
 * prefix finishes the change once, never reads the session and never takes a
 * signed-in visitor to the dashboard.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { StrictMode } from "react";
import { createMemoryRouter, useLocation } from "react-router";
import { RouterProvider } from "react-router/dom";
import { beforeEach, describe, expect, it } from "vitest";

import { getGetCurrentSessionQueryKey } from "@/api/generated/label-suite";
import { createQueryClient } from "@/app/query-client";
import { errorBody } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import {
  GOOGLE_LINK_CHANGES_URL,
  GOOGLE_LINKS_URL,
  profileErrorResponse,
} from "@/test/profile-fixtures";
import {
  CURRENT_SESSION_URL,
  GOOGLE_SESSIONS_URL,
  SESSION_REFRESH_URL,
  accountErrorResponse,
  sessionBody,
  sessionCreatedResponse,
} from "@/test/session-fixtures";

import { GoogleCallbackHandler } from "./google-callback-handler";
import { PublicOnlyRoute } from "./route-guards";

type Router = ReturnType<typeof createMemoryRouter>;

const CALLBACK_PATH = "/account/google/callback";
/** A `change.` state of the real length: the prefix and 43 characters (a made-up sample). */
const CHANGE_STATE = `change.${"a".repeat(43)}`;
const CHANGE = `?code=c-7&state=${CHANGE_STATE}`;
const TRACE_ID = "4d5e6f7a-8b9c-4d0e-1f2a-3b4c5d6e7f80";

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

/** Opens the callback at `search` with the profile page ahead of it in the history. */
function renderCallback(search: string, client: QueryClient = createQueryClient()): Router {
  const router = createMemoryRouter(
    [
      {
        element: <PublicOnlyRoute />,
        children: [{ path: "/account/login", element: <LoginProbe /> }],
      },
      { path: CALLBACK_PATH, element: <GoogleCallbackHandler /> },
      { path: "/account/profile", element: <ProfileProbe /> },
      { path: "/dashboard/dashboard", element: <p>landing</p> },
    ],
    { initialEntries: ["/account/profile", `${CALLBACK_PATH}${search}`], initialIndex: 1 },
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

/** Every request the callback could send, counted; the change answers with `respond`. */
interface Traffic {
  /** Bodies of `POST /api/v1/google-link-changes`. */
  changes: unknown[];
  /** Count of `POST /api/v1/google-links`. */
  links: number;
  /** Count of `POST /api/v1/google-sessions`. */
  sessions: number;
  /** Count of `GET /api/v1/current-session`. */
  sessionReads: number;
}

function watchTraffic(respond: () => Response, signedOutAfterChange = false): Traffic {
  const traffic: Traffic = { changes: [], links: 0, sessions: 0, sessionReads: 0 };
  server.use(
    http.post(GOOGLE_LINK_CHANGES_URL, async ({ request }) => {
      traffic.changes.push(await request.json());
      return respond();
    }),
    http.post(GOOGLE_LINKS_URL, () => {
      traffic.links += 1;
      return new HttpResponse(null, { status: 204 });
    }),
    http.post(GOOGLE_SESSIONS_URL, () => {
      traffic.sessions += 1;
      return sessionCreatedResponse();
    }),
    http.get(CURRENT_SESSION_URL, () => {
      traffic.sessionReads += 1;
      return signedOutAfterChange && traffic.changes.length > 0
        ? accountErrorResponse("AUTH_REQUIRED", 401)
        : HttpResponse.json(sessionBody());
    }),
    http.post(SESSION_REFRESH_URL, () => accountErrorResponse("AUTH_REQUIRED", 401)),
  );
  return traffic;
}

async function expectPath(router: Router, pathname: string): Promise<void> {
  await waitFor(() => {
    expect(router.state.location.pathname).toBe(pathname);
  });
}

let client: QueryClient;

beforeEach(() => {
  client = createQueryClient();
  client.setQueryData(getGetCurrentSessionQueryKey(), { data: { name: "signed-in sentinel" } });
});

describe("更換用途的回程", () => {
  it("[01-04-S147] 更換 Google 帳號後所有裝置重新登入: this device goes to sign-in, no sentence, cache cleared", async () => {
    const traffic = watchTraffic(() => new HttpResponse(null, { status: 204 }), true);
    client.setQueryData(["/api/v1/current-profile"], { data: { name: "sentinel" } });

    const router = renderCallback(CHANGE, client);

    await expectPath(router, "/account/login");
    expect(await screen.findByText("login page null")).toBeInTheDocument();
    expect(router.state.historyAction).toBe("REPLACE");
    expect(traffic.changes).toEqual([{ code: "c-7", state: CHANGE_STATE }]);
    expect(client.getQueryData(["/api/v1/current-profile"])).toBeUndefined();
    expect(screen.queryByRole("alert")).toBeNull();

    await router.navigate(-1);
    await waitFor(() => {
      expect(router.state.location.pathname).not.toBe(CALLBACK_PATH);
    });
  });

  it("更換 Google 帳號時編輯權限被關掉: a 403 PERMISSION_DENIED goes back to the profile with no flag at all", async () => {
    const traffic = watchTraffic(() => profileErrorResponse("PERMISSION_DENIED", 403));

    const router = renderCallback(CHANGE, client);

    await expectPath(router, "/account/profile");
    expect(await screen.findByText("profile page null")).toBeInTheDocument();
    expect(
      screen.queryByText(
        /googleChangeFailed|googleChangeSame|googleLinkFailed|googleLinkUnavailable/,
      ),
    ).toBeNull();
    expect(router.state.historyAction).toBe("REPLACE");
    expect(traffic.changes).toHaveLength(1);
  });

  it("[01-04-S154] 選了目前連結的 Google 帳號: back to the profile with the same-account flag", async () => {
    const traffic = watchTraffic(() =>
      profileErrorResponse("ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED", 409),
    );

    const router = renderCallback(CHANGE, client);

    await expectPath(router, "/account/profile");
    expect(await screen.findByText('profile page {"googleChangeSame":true}')).toBeInTheDocument();
    expect(router.state.historyAction).toBe("REPLACE");
    expect(router.state.location.search).toBe("");
    expect(traffic.changes).toHaveLength(1);
  });

  it.each([
    ["?error=access_denied&state=" + CHANGE_STATE, "Google returns an error"],
    ["?state=" + CHANGE_STATE, "there is no code"],
  ])(
    "[01-04-S156] 更換時在 Google 那一側取消 (%s, %s): no request, back with the failed flag",
    async (search) => {
      const traffic = watchTraffic(() => new HttpResponse(null, { status: 204 }));

      const router = renderCallback(search, client);

      await expectPath(router, "/account/profile");
      expect(
        await screen.findByText('profile page {"googleChangeFailed":true}'),
      ).toBeInTheDocument();
      expect(router.state.historyAction).toBe("REPLACE");
      expect(traffic.changes).toEqual([]);
      expect(traffic.links).toBe(0);
      expect(traffic.sessions).toBe(0);
    },
  );

  it("[01-04-S160] 更換失敗不影響登入狀態: nothing is sent and the session cache stays", async () => {
    const traffic = watchTraffic(() => new HttpResponse(null, { status: 204 }));

    const router = renderCallback(`?error=access_denied&state=${CHANGE_STATE}`, client);

    await expectPath(router, "/account/profile");
    expect(traffic.changes).toEqual([]);
    expect(traffic.sessionReads).toBe(0);
    expect(client.getQueryData(getGetCurrentSessionQueryKey())).toEqual({
      data: { name: "signed-in sentinel" },
    });
  });

  it.each([
    [
      "[01-04-S157] 更換時 Google 驗證不通過",
      () => profileErrorResponse("ACCOUNT_GOOGLE_CHANGE_FAILED", 400),
    ],
    [
      "[01-04-S158] 更換時新的 Google 帳號已連在另一個帳號",
      () => profileErrorResponse("ACCOUNT_GOOGLE_CHANGE_FAILED", 400),
    ],
    ["a 422", () => profileErrorResponse("VALIDATION_FAILED", 422)],
  ])("%s: back to the profile with the failed flag", async (_label, respond) => {
    const traffic = watchTraffic(respond);

    const router = renderCallback(CHANGE, client);

    await expectPath(router, "/account/profile");
    expect(await screen.findByText('profile page {"googleChangeFailed":true}')).toBeInTheDocument();
    expect(router.state.historyAction).toBe("REPLACE");
    expect(traffic.changes).toHaveLength(1);
  });

  it.each([
    [
      "409 ACCOUNT_UPDATE_CONFLICT",
      () => profileErrorResponse("ACCOUNT_UPDATE_CONFLICT", 409),
      { googleLinkUnavailable: true, traceId: TRACE_ID },
    ],
    [
      "500",
      () =>
        HttpResponse.json(errorBody({ code: "INTERNAL_ERROR", traceId: "9c1d7e2a" }), {
          status: 500,
        }),
      { googleLinkUnavailable: true, traceId: "9c1d7e2a" },
    ],
    ["a failed connection", () => HttpResponse.error(), { googleLinkUnavailable: true }],
  ])("%s: back to the profile with the no-response flag", async (_label, respond, state) => {
    watchTraffic(respond);

    const router = renderCallback(CHANGE, client);

    await expectPath(router, "/account/profile");
    expect(router.state.location.state).toEqual(state);
  });

  it("a refused change with no session left goes to the sign-in page", async () => {
    const traffic = watchTraffic(() => profileErrorResponse("AUTH_REQUIRED", 401), true);

    const router = renderCallback(CHANGE, client);

    await expectPath(router, "/account/login");
    expect(traffic.changes).toHaveLength(1);
  });

  it("sends the change once even when mounted twice, without reading the session or detouring", async () => {
    const traffic = watchTraffic(() => profileErrorResponse("ACCOUNT_GOOGLE_CHANGE_FAILED", 400));
    const seen: string[] = [];

    const router = renderCallback(CHANGE, client);
    router.subscribe((state) => {
      seen.push(state.location.pathname);
    });

    await expectPath(router, "/account/profile");
    expect(traffic.changes).toHaveLength(1);
    expect(traffic.links).toBe(0);
    expect(traffic.sessions).toBe(0);
    expect(traffic.sessionReads).toBe(0);
    expect(seen).not.toContain("/dashboard/dashboard");
  });

  it("shows nothing about the account while the change completes", async () => {
    watchTraffic(() => profileErrorResponse("ACCOUNT_GOOGLE_CHANGE_FAILED", 400));

    renderCallback(CHANGE, client);

    expect(document.body).not.toHaveTextContent("c-7");
    expect(document.body).not.toHaveTextContent(CHANGE_STATE);
    await screen.findByText(/profile page/);
  });
});
