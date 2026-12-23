/**
 * Signing out of this browser (spec login-session 「從這一台登出」; sidebar-nav
 * design D11). useSignOut sends one request per press, whatever the answer
 * marks the session signed out, and reports progress so every sign-out
 * button in the shell can show it.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { StrictMode } from "react";
import { Outlet, createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "@/api/mutator";
import { forgetSessionEnd, sessionEndCode } from "@/api/session-end";
import { rememberSession } from "@/api/session-watch";

import { createQueryClient } from "@/app/query-client";
import { TEST_API_BASE_URL, errorBody } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import {
  CURRENT_SESSION_URL,
  SESSION_REFRESH_URL,
  SPEC_MEMBER,
  accountErrorResponse,
  signedInHandler,
} from "@/test/session-fixtures";

import { RequireAuthRoute } from "./route-guards";
import { reloadSessionState, sessionQueryKey, useCachedSessionState } from "./session-query";
import { useSignOut } from "./use-sign-out";

type Router = ReturnType<typeof createMemoryRouter>;

/** A stand-in for a shell sign-out button. */
function SignOutProbe() {
  const { signOut, signingOut } = useSignOut();
  return (
    <button type="button" aria-busy={signingOut} onClick={signOut}>
      {signingOut ? "signing out" : "sign out"}
    </button>
  );
}

/** Watches the cached session above every route, as the app's root does, so no check is dropped on the way. */
function Root() {
  useCachedSessionState();
  return <Outlet />;
}

/** Renders the probe behind RequireAuthRoute, signed in, under StrictMode. */
function renderSignedIn(client: QueryClient = createQueryClient()) {
  server.use(signedInHandler(SPEC_MEMBER));
  const router = createMemoryRouter(
    [
      {
        element: <Root />,
        children: [
          {
            element: <RequireAuthRoute />,
            children: [{ path: "/dashboard/dashboard", element: <SignOutProbe /> }],
          },
          { path: "/account/login", element: <p>login page</p> },
        ],
      },
    ],
    { initialEntries: ["/account/login", "/dashboard/dashboard"], initialIndex: 1 },
  );
  render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <RouterProvider useTransitions={false} router={router} />
      </QueryClientProvider>
    </StrictMode>,
  );
  return { router, client };
}

/** Counts the sign-out requests, answering each with `respond`. */
function countSignOuts(respond: () => Response | Promise<Response>): { count: () => number } {
  let requests = 0;
  server.use(
    http.delete(CURRENT_SESSION_URL, async () => {
      requests += 1;
      return respond();
    }),
  );
  return { count: () => requests };
}

async function expectPath(router: Router, pathname: string): Promise<void> {
  await waitFor(() => {
    expect(router.state.location.pathname).toBe(pathname);
  });
}

