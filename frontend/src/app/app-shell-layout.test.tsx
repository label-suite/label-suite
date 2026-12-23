/**
 * The signed-in shell, assembled (sidebar-nav tasks 3.2, 3.4; design D5, D6,
 * D8, D11). Every test runs the real createAppRouter() tree inside
 * <StrictMode>, as src/main.tsx does, and counts the "current session"
 * queries the backend answers.
 *
 * Nothing under /task-management exists yet, so clicking Task Management
 * walks the real redirect chain: /task-management/task-list → `*` → `/` →
 * /dashboard/dashboard. The shell unmounts and mounts again on the way; D6
 * makes that arrival, and only that kind of arrival, refetch the session.
 */
import type { QueryClient } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type {
  SessionUserData,
  TaskRoleSummaryDataHeldRolesItem,
} from "@/api/generated/label-suite.schemas";
import { getGetCurrentSessionQueryKey } from "@/api/generated/label-suite";
import { TaskRoleSourceProvider, type TaskRoleSourceState } from "@/features/app-shell";
import { errorBody } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import {
  TASK_ROLE_SUMMARY_URL,
  taskRoleSummaryBody,
  taskRoleSummaryHandler,
} from "@/test/task-role-fixtures";
import {
  CURRENT_SESSION_URL,
  SAMPLE_ADMIN,
  SESSIONS_URL,
  SPEC_MEMBER,
  accountErrorResponse,
  authOptionsHandler,
  sessionBody,
  sessionCreatedResponse,
} from "@/test/session-fixtures";

import { App } from "./app";
import { createQueryClient } from "./query-client";
import { createAppRouter, type AppRouter } from "./router";

const LANDING = "/dashboard/dashboard";
const BLOCKED_ANNOTATION = "你目前在任何任務都沒有標記或審核角色，所以還不能進入標記作業。";

let router: AppRouter | undefined;
/** The account the session endpoint answers with; null answers 401. */
let account: SessionUserData | null = SPEC_MEMBER;
/** When set, the session endpoint answers with this response instead. */
let override: (() => Response) | null = null;
/** How many session queries the backend answered. */
let answered = 0;

/** Puts the browser at `path` and renders the app in StrictMode with a fresh cache. */
function openAt(path: string, client: QueryClient = createQueryClient()): AppRouter {
  window.history.replaceState(null, "", path);
  router = createAppRouter();
  render(
    <StrictMode>
      <App router={router} queryClient={client} />
    </StrictMode>,
  );
  return router;
}

async function expectPath(current: AppRouter, pathname: string): Promise<void> {
  await waitFor(() => {
    expect(current.state.location.pathname).toBe(pathname);
  });
}

/** The names of the main navigation's items, in order, disabled items included. */
function navNames(): string[] {
  const nav = screen.getByRole("navigation", { name: "主導覽" });
  return Array.from(nav.querySelectorAll("a, button, [role='link']")).map(
    (element) => element.getAttribute("aria-label") ?? element.textContent,
  );
}

/** The roles the task-role summary answers with; a test changes it to remove a role meanwhile. */
let summaryRoles: TaskRoleSummaryDataHeldRolesItem[] = [];

/** Answers the summary from {@link summaryRoles}, starting with `roles`. */
function serveSummary(roles: TaskRoleSummaryDataHeldRolesItem[]): void {
  summaryRoles = roles;
  server.use(
    http.get(TASK_ROLE_SUMMARY_URL, () => HttpResponse.json(taskRoleSummaryBody(summaryRoles))),
  );
}

/** Opens the landing page and waits for the sidebar. */
async function openLanding(path = LANDING): Promise<AppRouter> {
  const current = openAt(path);
  await expectPath(current, LANDING);
  await screen.findByRole("navigation", { name: "主導覽" });
  return current;
}

/** A signed-in path with no page yet: it goes through `/` back to the landing page. */
const UNBUILT_PAGE = "/annotation/annotation-workspace";

