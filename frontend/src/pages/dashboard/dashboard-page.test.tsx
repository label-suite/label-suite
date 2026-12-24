/**
 * The dashboard page as a composition (spec dashboard, every Requirement's
 * component part; spec frontend-routing 「每頁設定瀏覽器標題」; design D3, D9;
 * clarification U1, Q11). The task-role source is driven through
 * TaskRoleSourceProvider (design D2) and the session comes from the existing
 * MSW handler, the same query the guards use; the guards themselves are in
 * src/app/router.test.tsx.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import {
  act,
  cleanup,
  configure,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { Profiler, useSyncExternalStore, type ReactNode } from "react";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  getGetCurrentSessionQueryKey,
  getGetDashboardEntryAccessQueryKey,
  getGetTaskRoleSummaryQueryKey,
} from "@/api/generated/label-suite";
import type { SessionUserData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import {
  blockedNoticeState,
  dismissToast,
  NO_TASK_ROLE,
  showToast,
  TaskRoleSourceProvider,
  useToast,
  type TaskRoleSourceState,
  type ToastEntry,
} from "@/features/app-shell";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { clearInvalidInvitation, markInvalidInvitation } from "@/lib/invalid-invitation";
import {
  DASHBOARD_ENTRY_ACCESS_URL,
  dashboardEntryAccessBody,
  dashboardEntryAccessHandler,
} from "@/test/dashboard-fixtures";
import { errorBody } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import { profileErrorResponse } from "@/test/profile-fixtures";
import {
  CURRENT_SESSION_URL,
  SAMPLE_ADMIN,
  SPEC_MEMBER,
  sessionBody,
  signedInHandler,
} from "@/test/session-fixtures";
import { TASK_ROLE_SUMMARY_URL, taskRoleSummaryHandler } from "@/test/task-role-fixtures";

import { DashboardPage } from "./index";

const LANDING = "/dashboard/dashboard";
const ENTRY_TITLE = "開始你的第一個工作流程";
const STATS_TITLE = "平台使用者統計";
const ERROR_TITLE = "儀表板載入失敗";
const BLOCKED_ANNOTATION = "你目前在任何任務都沒有標記或審核角色，所以還不能進入標記作業。";
const LOADING: TaskRoleSourceState = { status: "loading" };
const READY: TaskRoleSourceState = { status: "ready", answer: NO_TASK_ROLE };

/** A task-role source the test moves from one state to the next. */
interface ScriptedSource {
  /** The current state. */
  get: () => TaskRoleSourceState;
  /** Moves to `next` and tells every reader. */
  set: (next: TaskRoleSourceState) => void;
  /** Registers a reader; returns its removal. */
  subscribe: (listener: () => void) => () => void;
}

