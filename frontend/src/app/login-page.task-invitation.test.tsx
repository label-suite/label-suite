/**
 * The sign-in page accepts the task invitation of the mail's link
 * (`/account/login?taskInvitation=…`; task-members-settings design D10, spec
 * account-login 「帶任務邀請參數的登入成功後先送出接受邀請」, auth-guard
 * 「已登入的人不會看到只給未登入的人的頁面」), through the real router and
 * guards. MSW only drives the screens; whether the invitation is really
 * accepted is the backend's business.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { dismissToast } from "@/features/app-shell";
import { TEST_API_BASE_URL, errorBody } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import {
  CURRENT_SESSION_URL,
  SESSIONS_URL,
  SESSION_REFRESH_URL,
  SPEC_MEMBER,
  accountErrorResponse,
  authOptionsHandler,
  sessionBody,
  sessionCreatedResponse,
  signedInHandler,
  signedOutHandlers,
} from "@/test/session-fixtures";

import { App } from "./app";
import { createQueryClient } from "./query-client";
import { createAppRouter, type AppRouter } from "./router";

const ACCEPT_URL = `${TEST_API_BASE_URL}/api/v1/task-invitation-acceptances`;
const LANDING = "/dashboard/dashboard";
const LINK = "/account/login?taskInvitation=abc123";

let router: AppRouter | undefined;
let accepted: unknown[] = [];

function openAt(path: string): AppRouter {
  window.history.replaceState(null, "", path);
  router = createAppRouter();
  render(<App router={router} queryClient={createQueryClient()} />);
  return router;
}

function url(current: AppRouter): string {
  return `${current.state.location.pathname}${current.state.location.search}`;
}

function acceptAnswering(status: 200 | 500): void {
  server.use(
    http.post(ACCEPT_URL, async ({ request }) => {
      accepted.push(await request.json());
      return status === 200
        ? HttpResponse.json({
            success: true,
            code: "OK",
            message: "Success",
            data: { accepted: true },
            timestamp: "2026-12-17T08:00:00.000Z",
            traceId: "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d",
          })
        : HttpResponse.json(errorBody({ code: "INTERNAL_ERROR" }), { status: 500 });
    }),
  );
}

/** Sign-in succeeds; the session answers signed-in only after it. */
function passwordSignInWorks(): void {
  let signedIn = false;
  server.use(
    http.post(SESSION_REFRESH_URL, () => accountErrorResponse("AUTH_REQUIRED", 401)),
    http.post(SESSIONS_URL, () => {
      signedIn = true;
      return sessionCreatedResponse(SPEC_MEMBER);
    }),
    http.get(CURRENT_SESSION_URL, () =>
      signedIn
        ? HttpResponse.json(sessionBody(SPEC_MEMBER))
        : accountErrorResponse("AUTH_REQUIRED", 401),
    ),
  );
}

async function signIn(): Promise<void> {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("電子郵件"), "user@example.com");
  await user.type(screen.getByLabelText("密碼"), "any-phrase");
  await user.click(screen.getByRole("button", { name: "登入" }));
}

beforeEach(() => {
  accepted = [];
  server.use(authOptionsHandler());
});

afterEach(() => {
  dismissToast();
  router?.dispose();
  router = undefined;
  window.history.replaceState(null, "", "/");
  window.sessionStorage.clear();
});

describe("帶任務邀請參數的登入成功後先送出接受邀請", () => {
  it("sends one acceptance with the code after a password sign-in, then lands without the parameter", async () => {
    acceptAnswering(200);
    passwordSignInWorks();
    const current = openAt(LINK);

    await signIn();

    await waitFor(() => {
      expect(url(current)).toBe(LANDING);
    });
    expect(accepted).toEqual([{ token: "abc123" }]);
    expect(await screen.findByRole("heading", { level: 1, name: "儀表板" })).toBeInTheDocument();
  });

  it("sends nothing and keeps the parameter when the sign-in fails", async () => {
    acceptAnswering(200);
    server.use(
      ...signedOutHandlers(),
      http.post(SESSIONS_URL, () => accountErrorResponse("ACCOUNT_INVALID_CREDENTIALS", 401)),
    );
    const current = openAt(LINK);

    await signIn();

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(url(current)).toBe(LINK);
    expect(accepted).toEqual([]);
  });

  it("still lands on the dashboard, with no error shown, when the acceptance fails", async () => {
    acceptAnswering(500);
    passwordSignInWorks();
    const current = openAt(LINK);

    await signIn();

    await waitFor(() => {
      expect(url(current)).toBe(LANDING);
    });
    expect(accepted).toHaveLength(1);
    expect(await screen.findByRole("heading", { level: 1, name: "儀表板" })).toBeInTheDocument();
    expect(screen.queryByText(/邀請/)).toBeNull();
  });

  it("sends nothing without the parameter", async () => {
    acceptAnswering(200);
    passwordSignInWorks();
    const current = openAt("/account/login");

    await signIn();

    await waitFor(() => {
      expect(url(current)).toBe(LANDING);
    });
    expect(accepted).toEqual([]);
  });

  it("shows the same sign-in card with or without the parameter", async () => {
    server.use(...signedOutHandlers());
    openAt("/account/login");
    await screen.findByRole("button", { name: "使用 Google 帳號繼續登入" });
    const plain = screen.getByRole("region", { name: "登入" }).textContent;
    cleanup();
    router?.dispose();

    openAt(LINK);
    await screen.findByRole("button", { name: "使用 Google 帳號繼續登入" });
    const withLink = screen.getByRole("region", { name: "登入" }).textContent;

    expect(withLink).toBe(plain);
  });
});

describe("已登入的人不會看到只給未登入的人的頁面", () => {
  it("accepts first, then goes to the dashboard without drawing the sign-in card", async () => {
    acceptAnswering(200);
    server.use(signedInHandler(SPEC_MEMBER));

    const current = openAt(LINK);

    await waitFor(() => {
      expect(url(current)).toBe(LANDING);
    });
    expect(accepted).toEqual([{ token: "abc123" }]);
    expect(screen.queryByRole("region", { name: "登入" })).toBeNull();
    expect(await screen.findByRole("heading", { level: 1, name: "儀表板" })).toBeInTheDocument();
  });

  it.each([
    "/account/register?taskInvitation=abc123",
    "/account/forgot-password?taskInvitation=abc123",
    "/account/reset-password?taskInvitation=abc123",
  ])("accepts nothing from %s, only the sign-in page reads the parameter", async (path) => {
    acceptAnswering(200);
    server.use(signedInHandler(SPEC_MEMBER));

    const current = openAt(path);

    await waitFor(() => {
      expect(url(current)).toBe(LANDING);
    });
    expect(await screen.findByRole("heading", { level: 1, name: "儀表板" })).toBeInTheDocument();
    expect(accepted).toEqual([]);
  });
});