/** Moves to a page not built yet and waits until the redirect chain is back on the landing page. */
async function walkRedirectChain(current: AppRouter): Promise<void> {
  const seen: string[] = [];
  const unsubscribe = current.subscribe((state) => {
    seen.push(state.location.pathname);
  });
  await act(async () => {
    await current.navigate(UNBUILT_PAGE);
  });
  await waitFor(() => {
    expect(seen).toContain(UNBUILT_PAGE);
    expect(current.state.location.pathname).not.toBe(UNBUILT_PAGE);
    expect(current.state.location.pathname).not.toBe("/");
  });
  unsubscribe();
}

beforeEach(() => {
  account = SPEC_MEMBER;
  override = null;
  answered = 0;
  server.use(
    authOptionsHandler(),
    http.get(CURRENT_SESSION_URL, () => {
      answered += 1;
      if (override !== null) {
        return override();
      }
      return account === null
        ? accountErrorResponse("AUTH_REQUIRED", 401)
        : HttpResponse.json(sessionBody(account));
    }),
  );
});

afterEach(() => {
  router?.dispose();
  router = undefined;
  document.title = "";
  window.history.replaceState(null, "", "/");
});

describe("one session query per page load (auth-guard 「兩種路由共用同一次查詢」)", () => {
  it("opening the landing page directly asks once and draws the shell", async () => {
    await openLanding();

    expect(navNames()).toEqual(["儀表板", "任務管理", "標記作業", "資料集分析", "個人設定"]);
    expect(answered).toBe(1);
  });

  it("a signed-in visitor sent from /account/login to the landing page is asked once", async () => {
    await openLanding("/account/login");

    expect(answered).toBe(1);
  });
});

describe("the dashboard in the shell (spec dashboard; auth-guard Migration)", () => {
  it("cancels a pending private avatar and drops its cache when the account changes", async () => {
    const client = createQueryClient();
    const version = "a".repeat(64);
    account = { ...SPEC_MEMBER, avatarUrl: "/api/v1/current-profile-avatar?v=" + version };
    let received: AbortSignal | undefined;
    let release = () => {};
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get("*/api/v1/current-profile-avatar", async ({ request }) => {
        received = request.signal;
        await barrier;
        return new HttpResponse(Uint8Array.of(1), { headers: { "Content-Type": "image/png" } });
      }),
    );
    try {
      openAt(LANDING, client);
      await waitFor(() => {
        expect(received).toBeDefined();
      });
      account = SAMPLE_ADMIN;
      act(() => {
        client.setQueryData(getGetCurrentSessionQueryKey(), {
          kind: "signedIn",
          user: SAMPLE_ADMIN,
        });
      });
      await waitFor(() => {
        expect(received?.aborted).toBe(true);
      });
      release();
      expect(
        client
          .getQueryCache()
          .getAll()
          .some((q) => q.queryKey.includes(version)),
      ).toBe(false);
      expect(screen.getByRole("link", { name: "前往個人設定" }).querySelector("img")).toBeNull();
    } finally {
      release();
    }
  });
  it("沒有任務角色的人拿到行動入口: the page has no identity or sign-out, the sidebar has both", async () => {
    await openLanding();

    const main = screen.getByRole("main");
    expect(
      await within(main).findByRole("region", { name: "開始你的第一個工作流程" }),
    ).toBeInTheDocument();
    expect(within(main).getByRole("heading", { level: 1, name: "儀表板" })).toBeInTheDocument();
    expect(within(main).queryByText(SPEC_MEMBER.email)).toBeNull();
    expect(within(main).queryByText("平台成員")).toBeNull();
    expect(within(main).queryByRole("button", { name: "登出" })).toBeNull();
    const sidebar = screen.getByRole("banner");
    expect(within(sidebar).getByRole("button", { name: "登出" })).toBeInTheDocument();
    expect(within(sidebar).getByText("王小明")).toBeInTheDocument();
    expect(within(sidebar).getByTestId("role-indicator")).toHaveTextContent("一般使用者");
    expect(screen.getByRole("link", { name: "儀表板" })).toHaveAttribute("aria-current", "page");
    expect(document.title).toBe("Label Suite — 儀表板");
  });

  it("系統管理員的平台使用者統計: the page shows block A, the sidebar six items", async () => {
    account = SAMPLE_ADMIN;
    await openLanding();

    expect(await screen.findByRole("region", { name: "平台使用者統計" })).toBeInTheDocument();
    expect(screen.queryByText("開始你的第一個工作流程")).toBeNull();
    expect(navNames()).toEqual([
      "儀表板",
      "任務管理",
      "標記作業",
      "資料集分析",
      "系統管理",
      "個人設定",
    ]);
  });
});