function scriptedSource(initial: TaskRoleSourceState): ScriptedSource {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set: (next) => {
      state = next;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** A failed state whose Retry moves the source to `afterRetry`, as the real source would. */
function failing(source: ScriptedSource, afterRetry: TaskRoleSourceState): TaskRoleSourceState {
  return {
    status: "error",
    retry: () => {
      source.set(afterRetry);
    },
  };
}

/** Props of {@link ScriptedProvider}. */
interface ScriptedProviderProps {
  /** The source whose state is provided. */
  source: ScriptedSource;
  /** The tree that reads it. */
  children: ReactNode;
}

/** Provides the scripted source's current state, re-rendering when it moves. */
function ScriptedProvider({ source, children }: ScriptedProviderProps) {
  const value = useSyncExternalStore(source.subscribe, source.get);
  return <TaskRoleSourceProvider value={value}>{children}</TaskRoleSourceProvider>;
}

let router: ReturnType<typeof createMemoryRouter> | undefined;
let seen: string[] = [];

interface Rendered {
  /** The router the page is in. */
  current: ReturnType<typeof createMemoryRouter>;
  /** The page's query cache. */
  client: QueryClient;
}

/** Renders the page at `entry` for the account the MSW handler answers with. */
async function renderPage(
  source: ScriptedSource,
  { entry = LANDING, onCommit }: { entry?: string; onCommit?: () => void } = {},
): Promise<Rendered> {
  const client = createQueryClient();
  const current = createMemoryRouter(
    [
      { path: LANDING, element: <DashboardPage /> },
      { path: "/account/login", element: <p>Sign-in page</p> },
    ],
    { initialEntries: [entry] },
  );
  router = current;
  render(
    <Profiler id="dashboard" onRender={() => onCommit?.()}>
      <QueryClientProvider client={client}>
        <ScriptedProvider source={source}>
          <RouterProvider useTransitions={false} router={current} />
        </ScriptedProvider>
      </QueryClientProvider>
    </Profiler>,
  );
  await waitFor(() => {
    expect(client.getQueryData(getGetCurrentSessionQueryKey())).toBeDefined();
  });
  return { current, client };
}

/** The header's h1, failing when it is not there. */
function header(): HTMLElement {
  return screen.getByRole("heading", { level: 1, name: "儀表板" });
}

/** Whether `first` comes before `second` in the document. */
function precedes(first: Element, second: Element): boolean {
  return (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

/** Every request MSW saw, as `METHOD pathname`. */
function requests(): string[] {
  return seen.map((request) => {
    const [method, url] = request.split(" ");
    return `${method ?? ""} ${new URL(url ?? "http://x").pathname}`;
  });
}

beforeEach(() => {
  seen = [];
  server.events.on("request:start", ({ request }) => {
    seen.push(`${request.method} ${request.url}`);
  });
  server.use(signedInHandler(SPEC_MEMBER));
});

afterEach(() => {
  server.events.removeAllListeners();
  router?.dispose();
  router = undefined;
  document.title = "";
});

function useAdmin(): void {
  server.use(signedInHandler(SAMPLE_ADMIN));
}

describe("which layout the page draws", () => {
  it("沒有任務角色的人拿到行動入口: a platform member with no task role sees the three cards", async () => {
    await renderPage(scriptedSource(READY));

    const section = await screen.findByRole("region", { name: ENTRY_TITLE });
    expect(within(section).getAllByRole("article")).toHaveLength(3);
    expect(screen.queryByText(STATS_TITLE)).toBeNull();
    expect(screen.queryByTestId("dashboard-skeleton")).toBeNull();
  });

  it.each([
    ["loading", (): TaskRoleSourceState => LOADING],
    ["error", (): TaskRoleSourceState => ({ status: "error", retry: () => undefined })],
  ])(
    "系統管理員不讀任務角色: block A straight away while the source is %s",
    async (_name, state) => {
      useAdmin();
      await renderPage(scriptedSource(state()));

      expect(await screen.findByRole("region", { name: STATS_TITLE })).toBeInTheDocument();
      expect(screen.queryByTestId("dashboard-skeleton")).toBeNull();
      expect(screen.queryByText(ERROR_TITLE)).toBeNull();
      expect(screen.queryByText(ENTRY_TITLE)).toBeNull();
    },
  );

  it("網址參數不能指定版面: ?scenario=admin&view=empty changes nothing", async () => {
    await renderPage(scriptedSource(READY), { entry: `${LANDING}?scenario=admin&view=empty` });

    expect(await screen.findByRole("region", { name: ENTRY_TITLE })).toBeInTheDocument();
    expect(screen.queryByText(STATS_TITLE)).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("tab")).toBeNull();
  });

  it("角色無效時導向登入頁: draws nothing of its own and only redirects, without signing out", async () => {
    // The generated type forbids an unknown role, so the body is written as plain JSON.
    const body = sessionBody(SPEC_MEMBER);
    server.use(
      http.get(CURRENT_SESSION_URL, () =>
        HttpResponse.json({ ...body, data: { user: { ...SPEC_MEMBER, role: "guest" } } }),
      ),
    );
    const { current } = await renderPage(scriptedSource(READY));

    expect(await screen.findByText("Sign-in page")).toBeInTheDocument();
    expect(current.state.location.pathname).toBe("/account/login");
    expect(current.state.historyAction).toBe("REPLACE");
    expect(screen.queryByRole("heading", { name: "儀表板" })).toBeNull();
    expect(requests()).not.toContain(`DELETE /api/v1/current-session`);
  });
});

describe("the header comes first (每一種版面最上方都有同一個頁首)", () => {
  /** The first element the page draws, and what it must precede. */
  function expectHeaderFirst(content: HTMLElement): void {
    const title = header();
    expect(screen.getByText("掌握任務進度與團隊協作狀態")).toBeInTheDocument();
    expect(precedes(title, content)).toBe(true);
    const region = screen.getByRole("region", { name: "儀表板" });
    const page = region.parentElement;
    expect(page?.firstElementChild).toBe(region);
  }

  it("頁首在每一種版面都顯示: member, admin, loading and error", async () => {
    await renderPage(scriptedSource(READY));
    expectHeaderFirst(await screen.findByRole("region", { name: ENTRY_TITLE }));
    router?.dispose();
    document.body.innerHTML = "";

    useAdmin();
    await renderPage(scriptedSource(READY));
    expectHeaderFirst(await screen.findByRole("region", { name: STATS_TITLE }));
    router?.dispose();
    document.body.innerHTML = "";

    server.use(signedInHandler(SPEC_MEMBER));
    await renderPage(scriptedSource(LOADING));
    expectHeaderFirst(await screen.findByTestId("dashboard-skeleton"));
    router?.dispose();
    document.body.innerHTML = "";

    await renderPage(scriptedSource({ status: "error", retry: () => undefined }));
    expectHeaderFirst(await screen.findByRole("alert"));
  });

  it("沒有任務角色時點擊標記作業: the blocked explanation sits after the header, before the layout", async () => {
    await renderPage(scriptedSource(READY), { entry: LANDING });
    await act(async () => {
      await router?.navigate(LANDING, { replace: true, state: blockedNoticeState("annotation") });
    });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(BLOCKED_ANNOTATION);
    expect(precedes(header(), alert)).toBe(true);
    expect(precedes(alert, screen.getByRole("region", { name: ENTRY_TITLE }))).toBe(true);
    expect(screen.getAllByText(BLOCKED_ANNOTATION)).toHaveLength(1);
  });
});

describe("loading and failing (讀取任務角色時顯示骨架並直接換成版面; 讀取失敗時顯示錯誤與重試)", () => {
  it("[02-01-S12][02-01-S13] 讀完無縫換成實際內容: every commit shows the skeleton or the layout, and focus stays put", async () => {
    const source = scriptedSource(LOADING);
    const gaps: number[] = [];
    let commits = 0;
    const { client } = await renderPage(source, {
      onCommit: () => {
        commits += 1;
        const busy = document.querySelector('[data-testid="dashboard-skeleton"]');
        const layout = document.querySelector('[data-testid="user-view"]');
        // Before the session answers there is no page at all; count from the first page.
        if (document.querySelector("h1") !== null && (busy === null) === (layout === null)) {
          gaps.push(commits);
        }
      },
    });
    expect(client.getQueryData(getGetCurrentSessionQueryKey())).toBeDefined();
    const skeleton = await screen.findByRole("region", { name: "載入中" });
    expect(skeleton).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText(ENTRY_TITLE)).toBeNull();
    expect(screen.queryByText(ERROR_TITLE)).toBeNull();
    const focused = document.activeElement;

    act(() => {
      source.set(READY);
    });

    expect(await screen.findByRole("region", { name: ENTRY_TITLE })).toBeInTheDocument();
    expect(screen.queryByTestId("dashboard-skeleton")).toBeNull();
    expect(gaps).toEqual([]);
    expect(document.activeElement).toBe(focused);
    expect(screen.getByRole("heading", { level: 2, name: ENTRY_TITLE })).not.toHaveFocus();
  });

  it("[02-01-S15] 讀取失敗不改用其他版面 / 讀取失敗不清掉登入狀態", async () => {
    const { current, client } = await renderPage(
      scriptedSource({ status: "error", retry: () => undefined }),
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(ERROR_TITLE);
    expect(screen.queryByTestId("dashboard-skeleton")).toBeNull();
    expect(screen.queryByText(ENTRY_TITLE)).toBeNull();
    expect(screen.queryByText(STATS_TITLE)).toBeNull();
    expect(document.querySelector('[data-slot="metric"]')).toBeNull();

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(requests()).not.toContain("DELETE /api/v1/current-session");
    expect(current.state.location.pathname).toBe(LANDING);
    expect(client.getQueryData(getGetCurrentSessionQueryKey())).toEqual({
      kind: "signedIn",
      user: SPEC_MEMBER,
    });
    expect(screen.getByRole("alert")).toHaveTextContent(ERROR_TITLE);
  });

  it("[02-01-S17] 重試後再失敗仍留在錯誤畫面: skeleton with focus on 載入中, then the error with focus on Retry", async () => {
    const user = userEvent.setup();
    const source = scriptedSource(LOADING);
    await renderPage(source);
    act(() => {
      source.set(failing(source, LOADING));
    });
    const retry = await screen.findByRole("button", { name: "重試" });
    expect(retry).not.toHaveFocus();

    retry.focus();
    await user.keyboard("{Enter}");

    const hint = screen.getByText("載入中");
    expect(screen.getByTestId("dashboard-skeleton")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "重試" })).toBeNull();
    expect(hint).toHaveFocus();

    act(() => {
      source.set(failing(source, LOADING));
    });

    expect(screen.getByRole("alert")).toHaveTextContent(ERROR_TITLE);
    expect(screen.getByRole("button", { name: "重試" })).toHaveFocus();
  });

  it("moves focus to the section title when a retried load succeeds", async () => {
    const user = userEvent.setup();
    const source = scriptedSource(LOADING);
    await renderPage(source);
    act(() => {
      source.set(failing(source, LOADING));
    });
    await user.click(await screen.findByRole("button", { name: "重試" }));
    expect(screen.getByText("載入中")).toHaveFocus();

    act(() => {
      source.set(READY);
    });

    // The two cells are read before any card is drawn, so the title arrives a moment later.
    expect(await screen.findByRole("heading", { level: 2, name: ENTRY_TITLE })).toHaveFocus();
  });

  it("does not move focus on a later first-time load after a retry has finished", async () => {
    const user = userEvent.setup();
    const source = scriptedSource(LOADING);
    await renderPage(source);
    act(() => {
      source.set(failing(source, LOADING));
    });
    await user.click(await screen.findByRole("button", { name: "重試" }));
    act(() => {
      source.set(READY);
    });
    (await screen.findByRole("heading", { level: 2, name: ENTRY_TITLE })).blur();

    // The source reloads on its own (no Retry pressed): no focus move this time.
    act(() => {
      source.set(LOADING);
    });
    expect(screen.getByText("載入中")).not.toHaveFocus();
    act(() => {
      source.set(READY);
    });
    expect(screen.getByRole("heading", { level: 2, name: ENTRY_TITLE })).not.toHaveFocus();
  });
});

describe("browser title (每頁設定瀏覽器標題)", () => {
  it.each([
    ["ready", (): TaskRoleSourceState => READY],
    ["loading", (): TaskRoleSourceState => LOADING],
    ["error", (): TaskRoleSourceState => ({ status: "error", retry: () => undefined })],
  ])("儀表板的瀏覽器標題 while %s, in both languages", async (_name, state) => {
    await renderPage(scriptedSource(state()));

    await waitFor(() => {
      expect(document.title).toBe("Label Suite — 儀表板");
    });
    await act(async () => {
      await changeInterfaceLanguage("en");
    });
    expect(document.title).toBe("Label Suite — Dashboard");
    expect(screen.getByRole("heading", { level: 1, name: "Dashboard" })).toBeInTheDocument();
  });
});

describe("儀表板碰不到標準答案與測試集", () => {
  const FORBIDDEN = /answer|groundTruth|ground_truth|gold|isTest|is_test|task_id|task_type/i;

  it.each([
    [
      "a platform member",
      SPEC_MEMBER,
      ["GET /api/v1/current-session", "GET /api/v1/dashboard-entry-access"],
    ],
    ["a system administrator", SAMPLE_ADMIN, ["GET /api/v1/current-session"]],
  ] satisfies [string, SessionUserData, string[]][])(
    "儀表板不出現標準答案: %s's page sends the identity query and, for a member, the two entry cells",
    async (_name, account, expected) => {
      server.use(signedInHandler(account));
      const { client } = await renderPage(scriptedSource(READY));
      await screen.findByRole("heading", { level: 2 });

      expect([...requests()].sort()).toEqual([...expected].sort());
      const state = client.getQueryData(getGetCurrentSessionQueryKey());
      expect(state).toEqual({ kind: "signedIn", user: account });
      expect(Object.keys(account).sort()).toEqual(["avatarUrl", "email", "id", "name", "role"]);
      expect(account.avatarUrl).toBeNull();
      const access = client.getQueryData<{ data: Record<string, unknown> }>([
        ...getGetDashboardEntryAccessQueryKey(),
        account.id,
      ]);
      if (account.role === "user") {
        expect(Object.keys(access?.data ?? {}).sort()).toEqual([
          "canCreateTask",
          "canViewTaskList",
        ]);
        expect(Object.values(access?.data ?? {}).every((value) => typeof value === "boolean")).toBe(
          true,
        );
      } else {
        expect(access).toBeUndefined();
      }
      expect(document.body.textContent).not.toMatch(FORBIDDEN);
      for (const link of screen.queryAllByRole("link")) {
        expect(link.getAttribute("href")).not.toMatch(FORBIDDEN);
      }
    },
  );
});

/** A promise a handler waits on, and the way to let it through. */
function gate(): { wait: Promise<void>; open: () => void } {
  let open: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

/** The action cards, each an article. */
function cardTitles(): string[] {
  return screen
    .queryAllByRole("article")
    .map((card) => within(card).getByRole("heading", { level: 3 }).textContent);
}

describe("權限設定關掉建立新任務或檢視任務列表時不顯示卡 A", () => {
  it("[02-01-S02][02-01-S20] 只有卡 A 有按鈕: one link, to the task list; nothing points at the annotation list", async () => {
    await renderPage(scriptedSource(READY));

    const section = await screen.findByRole("region", { name: ENTRY_TITLE });
    const links = within(section).getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveTextContent("開始建立任務");
    expect(links[0]).toHaveAttribute("href", "/task-management/task-list");
    expect(document.querySelector('a[href^="/annotation/annotation-list"]')).toBeNull();
  });

  it("[02-01-S95] 卡 B、卡 C 是說明卡: the two sentences, no button, and a click on the card stays on the dashboard", async () => {
    const user = userEvent.setup();
    const { current } = await renderPage(scriptedSource(READY));

    const section = await screen.findByRole("region", { name: ENTRY_TITLE });
    const [, cardB, cardC] = within(section).getAllByRole("article");
    if (cardB === undefined || cardC === undefined) throw new Error("a card is missing");
    expect(within(cardB).getByText("被加入任務擔任標記員之後，就能從側欄開始標記。")).toBeVisible();
    expect(within(cardC).getByText("被加入任務擔任審核員之後，就能從側欄開始審核。")).toBeVisible();
    expect(within(cardB).queryByRole("link")).toBeNull();
    expect(within(cardC).queryByRole("link")).toBeNull();

    await user.click(cardB);
    await user.click(cardC);

    expect(current.state.location.pathname).toBe(LANDING);
  });

  it("[02-01-S19] 切換語言: the subtitle and the two sentences in English", async () => {
    await changeInterfaceLanguage("en");
    await renderPage(scriptedSource(READY));

    expect(
      await screen.findByText("Create a task, or wait for a project lead to add you to one."),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Once you're added to a task as an annotator, you can start annotating from the sidebar.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Once you're added to a task as a reviewer, you can start reviewing from the sidebar.",
      ),
    ).toBeInTheDocument();
  });

  it("[02-01-S91] 建立新任務關掉時不顯示卡 A: only cards B and C, no 開始建立任務", async () => {
    server.use(dashboardEntryAccessHandler({ canCreateTask: false, canViewTaskList: true }));
    await renderPage(scriptedSource(READY));

    await screen.findByRole("region", { name: ENTRY_TITLE });

    expect(cardTitles()).toEqual(["進行資料標記", "進行標記審核"]);
    expect(screen.queryByText("建立標記專案")).toBeNull();
    expect(screen.queryByText("開始建立任務")).toBeNull();
  });

  it("[02-01-S92] 檢視任務列表關掉時不顯示卡 A: only cards B and C", async () => {
    server.use(dashboardEntryAccessHandler({ canCreateTask: true, canViewTaskList: false }));
    await renderPage(scriptedSource(READY));

    await screen.findByRole("region", { name: ENTRY_TITLE });

    expect(cardTitles()).toEqual(["進行資料標記", "進行標記審核"]);
    expect(screen.queryByText("建立標記專案")).toBeNull();
  });

  it("[02-01-S93] 只剩兩張卡時副標寫兩個: the same title, the two-entry subtitle", async () => {
    server.use(dashboardEntryAccessHandler({ canCreateTask: false, canViewTaskList: true }));
    await renderPage(scriptedSource(READY));

    expect(await screen.findByRole("heading", { level: 2, name: ENTRY_TITLE })).toBeInTheDocument();
    expect(screen.getByText("等專案負責人把你加入任務，就能開始標記或審核。")).toBeInTheDocument();
    expect(screen.queryByText("建立一個任務，或等專案負責人把你加入任務。")).toBeNull();
  });

  it("[02-01-S94] 英文介面只剩兩張卡時的副標: the English two-entry sentence", async () => {
    await changeInterfaceLanguage("en");
    server.use(dashboardEntryAccessHandler({ canCreateTask: true, canViewTaskList: false }));
    await renderPage(scriptedSource(READY));

    expect(
      await screen.findByText(
        "Once a project lead adds you to a task, you can start annotating or reviewing.",
      ),
    ).toBeInTheDocument();
  });

  it("卡 A 的兩格回來之前仍是骨架: never a card until the answer, then straight to two cards", async () => {
    const answer = gate();
    server.use(
      http.get(DASHBOARD_ENTRY_ACCESS_URL, async () => {
        await answer.wait;
        return HttpResponse.json(
          dashboardEntryAccessBody({ canCreateTask: false, canViewTaskList: true }),
        );
      }),
    );
    let sawLeaderCard = false;
    const observer = new MutationObserver(() => {
      if (document.body.textContent.includes("建立標記專案")) sawLeaderCard = true;
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    await renderPage(scriptedSource(READY));

    const skeleton = await screen.findByRole("region", { name: "載入中" });
    expect(skeleton).toHaveAttribute("aria-busy", "true");
    expect(cardTitles()).toEqual([]);
    answer.open();

    await screen.findByRole("region", { name: ENTRY_TITLE });
    observer.disconnect();
    expect(cardTitles()).toEqual(["進行資料標記", "進行標記審核"]);
    expect(sawLeaderCard).toBe(false);
    expect(screen.queryByTestId("dashboard-skeleton")).toBeNull();
  });
});

describe("只有還沒有任務角色的平台成員才讀卡 A 的兩格", () => {
  it("系統管理員不讀卡 A 的兩格: the administrator's page sends no entry-access request", async () => {
    useAdmin();
    await renderPage(scriptedSource(READY));

    await screen.findByRole("region", { name: STATS_TITLE });

    expect(requests()).toEqual(["GET /api/v1/current-session"]);
  });

  it("沒有任務角色的平台成員只讀一次: window focus does not read again", async () => {
    await renderPage(scriptedSource(READY));
    await screen.findByRole("region", { name: ENTRY_TITLE });

    act(() => {
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("visibilitychange"));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });

    expect(requests()).toEqual([
      "GET /api/v1/current-session",
      "GET /api/v1/dashboard-entry-access",
    ]);
  });

  it("任務角色還沒讀到時不讀兩格: skeleton and no entry-access request", async () => {
    await renderPage(scriptedSource(LOADING));

    await screen.findByRole("region", { name: "載入中" });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });

    expect(requests()).not.toContain("GET /api/v1/dashboard-entry-access");
  });

  it("does not read the two cells when the task-role read failed", async () => {
    await renderPage(scriptedSource({ status: "error", retry: () => undefined }));

    await screen.findByRole("alert");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });

    expect(requests()).not.toContain("GET /api/v1/dashboard-entry-access");
  });
});

