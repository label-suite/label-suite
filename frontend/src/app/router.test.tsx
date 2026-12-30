/**
 * The app router (login-auth-guard ui-design §頁面與路由, §元件樹 › 守門; specs
 * auth-guard and frontend-routing). Every test builds its own QueryClient, so
 * the shared "current session" query starts empty, as on a fresh page load.
 */
import type { QueryClient } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { isValidElement, type ReactNode } from "react";
import { matchRoutes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearWorkspaceTabs,
  dismissToast,
  readRouteDeclaration,
  readWorkspaceTabDeclaration,
} from "@/features/app-shell";
import {
  taskOption,
  tasksPageHandler,
} from "@/features/annotation/annotation-list/annotation-fixtures.test-helper";
import {
  workspaceBackend,
  workspaceUrl,
} from "@/features/annotation/annotation-workspace/workspace-fixtures.test-helper";
import { LANGUAGE_STORAGE_KEY, i18n, readStoredLanguage } from "@/lib/i18n";
import { HEALTH_URL, errorBody, healthOkHandler } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import {
  EMAIL_CHANGE_VERIFICATIONS_URL,
  GOOGLE_LINKS_URL,
  preferencesHandler,
  profileErrorResponse,
  profileHandler,
} from "@/test/profile-fixtures";
import {
  CURRENT_SESSION_URL,
  PASSWORD_LINK_CHECKS_URL,
  SAMPLE_ADMIN,
  PASSWORD_LINK_REDEMPTIONS_URL,
  SESSIONS_URL,
  REGISTRATION_VERIFICATIONS_URL,
  SESSION_REFRESH_URL,
  SPEC_MEMBER,
  accountErrorResponse,
  authOptionsHandler,
  passwordLinkCheckResponse,
  sessionBody,
  sessionCreatedResponse,
  signedInHandler,
  signedOutHandlers,
  type AccountErrorCode,
} from "@/test/session-fixtures";
import {
  ROLE_MATRIX_CHANGES_URL,
  ROLE_MATRIX_URL,
  defaultMatrix,
  roleMatrixHandler,
  roleMatrixSavedBody,
} from "@/test/role-matrix-fixtures";
import { USERS_URL, usersHandler } from "@/test/user-fixtures";
import {
  TASK_ID,
  TASK_NAME,
  getTaskHandler,
  taskData,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";

import { App } from "./app";
import { AppRoot } from "./app-root";
import { AppShellLayout } from "./app-shell-layout";
import { createQueryClient } from "./query-client";
import { createAppRouter, type AppRouter } from "./router";
import { TaskInvitationGate } from "./task-invitation-gate";

let seen: string[] = [];
let router: AppRouter | undefined;

/** Puts the browser at `path`, then builds the router and renders the app with a fresh cache. */
function openAt(path: string, client: QueryClient = createQueryClient()): AppRouter {
  window.history.replaceState(null, "", path);
  router = createAppRouter();
  render(<App router={router} queryClient={client} />);
  return router;
}

/** Waits until the router shows `pathname`. */
async function expectPath(current: AppRouter, pathname: string): Promise<void> {
  await waitFor(() => {
    expect(current.state.location.pathname).toBe(pathname);
  });
}

/** How many requests MSW saw for `target` (`GET http://...`). */
function countOf(target: string): number {
  return seen.filter((request) => request === target).length;
}

/** The current-session query fails with `code`, and so does the refresh with `refreshCode`. */
function refusedWith(refreshCode: AccountErrorCode): void {
  server.use(
    http.get(CURRENT_SESSION_URL, () => accountErrorResponse("AUTH_REQUIRED", 401)),
    http.post(SESSION_REFRESH_URL, () => accountErrorResponse(refreshCode, 401)),
  );
}

/** Answers `url` with a 503 DATABASE_UNAVAILABLE error envelope. */
function healthDatabaseUnavailableAt(url: string) {
  return http.get(url, () =>
    HttpResponse.json(errorBody({ code: "DATABASE_UNAVAILABLE" }), { status: 503 }),
  );
}

beforeEach(() => {
  seen = [];
  server.events.on("request:start", ({ request }) => {
    seen.push(`${request.method} ${request.url}`);
  });
  server.use(healthOkHandler(), authOptionsHandler());
});

afterEach(() => {
  server.events.removeAllListeners();
  router?.dispose();
  router = undefined;
  vi.unstubAllEnvs();
  delete document.documentElement.dataset.theme;
  document.title = "";
  window.history.replaceState(null, "", "/");
  // Each test starts as a fresh browser tab: no stored or remembered workspace tabs.
  window.sessionStorage.clear();
  clearWorkspaceTabs();
  // The shell's one notice outlives a test; a test that shows one must not leak it.
  dismissToast();
});

describe("the guard while the session is being checked", () => {
  it("shows no page content until the session query answers", async () => {
    server.use(
      http.get(CURRENT_SESSION_URL, async () => {
        await delay("infinite");
        return HttpResponse.error();
      }),
    );

    openAt("/dashboard/dashboard");
    await waitFor(() => {
      expect(countOf(`GET ${CURRENT_SESSION_URL}`)).toBe(1);
    });

    expect(screen.queryByRole("heading", { name: "儀表板" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "登入" })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(SPEC_MEMBER.name);
    expect(document.body).not.toHaveTextContent(SPEC_MEMBER.email);
  });
});

describe("signed-out visitors", () => {
  beforeEach(() => {
    server.use(...signedOutHandlers());
  });

  it("are sent from the landing page to the sign-in page without keeping history", async () => {
    const before = window.history.length;

    const current = openAt("/dashboard/dashboard");

    await expectPath(current, "/account/login");
    expect(await screen.findByRole("region", { name: "登入" })).toBeInTheDocument();
    expect(window.location.search).toBe("");
    expect(window.history.length).toBe(before);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("are sent from / to the sign-in page", async () => {
    const current = openAt("/");

    await expectPath(current, "/account/login");
    expect(await screen.findByRole("region", { name: "登入" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("are sent from an unknown path through / to the sign-in page", async () => {
    const before = window.history.length;

    const current = openAt("/no-such-page");

    await expectPath(current, "/account/login");
    expect(window.history.length).toBe(before);
    expect(await screen.findByRole("region", { name: "登入" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("are sent quietly from a cancelled Google callback to the sign-in page", async () => {
    const before = window.history.length;

    const current = openAt("/account/google/callback?error=access_denied");

    await expectPath(current, "/account/login");
    expect(window.location.search).toBe("");
    expect(window.history.length).toBe(before);
    expect(await screen.findByRole("region", { name: "登入" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("點忘記密碼前往重設: reach the request page's form from the sign-in page", async () => {
    const user = userEvent.setup();
    const current = openAt("/account/login");
    await screen.findByRole("region", { name: "登入" });

    await user.click(screen.getByRole("link", { name: "忘記密碼？" }));

    await expectPath(current, "/account/forgot-password");
    expect(await screen.findByLabelText("電子郵件")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "寄送重設連結" })).toBeInTheDocument();
  });

  it("go to the landing page after signing in, wherever they started", async () => {
    const user = userEvent.setup();
    let signedIn = false;
    server.use(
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
    const current = openAt("/dashboard/dashboard");
    await expectPath(current, "/account/login");

    await user.type(await screen.findByLabelText("電子郵件"), "user@example.com");
    await user.type(screen.getByLabelText("密碼"), "any-phrase");
    await user.click(screen.getByRole("button", { name: "登入" }));

    await expectPath(current, "/dashboard/dashboard");
    expect(await screen.findByRole("heading", { level: 1, name: "儀表板" })).toBeInTheDocument();
  });
});

describe("signed-in visitors", () => {
  beforeEach(() => {
    server.use(signedInHandler(SPEC_MEMBER));
  });

  it("are sent from the sign-in page to the landing page with one session query", async () => {
    const before = window.history.length;

    const current = openAt("/account/login");

    await expectPath(current, "/dashboard/dashboard");
    expect(await screen.findByRole("heading", { level: 1, name: "儀表板" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "登入" })).not.toBeInTheDocument();
    expect(window.history.length).toBe(before);
    expect(countOf(`GET ${CURRENT_SESSION_URL}`)).toBe(1);
  });

  it("已登入的人開註冊頁直接進儀表板: are sent from the register page without keeping history", async () => {
    const before = window.history.length;

    const current = openAt("/account/register");

    await expectPath(current, "/dashboard/dashboard");
    expect(await screen.findByRole("heading", { level: 1, name: "儀表板" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "建立帳號" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("確認密碼")).not.toBeInTheDocument();
    expect(window.history.length).toBe(before);
  });

  it("已登入的人開申請頁直接進儀表板: are sent from the request page without keeping history", async () => {
    const before = window.history.length;

    const current = openAt("/account/forgot-password");

    await expectPath(current, "/dashboard/dashboard");
    expect(await screen.findByRole("heading", { level: 1, name: "儀表板" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "忘記密碼" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("電子郵件")).not.toBeInTheDocument();
    expect(window.history.length).toBe(before);
  });

  it("已登入的人點開重設連結時連結不被使用: never read or check the link, which still works signed out", async () => {
    const linkValue = "a".repeat(40);
    const linkUrl = `/account/reset-password#${new URLSearchParams({ token: linkValue }).toString()}`;
    server.use(http.post(PASSWORD_LINK_CHECKS_URL, () => passwordLinkCheckResponse("reset")));
    const before = window.history.length;

    const current = openAt(linkUrl);

    await expectPath(current, "/dashboard/dashboard");
    expect(await screen.findByRole("heading", { level: 1, name: "儀表板" })).toBeInTheDocument();
    expect(screen.queryByLabelText("新密碼")).not.toBeInTheDocument();
    expect(window.history.length).toBe(before);
    expect(countOf(`POST ${PASSWORD_LINK_CHECKS_URL}`)).toBe(0);
    expect(countOf(`POST ${PASSWORD_LINK_REDEMPTIONS_URL}`)).toBe(0);
    cleanup();
    current.dispose();

    // Signed out, the same address opens the form: the link was never used.
    server.use(...signedOutHandlers());
    const again = openAt(linkUrl);

    expect(await screen.findByLabelText("新密碼")).toBeInTheDocument();
    expect(again.state.location.pathname).toBe("/account/reset-password");
    expect(countOf(`POST ${PASSWORD_LINK_CHECKS_URL}`)).toBe(1);
  });

  it("沒有設定寄信服務時已登入者開註冊頁前往儀表板: never see the closed notice", async () => {
    server.use(authOptionsHandler({ googleEnabled: false, selfRegistrationEnabled: false }));

    const current = openAt("/account/register");

    await expectPath(current, "/dashboard/dashboard");
    expect(await screen.findByRole("heading", { level: 1, name: "儀表板" })).toBeInTheDocument();
    expect(screen.queryByText("目前不開放自行註冊")).not.toBeInTheDocument();
  });

  it("are sent from the Google callback to the landing page", async () => {
    const current = openAt("/account/google/callback?code=abc&state=xyz");

    await expectPath(current, "/dashboard/dashboard");
  });

  it("are sent from / to the landing page", async () => {
    const current = openAt("/");

    await expectPath(current, "/dashboard/dashboard");
    expect(
      await screen.findByRole("region", { name: "開始你的第一個工作流程" }),
    ).toBeInTheDocument();
  });
});

describe("a session whose system role is not valid counts as signed out (design D11)", () => {
  /** Every location the router moved to, in order, starting at the opened one. */
  let visited: string[] = [];

  beforeEach(() => {
    visited = [];
    // The generated type forbids an unknown role, so the body is written as plain JSON.
    const body = sessionBody(SPEC_MEMBER);
    server.use(
      http.get(CURRENT_SESSION_URL, () =>
        HttpResponse.json({ ...body, data: { user: { ...SPEC_MEMBER, role: "guest" } } }),
      ),
    );
  });

  /** Opens `path` and records every location change from then on. */
  function openRecording(path: string): AppRouter {
    const current = openAt(path);
    visited.push(current.state.location.pathname);
    current.subscribe((state) => {
      if (visited.at(-1) !== state.location.pathname) {
        visited.push(state.location.pathname);
      }
    });
    return current;
  }

  /** Waits for the query and every redirect to finish, then checks the page stayed put. */
  async function expectSettledAt(current: AppRouter, pathname: string): Promise<void> {
    await expectPath(current, pathname);
    expect(await screen.findByRole("region", { name: "登入" })).toBeInTheDocument();
    await act(async () => {
      await delay(50);
    });
    expect(current.state.location.pathname).toBe(pathname);
  }

  it("角色無效時導向登入頁: the landing page redirects once, without signing out", async () => {
    const before = window.history.length;

    const current = openRecording("/dashboard/dashboard");

    await expectSettledAt(current, "/account/login");
    expect(visited).toEqual(["/dashboard/dashboard", "/account/login"]);
    expect(window.history.length).toBe(before);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText("你已登入")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "儀表板" })).not.toBeInTheDocument();
    expect(countOf(`GET ${CURRENT_SESSION_URL}`)).toBe(1);
    expect(countOf(`DELETE ${CURRENT_SESSION_URL}`)).toBe(0);
  });

  it("角色無效時登入頁不被帶走: the sign-in page stays", async () => {
    const current = openRecording("/account/login");

    await expectSettledAt(current, "/account/login");
    expect(visited).toEqual(["/account/login"]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(countOf(`GET ${CURRENT_SESSION_URL}`)).toBe(1);
    expect(countOf(`DELETE ${CURRENT_SESSION_URL}`)).toBe(0);
  });

  it("角色無效時根路徑導向登入頁: / goes to the sign-in page and stays", async () => {
    const current = openRecording("/");

    await expectSettledAt(current, "/account/login");
    expect(visited).not.toContain("/dashboard/dashboard");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(countOf(`DELETE ${CURRENT_SESSION_URL}`)).toBe(0);
  });
});

describe("a failing session check counts as signed out", () => {
  it("shows the no-response sentence after a 503", async () => {
    server.use(healthDatabaseUnavailableAt(CURRENT_SESSION_URL));

    const current = openAt("/dashboard/dashboard");

    await expectPath(current, "/account/login");
    expect(await screen.findByRole("alert")).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
  });

  it("shows the no-response sentence when the connection fails", async () => {
    server.use(http.get(CURRENT_SESSION_URL, () => HttpResponse.error()));

    const current = openAt("/");

    await expectPath(current, "/account/login");
    expect(await screen.findByRole("alert")).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
  });
});

describe("passive sign-out", () => {
  it("shows the expired sentence when the refresh says the session expired", async () => {
    refusedWith("ACCOUNT_SESSION_EXPIRED");

    const current = openAt("/dashboard/dashboard");

    await expectPath(current, "/account/login");
    expect(await screen.findByRole("alert")).toHaveTextContent("登入已過期，請重新登入");
    expect(window.location.search).toBe("");
  });

  it.each([
    ["ACCOUNT_SESSION_EXPIRED", "Session expired, please sign in again"],
    ["ACCOUNT_SESSION_INVALID", "Authentication failed, please sign in"],
  ] as const)("shows the English sentence for %s", async (code, sentence) => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, "en");
    await i18n.changeLanguage(readStoredLanguage());
    refusedWith(code);

    openAt("/dashboard/dashboard");

    expect(await screen.findByRole("alert")).toHaveTextContent(sentence);
  });

  it("shows the sentence once, not again when the sign-in page is reopened", async () => {
    const user = userEvent.setup();
    refusedWith("ACCOUNT_SESSION_EXPIRED");
    const current = openAt("/dashboard/dashboard");
    expect(await screen.findByRole("alert")).toHaveTextContent("登入已過期，請重新登入");

    // Out to the register page and back: the sign-in page opens clean.
    await user.click(await screen.findByRole("link", { name: "前往註冊" }));
    await expectPath(current, "/account/register");
    await user.click(await screen.findByRole("link", { name: "返回登入" }));

    await expectPath(current, "/account/login");
    expect(await screen.findByRole("region", { name: "登入" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows no banner when the refresh finds no session either", async () => {
    refusedWith("AUTH_REQUIRED");

    const current = openAt("/dashboard/dashboard");

    await expectPath(current, "/account/login");
    expect(await screen.findByRole("region", { name: "登入" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("does not show the sentence again after a reload", async () => {
    refusedWith("ACCOUNT_SESSION_INVALID");
    const first = openAt("/dashboard/dashboard");
    await expectPath(first, "/account/login");
    expect(await screen.findByRole("alert")).toHaveTextContent("驗證失敗，請重新登入");

    // A reload: the backend cleared the cookies, the page starts again.
    first.dispose();
    router = undefined;
    refusedWith("AUTH_REQUIRED");
    document.body.innerHTML = "";
    const second = createAppRouter();
    router = second;
    render(<App router={second} queryClient={createQueryClient()} />);

    expect(await screen.findByRole("region", { name: "登入" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("驗證連結落地頁不經過守門", () => {
  /** Every pathname the router passes through from now on. */
  function visited(current: AppRouter): string[] {
    const paths: string[] = [current.state.location.pathname];
    current.subscribe((state) => {
      paths.push(state.location.pathname);
    });
    return paths;
  }

  /** The verification request never answers, so the page stays where the guards left it. */
  function verificationPending(): void {
    server.use(
      http.post(REGISTRATION_VERIFICATIONS_URL, async () => {
        await delay("infinite");
        return HttpResponse.error();
      }),
    );
  }

  it("已登入的人開驗證連結落地頁不被帶走: stays and sends the verification once", async () => {
    server.use(signedInHandler(SPEC_MEMBER));
    verificationPending();

    const current = openAt("/account/verify-email#token=still-usable");
    const paths = visited(current);

    await waitFor(() => {
      expect(countOf(`POST ${REGISTRATION_VERIFICATIONS_URL}`)).toBe(1);
    });
    expect(current.state.location.pathname).toBe("/account/verify-email");
    expect(screen.getByRole("heading", { level: 1, name: "完成註冊" })).toBeInTheDocument();
    expect(paths).not.toContain("/dashboard/dashboard");
  });

  it("未登入的人開驗證連結落地頁不被帶回登入頁: stays without any cookie", async () => {
    server.use(...signedOutHandlers());
    verificationPending();

    const current = openAt("/account/verify-email#token=anything");
    const paths = visited(current);

    await waitFor(() => {
      expect(countOf(`POST ${REGISTRATION_VERIFICATIONS_URL}`)).toBe(1);
    });
    expect(current.state.location.pathname).toBe("/account/verify-email");
    expect(paths).not.toContain("/account/login");
  });

  it("is a route of its own under AppRoot, outside both guards", () => {
    const current = createAppRouter();
    router = current;

    const routes: readonly RouteNode[] = current.routes;
    const children = routes.flatMap((route) => route.children ?? []);
    expect(children.map((route) => route.path)).toContain("/account/verify-email");
  });
});

describe("換 Email 驗證連結落地頁不經過守門", () => {
  /** Every pathname the router passes through from now on. */
  function visited(current: AppRouter): string[] {
    const paths: string[] = [current.state.location.pathname];
    current.subscribe((state) => {
      paths.push(state.location.pathname);
    });
    return paths;
  }

  /** The verification never answers, so the page stays where the guards left it. */
  function verificationPending(): void {
    server.use(
      http.post(EMAIL_CHANGE_VERIFICATIONS_URL, async () => {
        await delay("infinite");
        return HttpResponse.error();
      }),
    );
  }

  it("已登入的人開換 Email 落地頁不被帶走: stays and sends the verification once", async () => {
    server.use(signedInHandler(SPEC_MEMBER));
    verificationPending();

    const current = openAt("/account/verify-email-change#token=still-usable");
    const paths = visited(current);

    await waitFor(() => {
      expect(countOf(`POST ${EMAIL_CHANGE_VERIFICATIONS_URL}`)).toBe(1);
    });
    expect(current.state.location.pathname).toBe("/account/verify-email-change");
    expect(screen.getByRole("heading", { level: 1, name: "變更電子郵件" })).toBeInTheDocument();
    expect(paths).not.toContain("/dashboard/dashboard");
  });

  it("未登入的人開換 Email 落地頁不被帶回登入頁: stays without any cookie", async () => {
    server.use(...signedOutHandlers());
    verificationPending();

    const current = openAt("/account/verify-email-change#token=anything");
    const paths = visited(current);

    await waitFor(() => {
      expect(countOf(`POST ${EMAIL_CHANGE_VERIFICATIONS_URL}`)).toBe(1);
    });
    expect(current.state.location.pathname).toBe("/account/verify-email-change");
    expect(paths).not.toContain("/account/login");
  });

  it("is a route of its own under AppRoot, outside both guards", () => {
    const current = createAppRouter();
    router = current;

    const routes: readonly RouteNode[] = current.routes;
    const children = routes.flatMap((route) => route.children ?? []);
    expect(children.map((route) => route.path)).toContain("/account/verify-email-change");
  });
});

describe("Google 回程頁不經過守門", () => {
  it("is a route of its own under AppRoot, outside both guards", () => {
    const current = createAppRouter();
    router = current;

    const routes: readonly RouteNode[] = current.routes;
    const children = routes.flatMap((route) => route.children ?? []);
    expect(children.map((route) => route.path)).toContain("/account/google/callback");
  });

  it("keeps a signed-in visitor finishing a link on the profile page, not the dashboard", async () => {
    server.use(
      signedInHandler(SPEC_MEMBER),
      profileHandler(),
      preferencesHandler(),
      http.post(GOOGLE_LINKS_URL, () => profileErrorResponse("ACCOUNT_GOOGLE_LINK_FAILED", 400)),
    );

    const current = openAt("/account/google/callback?code=abc&state=link.xyz");

    await expectPath(current, "/account/profile");
  });
});

describe("browser titles", () => {
  it("names the sign-in page and follows the language", async () => {
    server.use(...signedOutHandlers());
    const user = userEvent.setup();

    openAt("/account/login");

    await waitFor(() => {
      expect(document.title).toBe("Label Suite — 登入");
    });
    await user.click(screen.getByRole("button", { name: /ZH/ }));
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — Sign In");
    });
  });

  it("註冊頁的瀏覽器標題: names the register page and follows the language", async () => {
    server.use(...signedOutHandlers());
    const user = userEvent.setup();

    openAt("/account/register");

    await waitFor(() => {
      expect(document.title).toBe("Label Suite — 建立帳號");
    });
    await user.click(await screen.findByRole("button", { name: /ZH/ }));
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — Create Account");
    });
  });

  it("註冊頁的瀏覽器標題: is the same while the closed notice is shown", async () => {
    server.use(
      ...signedOutHandlers(),
      authOptionsHandler({ googleEnabled: false, selfRegistrationEnabled: false }),
    );

    openAt("/account/register");

    expect(await screen.findByRole("heading", { name: "目前不開放自行註冊" })).toBeInTheDocument();
    expect(document.title).toBe("Label Suite — 建立帳號");
  });

  it("驗證連結落地頁的瀏覽器標題: names the landing page and follows the language", async () => {
    server.use(...signedOutHandlers());
    const user = userEvent.setup();

    openAt("/account/verify-email");

    await waitFor(() => {
      expect(document.title).toBe("Label Suite — 完成註冊");
    });
    await user.click(await screen.findByRole("button", { name: /ZH/ }));
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — Finish Signing Up");
    });
  });

  it("換 Email 驗證連結落地頁的瀏覽器標題: names the landing page and follows the language", async () => {
    server.use(...signedOutHandlers());
    const user = userEvent.setup();

    openAt("/account/verify-email-change");

    await waitFor(() => {
      expect(document.title).toBe("Label Suite — 變更電子郵件");
    });
    await user.click(await screen.findByRole("button", { name: /ZH/ }));
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — Change Email");
    });
  });

  it("申請頁的瀏覽器標題: names the request page and follows the language", async () => {
    server.use(...signedOutHandlers());
    const user = userEvent.setup();

    openAt("/account/forgot-password");

    await waitFor(() => {
      expect(document.title).toBe("Label Suite — 忘記密碼");
    });
    await user.click(await screen.findByRole("button", { name: /ZH/ }));
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — Forgot Password");
    });
  });

  it("設定密碼頁的瀏覽器標題: names the set-password page and follows the language", async () => {
    server.use(...signedOutHandlers());
    const user = userEvent.setup();

    openAt("/account/reset-password");

    await waitFor(() => {
      expect(document.title).toBe("Label Suite — 重設密碼");
    });
    await user.click(await screen.findByRole("button", { name: /ZH/ }));
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — Reset Password");
    });
  });

  it("任務詳情的瀏覽器標題: names the page, never the task, and follows the language", async () => {
    server.use(signedInHandler(SPEC_MEMBER), getTaskHandler(taskData()).handler);
    const user = userEvent.setup();

    openAt(`/task-management/task-detail?task_id=${TASK_ID}`);

    expect(await screen.findByRole("heading", { level: 1, name: TASK_NAME })).toBeInTheDocument();
    expect(document.title).toBe("Label Suite — 任務詳情");
    await user.click(await screen.findByRole("button", { name: /ZH/ }));
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — Task Detail");
    });
  });

  it("儀表板的瀏覽器標題: names the dashboard and follows the language", async () => {
    server.use(signedInHandler(SPEC_MEMBER));
    const user = userEvent.setup();

    openAt("/dashboard/dashboard");

    await waitFor(() => {
      expect(document.title).toBe("Label Suite — 儀表板");
    });
    await user.click(await screen.findByRole("button", { name: /ZH/ }));
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — Dashboard");
    });
  });
});

describe("the user management page (06-01 §存取與分頁切換)", () => {
  it("[06-01-S03] sends a signed-out visitor to the sign-in page without keeping history", async () => {
    server.use(...signedOutHandlers());
    const before = window.history.length;

    const current = openAt("/admin/user-management");

    await expectPath(current, "/account/login");
    expect(await screen.findByRole("region", { name: "登入" })).toBeInTheDocument();
    expect(window.history.length).toBe(before);
    expect(countOf(`GET ${USERS_URL}`)).toBe(0);
  });

  it("[06-01-S04] sends a platform member to the dashboard, never asking for an account", async () => {
    server.use(signedInHandler(SPEC_MEMBER));
    const before = window.history.length;

    const current = openAt("/admin/user-management");

    await expectPath(current, "/dashboard/dashboard");
    expect(await screen.findByRole("heading", { level: 1, name: "儀表板" })).toBeInTheDocument();
    expect(window.history.length).toBe(before);
    expect(screen.queryByRole("table", { name: "使用者列表" })).not.toBeInTheDocument();
    expect(countOf(`GET ${USERS_URL}`)).toBe(0);
  });

  it("[06-01-S01] lands an administrator on the current 使用者管理 tab with the account list", async () => {
    server.use(signedInHandler(SAMPLE_ADMIN), usersHandler());

    const current = openAt("/admin/user-management");

    expect(
      await screen.findByRole("heading", { level: 1, name: "使用者管理" }),
    ).toBeInTheDocument();
    const tabs = screen.getByRole("tablist", { name: "管理功能分頁" });
    expect(within(tabs).getByRole("tab", { name: "使用者管理" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(await screen.findByRole("cell", { name: "Alex Wang" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "使用者列表" })).toBeInTheDocument();
    expect(current.state.location.pathname).toBe("/admin/user-management");
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — 使用者管理");
    });
  });

  it("links the 角色設定 tab to the role settings address, not selected", async () => {
    server.use(signedInHandler(SAMPLE_ADMIN), usersHandler());

    openAt("/admin/user-management");

    const tab = await screen.findByRole("tab", { name: "角色設定" });
    expect(tab).toHaveAttribute("href", "/admin/role-settings");
    expect(tab).toHaveAttribute("aria-selected", "false");
  });

  it("[07-01-S08] reads the role label as 系統管理員 on the page, and 一般使用者 again on the dashboard", async () => {
    const user = userEvent.setup();
    server.use(signedInHandler(SAMPLE_ADMIN), usersHandler());

    const current = openAt("/admin/user-management");
    await screen.findByRole("table", { name: "使用者列表" });

    const chipRole = () => screen.getByTestId("role-indicator").textContent;
    expect(chipRole()).toBe("系統管理員");

    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await expectPath(current, "/dashboard/dashboard");
    await waitFor(() => {
      expect(chipRole()).toBe("一般使用者");
    });
  });
});

describe("the role settings page (06-02 §進到角色設定)", () => {
  // 06-02-S01's route half: the tab leads to the page; the whole journey is e2e 10.1.
  it("[06-01-S02] switches from 使用者管理 to the current 角色設定 tab without falling back to the dashboard", async () => {
    const user = userEvent.setup();
    server.use(signedInHandler(SAMPLE_ADMIN), usersHandler(), roleMatrixHandler());

    const current = openAt("/admin/user-management");
    await user.click(await screen.findByRole("tab", { name: "角色設定" }));

    await expectPath(current, "/admin/role-settings");
    expect(await screen.findByRole("heading", { level: 1, name: "角色設定" })).toBeInTheDocument();
    expect(screen.getByText("設定系統角色與任務角色的功能存取權限")).toBeInTheDocument();
    const tabs = screen.getByRole("tablist", { name: "管理功能分頁" });
    expect(within(tabs).getByRole("tab", { name: "角色設定" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(within(tabs).getByRole("tab", { name: "使用者管理" })).toHaveAttribute(
      "aria-selected",
      "false",
    );
    expect(
      await screen.findByRole("heading", { level: 2, name: "角色權限矩陣" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — 角色設定");
    });
  });

  it("[06-02-S21] sends a platform member to the dashboard, replacing history and reading nothing", async () => {
    server.use(signedInHandler(SPEC_MEMBER));
    const before = window.history.length;

    const current = openAt("/admin/role-settings");

    await expectPath(current, "/dashboard/dashboard");
    expect(await screen.findByRole("heading", { level: 1, name: "儀表板" })).toBeInTheDocument();
    expect(window.history.length).toBe(before);
    expect(countOf(`GET ${ROLE_MATRIX_URL}`)).toBe(0);
    expect(seen.some((request) => request.startsWith(`GET ${ROLE_MATRIX_CHANGES_URL}`))).toBe(
      false,
    );
  });

  it("[06-02-S22] sends a signed-out visitor to the sign-in page, reading no matrix", async () => {
    server.use(...signedOutHandlers());
    const before = window.history.length;

    const current = openAt("/admin/role-settings");

    await expectPath(current, "/account/login");
    expect(await screen.findByRole("region", { name: "登入" })).toBeInTheDocument();
    expect(window.history.length).toBe(before);
    expect(countOf(`GET ${ROLE_MATRIX_URL}`)).toBe(0);
    expect(seen.some((request) => request.startsWith(`GET ${ROLE_MATRIX_CHANGES_URL}`))).toBe(
      false,
    );
  });

  it("[06-02-S14] switches back to 使用者管理 after a successful save, where the list loads and the add form opens", async () => {
    const user = userEvent.setup();
    server.use(
      signedInHandler(SAMPLE_ADMIN),
      usersHandler(),
      roleMatrixHandler(),
      http.put(ROLE_MATRIX_URL, () =>
        HttpResponse.json(
          roleMatrixSavedBody(
            true,
            defaultMatrix(4, [
              { roleKey: "project_leader", permissionKey: "annotation.review", allowed: true },
            ]),
          ),
        ),
      ),
    );

    const current = openAt("/admin/role-settings");
    await screen.findByRole("table", { name: "角色權限矩陣" });
    await user.click(screen.getByRole("button", { name: "編輯" }));
    await user.click(
      screen.getByRole("checkbox", { name: "專案負責人 × 以 reviewer 模式執行審核" }),
    );
    await user.click(screen.getByRole("button", { name: "儲存" }));
    expect(await screen.findByText("角色權限設定已儲存")).toBeInTheDocument();
    expect(current.state.location.pathname).toBe("/admin/role-settings");
    await user.click(screen.getByRole("tab", { name: "使用者管理" }));

    await expectPath(current, "/admin/user-management");
    expect(await screen.findByRole("cell", { name: "Alex Wang" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "新增使用者" }));
    expect(await screen.findByRole("dialog", { name: "新增使用者" })).toBeInTheDocument();
  });

  it("[06-02-S55] shows the saved notice in the bottom-right corner", async () => {
    const user = userEvent.setup();
    server.use(
      signedInHandler(SAMPLE_ADMIN),
      roleMatrixHandler(),
      http.put(ROLE_MATRIX_URL, () =>
        HttpResponse.json(
          roleMatrixSavedBody(
            true,
            defaultMatrix(4, [
              { roleKey: "project_leader", permissionKey: "annotation.review", allowed: true },
            ]),
          ),
        ),
      ),
    );

    openAt("/admin/role-settings");
    await screen.findByRole("table", { name: "角色權限矩陣" });
    await user.click(screen.getByRole("button", { name: "編輯" }));
    await user.click(
      screen.getByRole("checkbox", { name: "專案負責人 × 以 reviewer 模式執行審核" }),
    );
    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await screen.findByText("角色權限設定已儲存")).toBeInTheDocument();
    expect(document.querySelector('[data-slot="toast-viewport"]')).toHaveAttribute(
      "data-placement",
      "bottom-end",
    );
  });

  it("[06-02-S56] shows the general save failure in the bottom-right corner", async () => {
    const user = userEvent.setup();
    server.use(
      signedInHandler(SAMPLE_ADMIN),
      roleMatrixHandler(),
      http.put(ROLE_MATRIX_URL, () =>
        HttpResponse.json(errorBody({ code: "INTERNAL_ERROR" }), { status: 500 }),
      ),
    );

    openAt("/admin/role-settings");
    await screen.findByRole("table", { name: "角色權限矩陣" });
    await user.click(screen.getByRole("button", { name: "編輯" }));
    await user.click(
      screen.getByRole("checkbox", { name: "專案負責人 × 以 reviewer 模式執行審核" }),
    );
    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(
      await screen.findByText("無法儲存角色權限設定，你的修改仍保留。請再按一次儲存。"),
    ).toBeInTheDocument();
    expect(document.querySelector('[data-slot="toast-viewport"]')).toHaveAttribute(
      "data-placement",
      "bottom-end",
    );
  });

  it("編輯中途被降為平台成員: a refused save takes a demoted admin to the dashboard, replacing history, with no notice", async () => {
    const user = userEvent.setup();
    let demoted = false;
    server.use(
      http.get(CURRENT_SESSION_URL, () =>
        HttpResponse.json(sessionBody(demoted ? SPEC_MEMBER : SAMPLE_ADMIN)),
      ),
      roleMatrixHandler(),
      http.put(ROLE_MATRIX_URL, () => {
        demoted = true;
        return HttpResponse.json(
          { ...errorBody({ code: "INTERNAL_ERROR" }), code: "PERMISSION_DENIED" },
          { status: 403 },
        );
      }),
    );
    const before = window.history.length;

    const current = openAt("/admin/role-settings");
    await screen.findByRole("table", { name: "角色權限矩陣" });
    await user.click(screen.getByRole("button", { name: "編輯" }));
    await user.click(
      screen.getByRole("checkbox", { name: "專案負責人 × 以 reviewer 模式執行審核" }),
    );
    await user.click(screen.getByRole("button", { name: "儲存" }));

    await expectPath(current, "/dashboard/dashboard");
    expect(window.history.length).toBe(before);
    expect(screen.queryByText("無法儲存角色權限設定，你的修改仍保留。請再按一次儲存。")).toBeNull();
    expect(screen.queryByRole("heading", { name: "無法開啟角色權限設定" })).toBeNull();
    // The shell keeps one toast across tests; this page must not have shown an error one.
    expect(document.querySelector("[data-slot=toast][data-variant=error]")).toBeNull();
  });

  it("reads the role label 系統管理員, and System Admin in English", async () => {
    const user = userEvent.setup();
    server.use(signedInHandler(SAMPLE_ADMIN), roleMatrixHandler());

    openAt("/admin/role-settings");
    await screen.findByRole("heading", { level: 1, name: "角色設定" });

    const chipRole = () => screen.getByTestId("role-indicator").textContent;
    expect(chipRole()).toBe("系統管理員");
    await user.click(screen.getByRole("button", { name: /ZH/ }));
    await waitFor(() => {
      expect(chipRole()).toBe("System Admin");
    });
    expect(document.body.textContent).not.toContain("Super Admin");
  });

  it("shows one workspace tab named 角色設定, with no chip", async () => {
    server.use(signedInHandler(SAMPLE_ADMIN), roleMatrixHandler());

    openAt("/admin/role-settings");

    const strip = await screen.findByRole("tablist", { name: "工作頁籤" });
    await waitFor(() => {
      expect(
        within(strip)
          .getAllByRole("tab")
          .map((tab) => tab.textContent),
      ).toEqual(["角色設定"]);
    });
  });
});

describe("createAppRouter in development mode", () => {
  beforeEach(() => {
    server.use(...signedOutHandlers());
  });

  it("opens the health page without signing in and keeps its URL", async () => {
    const current = openAt("/dev/health");

    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("系統健康檢查");
    expect(current.state.location.pathname).toBe("/dev/health");
    expect(countOf(`GET ${CURRENT_SESSION_URL}`)).toBe(0);
  });

  it("opens the component gallery directly and keeps its URL", async () => {
    const current = openAt("/dev/gallery");

    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("元件展示");
    expect(current.state.location.pathname).toBe("/dev/gallery");
  });

  it("sends / to the sign-in page, not to the health page", async () => {
    const current = openAt("/");

    await expectPath(current, "/account/login");
    expect(countOf(`GET ${HEALTH_URL}`)).toBe(0);
  });

  it("offers no language switch on either developer page", async () => {
    const current = openAt("/dev/health");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("系統健康檢查");
    expectNoLanguageSwitch();

    await act(async () => {
      await current.navigate("/dev/gallery");
    });
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("元件展示");
    expectNoLanguageSwitch();
  });

  it("離開展示頁不還原外觀: stays dark on the health page, which has no switch", async () => {
    const user = userEvent.setup();
    const current = openAt("/dev/gallery");
    await user.click(await screen.findByRole("button", { name: "切換為深色模式" }));
    expect(document.documentElement.dataset.theme).toBe("dark");

    await act(async () => {
      await current.navigate("/dev/health");
    });

    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("系統健康檢查");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(screen.queryByRole("button", { name: /切換為(深|淺)色模式/ })).toBeNull();
  });
});

describe("the tab fixtures in development mode (workspace-tabs design D9)", () => {
  it("開發模式的頁籤夾具頁經過登入守門", async () => {
    server.use(...signedOutHandlers());
    const current = openAt("/dev/tabs");

    await expectPath(current, "/account/login");
    expect(screen.queryByText("頁籤夾具")).not.toBeInTheDocument();
  });

  it("開發模式的頁籤夾具頁畫在外殼裡", async () => {
    server.use(signedInHandler(SPEC_MEMBER));
    const current = openAt("/dev/tabs");

    expect(await screen.findByRole("heading", { level: 1, name: "頁籤夾具" })).toBeInTheDocument();
    expect(current.state.location.pathname).toBe("/dev/tabs");
    expect(screen.getByRole("navigation", { name: "主導覽" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "頁籤夾具", selected: true })).toBeInTheDocument();
  });

  it("夾具頁沒有掛載時夾具頁籤的標題仍畫得出來: the namespace is registered with the router", () => {
    router = createAppRouter();

    expect(i18n.t("pageName.plainA", { ns: "devTabFixtures", lng: "zh-TW" })).toBe("示範頁面 A");
    expect(i18n.t("pageName.plainA", { ns: "devTabFixtures", lng: "en" })).toBe("Sample page A");
  });
});

describe("createAppRouter in a production build", () => {
  beforeEach(() => {
    vi.stubEnv("DEV", false);
    server.use(...signedOutHandlers());
  });

  it("sends / to the sign-in page after one session query", async () => {
    const current = openAt("/");

    await expectPath(current, "/account/login");
    expect(await screen.findByRole("region", { name: "登入" })).toBeInTheDocument();
    expect(countOf(`GET ${CURRENT_SESSION_URL}`)).toBe(1);
    expect(countOf(`GET ${HEALTH_URL}`)).toBe(0);
  });

  it("正式建置含註冊頁與驗證連結落地頁: opens both pages without signing in", async () => {
    const register = openAt("/account/register");
    expect(await screen.findByRole("heading", { level: 1, name: "建立帳號" })).toBeInTheDocument();
    expect(register.state.location.pathname).toBe("/account/register");
    cleanup();
    register.dispose();

    const landing = openAt("/account/verify-email");
    expect(await screen.findByRole("heading", { level: 1, name: "完成註冊" })).toBeInTheDocument();
    expect(landing.state.location.pathname).toBe("/account/verify-email");
  });

  it("正式建置含申請頁與設定密碼頁: opens both pages without signing in", async () => {
    const request = openAt("/account/forgot-password");
    expect(await screen.findByRole("heading", { level: 1, name: "忘記密碼" })).toBeInTheDocument();
    expect(request.state.location.pathname).toBe("/account/forgot-password");
    cleanup();
    request.dispose();

    const reset = openAt("/account/reset-password");
    expect(await screen.findByText("連結無法使用，請重新申請")).toBeInTheDocument();
    expect(reset.state.location.pathname).toBe("/account/reset-password");
  });

  it("正式建置沒有頁籤夾具頁: a signed-in visit to /dev/tabs lands on the dashboard", async () => {
    server.use(signedInHandler(SPEC_MEMBER));
    const current = openAt("/dev/tabs");

    await expectPath(current, "/dashboard/dashboard");
    expect(await screen.findByRole("tab", { name: "儀表板" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "頁籤夾具" })).not.toBeInTheDocument();
  });

  it("正式建置含新增任務: /task-management/task-new matches New Task with its declaration", () => {
    const current = createAppRouter();
    router = current;

    const matches = matchRoutes(current.routes, "/task-management/task-new") ?? [];
    const page = matches.at(-1)?.route;
    expect(page?.path).toBe("/task-management/task-new");
    expect(page?.lazy).toBeDefined();
    expect(readRouteDeclaration([page?.handle])).toEqual({ navKey: "taskManagement" });
    expect(readWorkspaceTabDeclaration([page?.handle])).toEqual({
      kind: "taskNew",
      title: "workspaceTabs.pageName.taskNew",
      iconNavKey: "taskManagement",
      identity: "single",
      reportsUnsaved: true,
    });
  });

  it("正式建置含任務詳情: a project leader stays on the page and sees the task's name as the h1", async () => {
    server.use(signedInHandler(SPEC_MEMBER), getTaskHandler(taskData()).handler);
    const url = `/task-management/task-detail?task_id=${TASK_ID}`;

    const current = openAt(url);

    expect(await screen.findByRole("heading", { level: 1, name: TASK_NAME })).toBeInTheDocument();
    expect(`${current.state.location.pathname}${current.state.location.search}`).toBe(url);
    const page = (matchRoutes(current.routes, "/task-management/task-detail") ?? []).at(-1)?.route;
    expect(readRouteDeclaration([page?.handle])).toEqual({ navKey: "taskManagement" });
    expect(readWorkspaceTabDeclaration([page?.handle])).toMatchObject({
      kind: "taskDetail",
      taskIdParam: { query: "task_id" },
      identity: "viewState",
    });
  });

  it("正式建置含標記清單: an annotator stays on the list and sees its title", async () => {
    server.use(signedInHandler(SPEC_MEMBER), tasksPageHandler({ items: [taskOption()] }));
    const url = "/annotation/annotation-list?entry=nav";

    const current = openAt(url);

    expect(await screen.findByRole("heading", { level: 1, name: "標記清單" })).toBeInTheDocument();
    expect(`${current.state.location.pathname}${current.state.location.search}`).toBe(url);
  });

  it("正式建置含標記工作區: an annotator stays on his item and sees the left column", async () => {
    server.use(signedInHandler(SPEC_MEMBER), ...workspaceBackend(3).handlers);
    const url = workspaceUrl(2);

    const current = openAt(url);

    expect(await screen.findByText("CANARY-題目 2")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "標記清單" })).toBeInTheDocument();
    expect(`${current.state.location.pathname}${current.state.location.search}`).toBe(url);
    const page = (matchRoutes(current.routes, "/annotation/annotation-workspace") ?? []).at(-1);
    expect(readRouteDeclaration([page?.route.handle])).toEqual({ navKey: "annotation" });
    expect(readWorkspaceTabDeclaration([page?.route.handle])).toMatchObject({
      kind: "annotationWorkspace",
      taskIdParam: { query: "task_id" },
      identity: {
        params: [
          "task_id",
          {
            name: "role",
            values: ["annotator", "reviewer", "project_leader"],
            default: "annotator",
          },
        ],
      },
      reportsUnsaved: true,
    });
  });

  it.each([
    "/dev/health",
    "/dev/gallery",
    "/dev/tabs",
    "/dev/tabs/item-list",
    "/dev/tabs/item-workspace",
  ])("does not register %s", async (path) => {
    const current = openAt(path);

    await expectPath(current, "/account/login");
    expect(screen.queryByText("系統健康檢查")).not.toBeInTheDocument();
    expect(screen.queryByText("元件展示")).not.toBeInTheDocument();
    expect(countOf(`GET ${HEALTH_URL}`)).toBe(0);
  });
});

/** Asserts the page has no control that could change the interface language. */
function expectNoLanguageSwitch(): void {
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  const languageName = /語言|language|english|中文|繁體|zh-TW|\ben\b|^ZH|^EN/i;
  // The gallery shows sample selects (List Toolbar, Pagination); none may be a
  // language picker, by its name or by any of its options.
  for (const select of screen.queryAllByRole("combobox")) {
    expect(select).not.toHaveAccessibleName(languageName);
    for (const option of within(select).queryAllByRole("option")) {
      expect(option.textContent).not.toMatch(languageName);
    }
  }
  for (const role of ["button", "link", "radio", "switch", "menuitem", "tab"] as const) {
    expect(screen.queryAllByRole(role, { name: languageName })).toEqual([]);
  }
}

/** The parts of a route the declaration check reads. */
interface RouteNode {
  /** The route's path, when it has one. */
  path?: string;
  /** What it draws. */
  element?: ReactNode;
  /** Its declaration for the shell. */
  handle?: unknown;
  /** A lazily loaded page (the developer fixtures). */
  lazy?: unknown;
  /** Child routes. */
  children?: RouteNode[];
}

/**
 * The route draws a page, eagerly or lazily. A route with children only wraps
 * them (a guard such as RequireSystemAdminRoute); its children are the pages.
 */
function drawsPage(route: RouteNode): boolean {
  return (route.element !== undefined || route.lazy !== undefined) && route.children === undefined;
}

/** Whether `route` draws the shell, on its own or behind the gate that handles an invitation link. */
function drawsShell(route: RouteNode): boolean {
  const { element } = route;
  if (!isValidElement<{ children?: ReactNode }>(element)) return false;
  const drawn = element.type === TaskInvitationGate ? element.props.children : element;
  return isValidElement(drawn) && drawn.type === AppShellLayout;
}

/** A declaration the shell can read: the same check AppShellLayout uses, so a typo fails here. */
function declaresNavKey(handle: unknown): boolean {
  return readRouteDeclaration([handle]) !== null;
}

/**
 * Every route with an element under the shell layout that declares no known
 * `navKey`, named by its path (clarification P3): no default fills the gap.
 */
function routesMissingNavKey(routes: readonly RouteNode[], insideShell = false): string[] {
  return routes.flatMap((route) => {
    const inside = insideShell || drawsShell(route);
    const own =
      insideShell && drawsPage(route) && !declaresNavKey(route.handle)
        ? [route.path ?? "(no path)"]
        : [];
    return [...own, ...routesMissingNavKey(route.children ?? [], inside)];
  });
}

/** The same check the tab layer uses, so a typo or a missing tone fails here. */
function declaresWorkspaceTab(handle: unknown): boolean {
  return readWorkspaceTabDeclaration([handle]) !== null;
}

/**
 * Every route with an element under the shell layout whose `handle.workspaceTab`
 * is missing or invalid, named by its path (workspace-tabs design D2).
 */
function routesMissingWorkspaceTab(routes: readonly RouteNode[], insideShell = false): string[] {
  return routes.flatMap((route) => {
    const inside = insideShell || drawsShell(route);
    const own =
      insideShell && drawsPage(route) && !declaresWorkspaceTab(route.handle)
        ? [route.path ?? "(no path)"]
        : [];
    return [...own, ...routesMissingWorkspaceTab(route.children ?? [], inside)];
  });
}

describe("the shell's routes declare their workspace tab (workspace-tabs design D2)", () => {
  it("has a valid workspaceTab on every route under the shell; the dashboard's is its page name", () => {
    const current = createAppRouter();
    router = current;

    const routes: readonly RouteNode[] = current.routes;
    expect(routesMissingWorkspaceTab(routes)).toEqual([]);
    const shell = routes
      .flatMap((route) => route.children ?? [])
      .flatMap((route) => route.children ?? [])
      .find(drawsShell);
    const dashboard = shell?.children?.find((route) => route.path === "/dashboard/dashboard");
    expect(readWorkspaceTabDeclaration([dashboard?.handle])).toEqual({
      kind: "dashboard",
      title: "workspaceTabs.pageName.dashboard",
      iconNavKey: "dashboard",
      identity: "viewState",
      reportsUnsaved: false,
    });
  });

  it("fails and names the path of a route under the shell with no or an invalid workspaceTab", () => {
    const valid = {
      kind: "dashboard",
      title: "workspaceTabs.pageName.dashboard",
      iconNavKey: "dashboard",
      identity: "viewState",
      reportsUnsaved: false,
    };
    const tree: RouteNode[] = [
      {
        element: <AppShellLayout />,
        children: [
          { path: "/dashboard/dashboard", element: <p />, handle: { workspaceTab: valid } },
          { path: "/task-management/task-list", element: <p />, handle: { navKey: "dashboard" } },
          {
            path: "/annotation/annotation-workspace",
            element: <p />,
            handle: {
              workspaceTab: {
                ...valid,
                title: {
                  chip: { param: "mode", values: {}, fallback: { key: "k", tone: "danger" } },
                  kindNameKey: "k",
                },
              },
            },
          },
        ],
      },
      { path: "/account/login", element: <p /> },
    ];

    expect(routesMissingWorkspaceTab(tree)).toEqual([
      "/task-management/task-list",
      "/annotation/annotation-workspace",
    ]);
  });
});

describe("the shell's routes (sidebar-nav design D4, clarification P3)", () => {
  it("wraps every route, developer pages and * included, in AppRoot", () => {
    const current = createAppRouter();
    router = current;

    const routes: readonly RouteNode[] = current.routes;
    expect(routes).toHaveLength(1);
    const [root] = routes;
    expect(root?.path).toBeUndefined();
    expect(isValidElement(root?.element) && root.element.type === AppRoot).toBe(true);
    const paths = (root?.children ?? []).map((route) => route.path);
    expect(paths).toEqual(expect.arrayContaining(["/dev/health", "/dev/gallery", "/", "*"]));
  });

  it("has a navKey on every route with an element under the shell, and the landing page is one", () => {
    const current = createAppRouter();
    router = current;

    const routes: readonly RouteNode[] = current.routes;
    expect(routesMissingNavKey(routes)).toEqual([]);
    const shell = routes
      .flatMap((route) => route.children ?? [])
      .flatMap((route) => route.children ?? [])
      .find(drawsShell);
    const children = shell?.children ?? [];
    const [landing, profile] = children;
    // The third to fifth children, the task list, New Task and Task Detail, are checked in their own tests,
    // and so are the sixth and seventh, the annotation list and workspace.
    const [adminGuard, ...fixtures] = children.slice(7);
    expect([landing?.path, readRouteDeclaration([landing?.handle])]).toEqual([
      "/dashboard/dashboard",
      { navKey: "dashboard" },
    ]);
    // The profile settings page (profile-settings task 9.1) is the second real page.
    expect([profile?.path, readRouteDeclaration([profile?.handle])]).toEqual([
      "/account/profile",
      { navKey: "profile" },
    ]);
    expect(declaresWorkspaceTab(profile?.handle)).toBe(true);
    // The user management page sits under the system-admin guard (user-management D11).
    const [userManagement] = adminGuard?.children ?? [];
    expect([userManagement?.path, readRouteDeclaration([userManagement?.handle])]).toEqual([
      "/admin/user-management",
      { navKey: "systemAdmin", adminSubKey: "userManagement", roleIndicator: "systemAdmin" },
    ]);
    expect(declaresWorkspaceTab(userManagement?.handle)).toBe(true);
    // Development mode adds the tab fixtures (workspace-tabs design D9), each with a declaration.
    expect(fixtures.length).toBe(24);
    for (const fixture of fixtures) {
      expect(fixture.path?.startsWith("/dev/tabs")).toBe(true);
      expect(declaresNavKey(fixture.handle)).toBe(true);
      expect(declaresWorkspaceTab(fixture.handle)).toBe(true);
    }
  });

  it("declares the task list's sidebar item and workspace tab (task-list task 7.6)", () => {
    const current = createAppRouter();
    router = current;

    const shell = current.routes
      .flatMap((route) => route.children ?? [])
      .flatMap((route) => route.children ?? [])
      .find(drawsShell);
    const taskList = shell?.children?.[2];
    expect([taskList?.path, readRouteDeclaration([taskList?.handle])]).toEqual([
      "/task-management/task-list",
      { navKey: "taskManagement" },
    ]);
    expect(readWorkspaceTabDeclaration([taskList?.handle])).toEqual({
      kind: "taskList",
      title: "workspaceTabs.pageName.taskList",
      iconNavKey: "taskManagement",
      identity: "viewState",
      reportsUnsaved: false,
    });
  });

  it("declares New Task's sidebar item and its single, unsaved-reporting workspace tab", () => {
    const current = createAppRouter();
    router = current;

    const shell = current.routes
      .flatMap((route) => route.children ?? [])
      .flatMap((route) => route.children ?? [])
      .find(drawsShell);
    const taskNew = shell?.children?.[3];
    expect([taskNew?.path, readRouteDeclaration([taskNew?.handle])]).toEqual([
      "/task-management/task-new",
      { navKey: "taskManagement" },
    ]);
    expect(readWorkspaceTabDeclaration([taskNew?.handle])).toEqual({
      kind: "taskNew",
      title: "workspaceTabs.pageName.taskNew",
      iconNavKey: "taskManagement",
      identity: "single",
      reportsUnsaved: true,
    });
  });

  it("declares the annotation list's sidebar item and workspace tab (annotation-list-shell 8.1)", () => {
    const current = createAppRouter();
    router = current;

    const shell = current.routes
      .flatMap((route) => route.children ?? [])
      .flatMap((route) => route.children ?? [])
      .find(drawsShell);
    const list = shell?.children?.[5];
    expect([list?.path, readRouteDeclaration([list?.handle])]).toEqual([
      "/annotation/annotation-list",
      { navKey: "annotation" },
    ]);
    expect(readWorkspaceTabDeclaration([list?.handle])).toEqual({
      kind: "annotationList",
      title: "workspaceTabs.pageName.annotationList",
      taskIdParam: { query: "task_id" },
      iconNavKey: "annotation",
      identity: "viewState",
      reportsUnsaved: false,
    });
  });

  it("puts the role settings page beside user management under the system-admin guard", () => {
    const current = createAppRouter();
    router = current;

    const shell = current.routes
      .flatMap((route) => route.children ?? [])
      .flatMap((route) => route.children ?? [])
      .find(drawsShell);
    const adminGuard = shell?.children?.[7];
    const roleSettings = adminGuard?.children?.[1];
    expect([roleSettings?.path, readRouteDeclaration([roleSettings?.handle])]).toEqual([
      "/admin/role-settings",
      { navKey: "systemAdmin", adminSubKey: "roleSettings", roleIndicator: "systemAdmin" },
    ]);
    expect(readWorkspaceTabDeclaration([roleSettings?.handle])).toEqual({
      kind: "roleSettings",
      title: "workspaceTabs.pageName.roleSettings",
      iconNavKey: "systemAdmin",
      identity: "viewState",
      reportsUnsaved: false,
    });
  });

  it("fails and names the path when a route under the shell declares no navKey", () => {
    const tree: RouteNode[] = [
      {
        element: <AppShellLayout />,
        children: [
          { path: "/dashboard/dashboard", element: <p />, handle: { navKey: "dashboard" } },
          { path: "/task-management/task-list", element: <p /> },
          { path: "/account/profile", element: <p />, handle: { title: "x" } },
        ],
      },
      { path: "/account/login", element: <p /> },
    ];

    expect(routesMissingNavKey(tree)).toEqual(["/task-management/task-list", "/account/profile"]);
  });

  it("fails on a navKey the shell does not know, such as a typo", () => {
    const tree: RouteNode[] = [
      {
        element: <AppShellLayout />,
        children: [
          { path: "/dashboard/dashboard", element: <p />, handle: { navKey: "dashbaord" } },
          { path: "/account/profile", element: <p />, handle: { navKey: 3 } },
        ],
      },
    ];

    expect(routesMissingNavKey(tree)).toEqual(["/dashboard/dashboard", "/account/profile"]);
  });
});