describe("the sidebar while the task-role source is not ready (dashboard-shell design D2)", () => {
  /** Opens the landing page with the task-role source fixed at `state`. */
  async function openLandingWith(state: TaskRoleSourceState): Promise<void> {
    window.history.replaceState(null, "", LANDING);
    const current = createAppRouter();
    router = current;
    render(
      <StrictMode>
        <TaskRoleSourceProvider value={state}>
          <App router={current} queryClient={createQueryClient()} />
        </TaskRoleSourceProvider>
      </StrictMode>,
    );
    await expectPath(current, LANDING);
    await screen.findByRole("navigation", { name: "主導覽" });
  }

  it.each([
    ["loading", { status: "loading" }],
    ["error", { status: "error", retry: () => undefined }],
  ] satisfies [string, TaskRoleSourceState][])(
    "reads as a general user with 標記作業 while %s",
    async (_name, state) => {
      await openLandingWith(state);

      const sidebar = screen.getByRole("banner");
      expect(within(sidebar).getByTestId("role-indicator")).toHaveTextContent("一般使用者");
      expect(navNames()).toEqual(["儀表板", "任務管理", "標記作業", "資料集分析", "個人設定"]);
    },
  );

  it("[07-01-S14] 在別的任務有角色時點擊標記作業: a click while the source is loading goes on, not back to the landing page", async () => {
    const user = userEvent.setup();
    // The click reads the newest summary, which finds a role in another task.
    server.use(taskRoleSummaryHandler(["annotator"]));
    await openLandingWith({ status: "loading" });
    const current = router;
    if (current === undefined) throw new Error("no router");
    const seen: string[] = [];
    const unsubscribe = current.subscribe((state) => {
      seen.push(`${state.location.pathname}${state.location.search}`);
    });

    await user.click(screen.getByRole("link", { name: "標記作業" }));

    // The annotation list is not built yet and sends the person back through `/`;
    // what matters is that the click went there instead of being refused.
    await waitFor(() => {
      expect(seen).toContain("/annotation/annotation-list?entry=nav");
    });
    unsubscribe();
    expect(screen.queryByText(BLOCKED_ANNOTATION)).toBeNull();
  });
});