describe("卡 A 的兩格讀不到時顯示錯誤與重試", () => {
  it("卡 A 的兩格讀不到時顯示錯誤與重試: the same error screen as a failed task-role read", async () => {
    server.use(
      http.get(DASHBOARD_ENTRY_ACCESS_URL, () => profileErrorResponse("DATABASE_UNAVAILABLE", 503)),
    );
    const { current } = await renderPage(scriptedSource(READY));

    const alert = await screen.findByRole("alert");

    expect(alert).toHaveTextContent(ERROR_TITLE);
    expect(alert).toHaveTextContent("無法載入任務成員資格資料，請稍後再試。");
    expect(screen.getByRole("button", { name: "重試" })).toBeInTheDocument();
    expect(screen.queryByTestId("dashboard-skeleton")).toBeNull();
    expect(cardTitles()).toEqual([]);
    expect(requests()).not.toContain("DELETE /api/v1/current-session");
    expect(current.state.location.pathname).toBe(LANDING);
  });

  it("重試後讀到兩格就顯示對應的卡: the skeleton while it reads, then three cards", async () => {
    const user = userEvent.setup();
    let failing = true;
    const answer = gate();
    server.use(
      http.get(DASHBOARD_ENTRY_ACCESS_URL, async () => {
        if (failing) {
          return profileErrorResponse("DATABASE_UNAVAILABLE", 503);
        }
        await answer.wait;
        return HttpResponse.json(dashboardEntryAccessBody());
      }),
    );
    await renderPage(scriptedSource(READY));
    const retry = await screen.findByRole("button", { name: "重試" });
    failing = false;
    await user.click(retry);
    await screen.findByTestId("dashboard-skeleton");
    expect(cardTitles()).toEqual([]);
    answer.open();

    await screen.findByRole("region", { name: ENTRY_TITLE });
    expect(cardTitles()).toHaveLength(3);
  });

  it("moves focus to the section title when the retried entry-access read succeeds", async () => {
    const user = userEvent.setup();
    let failing = true;
    server.use(
      http.get(DASHBOARD_ENTRY_ACCESS_URL, () =>
        failing
          ? profileErrorResponse("DATABASE_UNAVAILABLE", 503)
          : HttpResponse.json(dashboardEntryAccessBody()),
      ),
    );
    await renderPage(scriptedSource(READY));
    const retry = await screen.findByRole("button", { name: "重試" });
    failing = false;

    await user.click(retry);

    const title = await screen.findByRole("heading", { level: 2, name: ENTRY_TITLE });
    await waitFor(() => {
      expect(title).toHaveFocus();
    });
  });

  it("puts focus back on Retry when the retried entry-access read fails again", async () => {
    const user = userEvent.setup();
    let held = false;
    const answer = gate();
    server.use(
      http.get(DASHBOARD_ENTRY_ACCESS_URL, async () => {
        if (held) await answer.wait;
        return profileErrorResponse("DATABASE_UNAVAILABLE", 503);
      }),
    );
    await renderPage(scriptedSource(READY));
    const retry = await screen.findByRole("button", { name: "重試" });
    held = true;

    await user.click(retry);
    const hint = await screen.findByText("載入中");
    await waitFor(() => {
      expect(hint).toHaveFocus();
    });
    answer.open();

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "重試" })).toHaveFocus();
    });
    expect(screen.getByRole("alert")).toHaveTextContent(ERROR_TITLE);
  });

  it("不預期的 403 也當成讀取失敗: the error screen, no blocked screen, no hint of which cell", async () => {
    server.use(
      http.get(DASHBOARD_ENTRY_ACCESS_URL, () => profileErrorResponse("PERMISSION_DENIED", 403)),
    );
    await renderPage(scriptedSource(READY));

    const alert = await screen.findByRole("alert");

    expect(alert).toHaveTextContent(ERROR_TITLE);
    expect(screen.getByRole("button", { name: "重試" })).toBeInTheDocument();
    expect(screen.queryByText(/無權限|沒有權限/)).toBeNull();
    expect(cardTitles()).toEqual([]);
  });
});