describe("useSignOut", () => {
  it("sends one request when pressed twice in the same tick", async () => {
    const signOuts = countSignOuts(async () => {
      await delay("infinite");
      return HttpResponse.error();
    });
    renderSignedIn();
    const button = await screen.findByRole("button", { name: "sign out" });

    act(() => {
      button.click();
      button.click();
    });

    expect(await screen.findByRole("button", { name: "signing out" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
    expect(signOuts.count()).toBe(1);
  });

  it("sends one request while one is in flight", async () => {
    const user = userEvent.setup();
    const signOuts = countSignOuts(async () => {
      await delay("infinite");
      return HttpResponse.error();
    });
    renderSignedIn();

    await user.click(await screen.findByRole("button", { name: "sign out" }));
    await user.click(await screen.findByRole("button", { name: "signing out" }));

    expect(signOuts.count()).toBe(1);
  });

  it("signs out and goes to the sign-in page, replacing the history entry", async () => {
    const user = userEvent.setup();
    const signOuts = countSignOuts(() => new HttpResponse(null, { status: 204 }));
    const { router, client } = renderSignedIn();

    await user.click(await screen.findByRole("button", { name: "sign out" }));

    await expectPath(router, "/account/login");
    expect(signOuts.count()).toBe(1);
    expect(router.state.historyAction).toBe("REPLACE");
    expect(
      client
        .getQueryCache()
        .findAll()
        .map((query) => query.state.data),
    ).toEqual([{ kind: "signedOut", notice: null, traceId: null }]);
  });

  it.each([
    ["登出失敗時畫面仍回到登入頁: no answer", () => HttpResponse.error()],
    [
      "the server answers 503",
      () => HttpResponse.json(errorBody({ code: "DATABASE_UNAVAILABLE" }), { status: 503 }),
    ],
  ])("still goes to the sign-in page when %s", async (_case, respond) => {
    const user = userEvent.setup();
    countSignOuts(respond);
    const { router } = renderSignedIn();

    await user.click(await screen.findByRole("button", { name: "sign out" }));

    await expectPath(router, "/account/login");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("a refusal while signing out", () => {
  const READ_URL = "/api/v1/sample";
  const CLEAN = { kind: "signedOut", notice: null, traceId: null };
  let session = "";

  afterEach(() => {
    forgetSessionEnd();
    rememberSession(null);
    vi.restoreAllMocks();
  });

  /** Presses 「登出」 with the platform's answer held back; every other request hears "no longer valid". */
  async function signingOut(name: string) {
    session = name;
    vi.spyOn(document, "cookie", "get").mockImplementation(() => `__Host-ls_csrf=${session}`);
    const user = userEvent.setup();
    let finish: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (finish = resolve));
    countSignOuts(async () => {
      await held;
      return new HttpResponse(null, { status: 204 });
    });
    const { router, client } = renderSignedIn();
    const button = await screen.findByRole("button", { name: "sign out" });
    const refused = () => accountErrorResponse("AUTH_REQUIRED", 401);
    server.use(
      http.get(CURRENT_SESSION_URL, refused),
      http.get(TEST_API_BASE_URL + READ_URL, refused),
      http.post(SESSION_REFRESH_URL, () => accountErrorResponse("ACCOUNT_SESSION_INVALID", 401)),
    );
    const read = () => apiFetch({ url: READ_URL, method: "GET" }).catch(() => undefined);
    return { user, router, client, button, finish, read };
  }

  it("leaves no sentence when a request of the page hears it", async () => {
    const { user, router, client, button, finish, read } = await signingOut("read");
    await user.click(button);

    await act(read);
    expect(sessionEndCode()).toBeNull();
    finish();

    await expectPath(router, "/account/login");
    expect(client.getQueryData(sessionQueryKey)).toEqual(CLEAN);
  });

  it("leaves no sentence when the check of who is signed in hears it", async () => {
    const { user, router, client, button, finish } = await signingOut("check");
    await user.click(button);

    await act(() => reloadSessionState(client));

    await expectPath(router, "/account/login");
    expect(client.getQueryData(sessionQueryKey)).toEqual(CLEAN);
    finish();
  });

  it("leaves no sentence when either hears it only after the sign-out", async () => {
    const { user, router, client, button, finish, read } = await signingOut("late");
    let answer: () => void = () => undefined;
    const late = new Promise<void>((resolve) => (answer = resolve));
    const reached = vi.fn();
    const refusedLate = async () => {
      reached();
      await late;
      return accountErrorResponse("AUTH_REQUIRED", 401);
    };
    server.use(
      http.get(CURRENT_SESSION_URL, refusedLate),
      http.get(TEST_API_BASE_URL + READ_URL, refusedLate),
    );
    const answers = Promise.all([read(), client.refetchQueries({ queryKey: sessionQueryKey })]);
    await waitFor(() => {
      expect(reached).toHaveBeenCalledTimes(2);
    });
    await user.click(button);
    finish();
    await expectPath(router, "/account/login");

    answer();
    await act(() => answers);

    expect(sessionEndCode()).toBeNull();
    expect(client.getQueryData(sessionQueryKey)).toEqual(CLEAN);
  });
});