describe("refetching the session on the next page (design D6, clarification Q11)", () => {
  it("角色被改掉時側欄不立刻變: focus does not refetch; the next page does, once", async () => {
    account = SAMPLE_ADMIN;
    const current = await openLanding();
    expect(navNames()).toHaveLength(6);

    account = { ...SAMPLE_ADMIN, role: "user" };
    act(() => {
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("visibilitychange"));
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(answered).toBe(1);
    expect(navNames()).toHaveLength(6);

    await walkRedirectChain(current);

    await expectPath(current, LANDING);
    await waitFor(() => {
      expect(navNames()).toHaveLength(5);
    });
    expect(answered).toBe(2);
    expect(screen.queryByRole("button", { name: "系統管理" })).toBeNull();
  });

  it("[07-01-S69] 錯誤訊息不出現系統內部資訊: a 500 on the next page signs out with the plain sentence and its trace id", async () => {
    const current = await openLanding();

    override = () =>
      HttpResponse.json(errorBody({ code: "INTERNAL_ERROR", traceId: "trace-abc" }), {
        status: 500,
      });
    await walkRedirectChain(current);

    await expectPath(current, "/account/login");
    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
    expect(banner).toHaveTextContent("追蹤碼：trace-abc");
    const text = document.body.textContent;
    expect(text).not.toContain("INTERNAL_ERROR");
    expect(text).not.toContain("/api/v1/current-session");
  });

  it("[07-01-S75] a lost connection on the next page signs out with the plain sentence and no trace id", async () => {
    const current = await openLanding();

    override = () => HttpResponse.error();
    await walkRedirectChain(current);

    await expectPath(current, "/account/login");
    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent(/^平台暫時沒有回應，請稍後再試。$/);
    expect(screen.queryByText(/追蹤碼/)).toBeNull();
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });

  it("clicking the blocked item after the redirect chain sends no further query", async () => {
    const user = userEvent.setup();
    serveSummary(["annotator"]);
    const current = await openLanding();
    await walkRedirectChain(current);
    await expectPath(current, LANDING);
    await waitFor(() => {
      expect(answered).toBe(2);
    });
    // The role is removed while the sidebar still shows the item clickable.
    summaryRoles = [];

    await user.click(screen.getByRole("link", { name: "標記作業" }));
    expect(await screen.findByText(BLOCKED_ANNOTATION)).toBeInTheDocument();
    await waitFor(() => {
      expect(current.state.location.state).toBeNull();
    });

    expect(answered).toBe(2);
  });

  it("clicking the blocked item after arriving from /account/login sends no further query", async () => {
    const user = userEvent.setup();
    serveSummary(["annotator"]);
    const current = await openLanding("/account/login");
    await waitFor(() => {
      expect(screen.getByRole("link", { name: "標記作業" })).toHaveAttribute("href");
    });
    summaryRoles = [];

    await user.click(screen.getByRole("link", { name: "標記作業" }));
    expect(await screen.findByText(BLOCKED_ANNOTATION)).toBeInTheDocument();
    await waitFor(() => {
      expect(current.state.location.state).toBeNull();
    });

    expect(answered).toBe(1);
  });
});

describe("blocking (07-01 §進入模組的條件; design D5)", () => {
  it("[07-01-S13] 沒有任務角色時點擊標記作業: drawn clickable, the role gone by the click → back on the landing page with the explanation, once", async () => {
    const user = userEvent.setup();
    serveSummary(["annotator"]);
    const current = await openLanding();
    await waitFor(() => {
      expect(screen.getByRole("link", { name: "標記作業" })).toHaveAttribute(
        "href",
        "/annotation/annotation-list?entry=nav",
      );
    });
    const link = screen.getByRole("link", { name: "標記作業" });
    expect(link.getAttribute("href")).not.toMatch(/task_type|task_id/);
    summaryRoles = [];

    await user.click(link);

    expect(await screen.findByRole("alert")).toHaveTextContent(BLOCKED_ANNOTATION);
    expect(current.state.location.pathname).toBe(LANDING);
    expect(current.state.location.search).toBe("");
    expect(current.state.historyAction).toBe("REPLACE");
    expect(answered).toBe(1);
  });

  it("[07-01-S95] 沒有任務角色時標記作業顯示但停用: in place, no href, and a click changes nothing", async () => {
    const user = userEvent.setup();
    serveSummary([]);
    const current = await openLanding();
    await waitFor(() => {
      expect(screen.getByRole("link", { name: "標記作業" })).toHaveAttribute(
        "aria-disabled",
        "true",
      );
    });
    const item = screen.getByRole("link", { name: "標記作業" });
    const key = current.state.location.key;

    await user.click(item);

    expect(item).not.toHaveAttribute("href");
    expect(current.state.location.key).toBe(key);
    expect(current.state.location.pathname).toBe(LANDING);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("leaves a Ctrl-click to the browser: no redirect and no explanation", async () => {
    const user = userEvent.setup();
    serveSummary(["annotator"]);
    const current = await openLanding();
    await waitFor(() => {
      expect(screen.getByRole("link", { name: "標記作業" })).toHaveAttribute("href");
    });
    summaryRoles = [];
    const before = current.state.location.key;
    let leftToBrowser = false;
    // After the app has handled the click: record whether it left the default
    // (opening a tab) alone, then stop it, since jsdom cannot open tabs.
    const recordDefault = (event: MouseEvent) => {
      leftToBrowser = !event.defaultPrevented;
      event.preventDefault();
    };
    window.addEventListener("click", recordDefault);

    await user.keyboard("{Control>}");
    await user.click(screen.getByRole("link", { name: "標記作業" }));
    await user.keyboard("{/Control}");
    window.removeEventListener("click", recordDefault);

    expect(leftToBrowser).toBe(true);
    expect(current.state.location.key).toBe(before);
    expect(screen.queryByText(BLOCKED_ANNOTATION)).toBeNull();
  });
});

describe("collapsing (07-01 §側欄收合; design D8)", () => {
  it("點擊側欄空白區收合: a click on the empty space collapses and is remembered", async () => {
    const user = userEvent.setup();
    await openLanding();

    await user.click(screen.getByRole("banner"));

    expect(screen.getByRole("button", { name: "展開側欄" })).toBeInTheDocument();
    expect(window.localStorage.getItem("labelsuite.sidebarCollapsed")).toBe("true");
  });

  it("點擊導覽連結不會收合", async () => {
    const user = userEvent.setup();
    await openLanding();

    await user.click(screen.getByRole("link", { name: "儀表板" }));

    expect(screen.getByRole("button", { name: "收合側欄" })).toBeInTheDocument();
  });

  it("點擊登出不會收合: signed out, signed in again, still expanded", async () => {
    const user = userEvent.setup();
    server.use(
      http.delete(CURRENT_SESSION_URL, () => {
        account = null;
        return new HttpResponse(null, { status: 204 });
      }),
      http.post(SESSIONS_URL, () => {
        account = SPEC_MEMBER;
        return sessionCreatedResponse(SPEC_MEMBER);
      }),
    );
    const current = await openLanding();

    await user.click(screen.getByRole("button", { name: "登出" }));
    await expectPath(current, "/account/login");
    await user.type(await screen.findByLabelText("電子郵件"), "user@example.com");
    await user.type(screen.getByLabelText("密碼"), "any-phrase");
    await user.click(screen.getByRole("button", { name: "登入" }));
    await expectPath(current, LANDING);

    expect(await screen.findByRole("button", { name: "收合側欄" })).toBeInTheDocument();
    expect(window.localStorage.getItem("labelsuite.sidebarCollapsed")).not.toBe("true");
  });
});

describe("the shortcut overview's key (07-01 §快捷鍵總覽; design D12)", () => {
  it("桌機開啟快捷鍵總覽: ? opens it with the Global group, Esc closes it", async () => {
    const user = userEvent.setup();
    await openLanding();
    const dashboard = screen.getByRole("link", { name: "儀表板" });
    dashboard.focus();

    await user.keyboard("?");
    const dialog = await screen.findByRole("dialog", { name: "目前頁面可用快捷鍵" });
    expect(
      within(dialog)
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(["全域", "頁籤"]);
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(dashboard).toHaveFocus();
  });

  it("快捷鍵總覽有頁籤那一組: three rows with Alt key caps, no ⌥", async () => {
    const user = userEvent.setup();
    await openLanding();

    await user.click(screen.getByRole("button", { name: "快捷鍵" }));
    const dialog = await screen.findByRole("dialog", { name: "目前頁面可用快捷鍵" });
    const tabs = within(dialog).getByRole("heading", { name: "頁籤" }).closest("section");
    if (tabs === null) throw new Error("the tabs group is a section");

    expect(
      within(tabs)
        .getAllByRole("term")
        .map((term) => term.textContent),
    ).toEqual(["切換至對應位置頁籤", "關閉作用中頁籤", "重開剛關閉的頁籤"]);
    expect(
      within(tabs)
        .getAllByRole("definition")
        .map((row) => row.textContent),
    ).toEqual(["Alt1-8", "AltW", "AltShiftT"]);
    expect(dialog).not.toHaveTextContent("⌥");
  });

  it("快捷鍵總覽只列目前頁面可用的: the tab keys work on this page", async () => {
    const user = userEvent.setup();
    await openLanding();
    await user.click(screen.getByRole("button", { name: "快捷鍵" }));
    const dialog = await screen.findByRole("dialog", { name: "目前頁面可用快捷鍵" });
    expect(
      within(dialog)
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(["全域", "頁籤"]);
    await user.keyboard("{Escape}");
    document.body.focus();

    await user.keyboard("{Alt>}w{/Alt}");
    expect(screen.queryByRole("tab", { name: "儀表板" })).toBeNull();
    await user.keyboard("{Alt>}{Shift>}t{/Shift}{/Alt}");
    expect(await screen.findByRole("tab", { name: "儀表板" })).toBeInTheDocument();
    await user.keyboard("{Alt>}1{/Alt}");
    expect(screen.getByRole("tab", { name: "儀表板" })).toHaveAttribute("aria-selected", "true");
  });
});