describe("the real task-role read failing and retried (task-members-settings design D22)", () => {
  const TRACE_ID = "6f0e2d1c-3b4a-4c5d-8e9f-0a1b2c3d4e5f";

  /** Renders the page with the live task-role source, no provider. */
  async function renderLive(): Promise<QueryClient> {
    const client = createQueryClient();
    const current = createMemoryRouter([{ path: LANDING, element: <DashboardPage /> }], {
      initialEntries: [LANDING],
    });
    router = current;
    render(
      <QueryClientProvider client={client}>
        <RouterProvider useTransitions={false} router={current} />
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(client.getQueryData(getGetCurrentSessionQueryKey())).toBeDefined();
    });
    return client;
  }

  function failRoles(): void {
    server.use(
      http.get(TASK_ROLE_SUMMARY_URL, () =>
        HttpResponse.json(errorBody({ code: "INTERNAL_ERROR", traceId: TRACE_ID }), {
          status: 500,
        }),
      ),
    );
  }

  it("shows the trace id line with 複製 when the read answers 500 with a traceId", async () => {
    failRoles();
    await renderLive();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(ERROR_TITLE);
    expect(alert).toHaveTextContent(`追蹤碼：${TRACE_ID}`);
    expect(within(alert).getByRole("button", { name: "複製追蹤碼" })).toBeInTheDocument();
  });

  it("draws no trace id line when the connection fails", async () => {
    server.use(http.get(TASK_ROLE_SUMMARY_URL, () => HttpResponse.error()));
    await renderLive();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(ERROR_TITLE);
    expect(alert).not.toHaveTextContent("追蹤碼");
    expect(within(alert).queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });

  it("lets a later load keep focus where it is after a retry succeeded", async () => {
    const user = userEvent.setup();
    failRoles();
    const client = await renderLive();
    const retry = await screen.findByRole("button", { name: "重試" });
    server.use(taskRoleSummaryHandler([]));
    await user.click(retry);

    const title = await screen.findByRole("heading", { level: 2, name: ENTRY_TITLE });
    await waitFor(() => {
      expect(title).toHaveFocus();
    });
    title.blur();

    await act(() => client.resetQueries({ queryKey: getGetTaskRoleSummaryQueryKey() }));
    const again = await screen.findByRole("heading", { level: 2, name: ENTRY_TITLE });
    expect(again).not.toHaveFocus();
  });

  it("puts focus back on Retry when the retried read fails again", async () => {
    const user = userEvent.setup();
    failRoles();
    await renderLive();

    await user.click(await screen.findByRole("button", { name: "重試" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "重試" })).toHaveFocus();
    });
    expect(screen.getByRole("alert")).toHaveTextContent(ERROR_TITLE);
  });
});

describe("失效的邀請連結在儀表板說明一次", () => {
  const SENTENCE = {
    "zh-TW": "邀請已失效，請聯絡專案負責人重寄。",
    en: "This invitation is no longer valid. Please ask the project leader to resend it.",
  } as const;
  const WARNING = { variant: "warning", message: "先來的通知" } as const;

  /** The shell's one notice now; the shell itself is not drawn here. */
  function noticeNow(): ToastEntry | null {
    const { result, unmount } = renderHook(() => useToast());
    unmount();
    return result.current;
  }

  const FAILED: TaskRoleSourceState = { status: "error", retry: () => undefined };

  beforeEach(() => {
    server.use(signedInHandler(SPEC_MEMBER), dashboardEntryAccessHandler());
  });

  afterEach(() => {
    configure({ reactStrictMode: false });
    clearInvalidInvitation();
    dismissToast();
  });

  it.each([
    ["the skeleton", LOADING, "zh-TW"],
    ["a failed load", FAILED, "zh-TW"],
    ["a layout", READY, "zh-TW"],
    ["a layout, in English", READY, "en"],
  ] as const)("shows an error beside %s", async (_beside, state, language) => {
    await changeInterfaceLanguage(language);
    markInvalidInvitation();

    await renderPage(scriptedSource(state));

    expect(noticeNow()).toMatchObject({
      variant: "error",
      message: SENTENCE[language],
      placement: "bottom-end",
    });
    await changeInterfaceLanguage("zh-TW");
  });

  it("says nothing without a link that stopped working", async () => {
    await renderPage(scriptedSource(READY));

    expect(noticeNow()).toBeNull();
  });

  it("已有別的通知時等它不見", async () => {
    showToast(WARNING);
    markInvalidInvitation();
    await renderPage(scriptedSource(READY));
    expect(noticeNow()?.message).toBe(WARNING.message);

    act(() => {
      dismissToast();
    });
    expect(noticeNow()?.message).toBe(SENTENCE["zh-TW"]);

    act(() => {
      dismissToast();
    });
    expect(noticeNow()).toBeNull();
  });

  it("keeps it for the next visit when its turn had not come", async () => {
    showToast(WARNING);
    markInvalidInvitation();
    await renderPage(scriptedSource(READY));
    cleanup();
    dismissToast();
    expect(noticeNow()).toBeNull();

    await renderPage(scriptedSource(READY));

    expect(noticeNow()?.message).toBe(SENTENCE["zh-TW"]);
  });

  it("shows it once, though the page mounts twice in StrictMode and again later", async () => {
    configure({ reactStrictMode: true });
    markInvalidInvitation();
    const before = noticeNow();
    await renderPage(scriptedSource(READY));
    const shown = noticeNow();
    expect(before).toBeNull();
    expect(shown?.message).toBe(SENTENCE["zh-TW"]);

    act(() => {
      dismissToast();
    });
    cleanup();
    await renderPage(scriptedSource(READY));

    expect(noticeNow()).toBeNull();
  });
});
