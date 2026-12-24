/**
 * The workspace tabs wired into AppShellLayout (workspace-tabs task 3.2;
 * design D3, D4, D6, D7, D11). A memory router with routes declared in this
 * test, the real layout, store and view; only the outer boundaries are
 * replaced: MSW answers the session, sessionStorage is jsdom's own and is
 * emptied between tests, matchMedia is stubbed for the phone layout.
 */
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { StrictMode, useEffect, useState } from "react";
import { createMemoryRouter, Link, useNavigate, useParams, useSearchParams } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearWorkspaceTabs,
  dismissToast,
  getWorkspaceTabsSnapshot,
  loadWorkspaceTabs,
  registerUnsavedConfirm,
  removeTab,
  reportBlocked,
  reportUnsaved,
  showToast,
} from "@/features/app-shell";
import { server } from "@/test/msw-server";
import { CURRENT_SESSION_URL, SPEC_MEMBER, sessionBody } from "@/test/session-fixtures";

import { AppRoot } from "./app-root";
import { AppShellLayout } from "./app-shell-layout";
import { AppProviders } from "./providers";
import { createQueryClient } from "./query-client";

const DASHBOARD_TAB = {
  kind: "dashboard",
  title: "workspaceTabs.pageName.dashboard",
  iconNavKey: "dashboard",
  identity: "viewState",
  reportsUnsaved: false,
};

/** Test-only page kinds; their titles are page-name keys that exist. */
const PLAIN_TAB = {
  kind: "testPlain",
  title: "workspaceTabs.pageName.taskList",
  iconNavKey: "taskManagement",
  identity: "viewState",
  reportsUnsaved: false,
};

const UNSAVED_TAB = {
  kind: "testUnsaved",
  title: "workspaceTabs.pageName.taskNew",
  iconNavKey: "taskManagement",
  identity: "viewState",
  reportsUnsaved: true,
};

/**
 * A page told apart by its task and mode, both in the query; `item` is its
 * content (workspace-tab-content design D1).
 */
const ITEM_TAB = {
  kind: "testItems",
  title: {
    chip: {
      param: "role",
      values: { reviewer: { key: "workspaceTabs.chip.review", tone: "info" } },
      fallback: { key: "workspaceTabs.chip.annotate", tone: "neutral" },
    },
    kindNameKey: "workspaceTabs.kindName.annotationWorkspace",
  },
  taskIdParam: { query: "task" },
  iconNavKey: "annotation",
  identity: {
    params: ["task", { name: "role", values: ["annotator", "reviewer"], default: "annotator" }],
  },
  reportsUnsaved: true,
};

/** Item `item` of `task` on the page above. */
function itemUrl(item: number, task = "T-1"): string {
  return `/w?task=${task}&item=${String(item)}`;
}

/** How often the item page has been mounted, and has been asked before a close. */
const itemPage = { mounts: 0, asked: 0 };

/** A page that names itself and links to the others. */
function PlainPage() {
  const { slot = "dashboard" } = useParams();
  return (
    <div>
      <h1>{`page ${slot}`}</h1>
      <Link to="/p/a">to a</Link>
      <Link to="/p/b">to b</Link>
      <Link to="/p/c">to c</Link>
      <Link to="/p/x?view=members">to members</Link>
      <Link to="/p/x?view=overview">to overview</Link>
    </div>
  );
}

/** A page with an input that reports unsaved changes and its own confirmation. */
function UnsavedPage() {
  const { slot = "" } = useParams();
  const [asking, setAsking] = useState<((ok: boolean) => void) | null>(null);
  const [blocked, setBlocked] = useState(false);

  useEffect(
    () =>
      registerUnsavedConfirm(
        () =>
          new Promise<boolean>((resolve) => {
            setAsking(() => resolve);
          }),
      ),
    [],
  );

  if (blocked) return <p>blocked screen</p>;
  return (
    <div>
      <h1>{`unsaved ${slot}`}</h1>
      <label>
        draft
        <input
          onChange={() => {
            reportUnsaved(true);
          }}
        />
      </label>
      <button
        type="button"
        onClick={() => {
          setBlocked(true);
          reportBlocked(true);
        }}
      >
        lose access
      </button>
      {asking === null ? null : (
        <div role="dialog" aria-label="discard?">
          <button
            type="button"
            onClick={() => {
              asking(true);
              setAsking(null);
            }}
          >
            discard
          </button>
          <button
            type="button"
            onClick={() => {
              asking(false);
              setAsking(null);
            }}
          >
            keep
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * An item page: a section and a typed draft that live in the page alone, ways
 * to other items and to the other task, and its own confirmation, which it
 * leaves open when the item changes under it.
 */
function ItemPage() {
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(false);
  const [asking, setAsking] = useState<((ok: boolean) => void) | null>(null);
  const task = search.get("task") ?? "";
  const item = Number(search.get("item"));

  useEffect(() => {
    itemPage.mounts += 1;
  }, []);
  useEffect(
    () =>
      registerUnsavedConfirm(() => {
        itemPage.asked += 1;
        return new Promise<boolean>((resolve) => {
          setAsking(() => resolve);
        });
      }),
    [],
  );

  return (
    <div data-testid="item-page">
      <h1>{`${task} item ${String(item)}`}</h1>
      <button
        type="button"
        onClick={() => {
          void navigate(itemUrl(item + 1, task), { replace: true });
        }}
      >
        next item
      </button>
      <Link to={itemUrl(item + 1, task)}>to the next item</Link>
      <Link to={itemUrl(1, task === "T-1" ? "T-2" : "T-1")}>to the other task</Link>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => {
          setExpanded((open) => !open);
        }}
      >
        section
      </button>
      <label>
        answer
        <input
          onChange={() => {
            reportUnsaved(true);
          }}
        />
      </label>
      {asking === null ? null : (
        <button
          type="button"
          onClick={() => {
            asking(true);
            setAsking(null);
          }}
        >
          discard the item
        </button>
      )}
    </div>
  );
}

/** How often the slow page has been asked before a close. */
const slowPage = { asked: 0 };

/** An unsaved page that registers its confirmation only once it is ready (slow to load). */
function SlowPage() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!ready) return undefined;
    return registerUnsavedConfirm(() => {
      slowPage.asked += 1;
      return Promise.resolve(true);
    });
  }, [ready]);
  return (
    <div>
      <h1>slow page</h1>
      <label>
        slow draft
        <input
          onChange={() => {
            reportUnsaved(true);
          }}
        />
      </label>
      <button
        type="button"
        onClick={() => {
          setReady(true);
        }}
      >
        ready
      </button>
    </div>
  );
}

const SLOW_TAB = { ...UNSAVED_TAB, kind: "testSlow", title: "workspaceTabs.pageName.roleSettings" };

function routes() {
  return [
    {
      element: <AppRoot />,
      children: [
        {
          element: <AppShellLayout />,
          children: [
            {
              path: "/dashboard/dashboard",
              element: <PlainPage />,
              handle: { navKey: "dashboard", workspaceTab: DASHBOARD_TAB },
            },
            {
              path: "/p/:slot",
              element: <PlainPage />,
              handle: { navKey: "taskManagement", workspaceTab: PLAIN_TAB },
            },
            {
              path: "/u/:slot",
              element: <UnsavedPage />,
              handle: { navKey: "taskManagement", workspaceTab: UNSAVED_TAB },
            },
            {
              path: "/s/:slot",
              element: <SlowPage />,
              handle: { navKey: "taskManagement", workspaceTab: SLOW_TAB },
            },
            {
              path: "/w",
              element: <ItemPage />,
              handle: { navKey: "annotation", workspaceTab: ITEM_TAB },
            },
            {
              path: "/slow-items",
              element: <SlowPage />,
              handle: {
                navKey: "annotation",
                workspaceTab: { ...ITEM_TAB, kind: "testSlowItems" },
              },
            },
          ],
        },
      ],
    },
  ];
}

let current: ReturnType<typeof createMemoryRouter> | undefined;

function openAt(...entries: string[]) {
  current = createMemoryRouter(routes(), {
    initialEntries: entries,
    initialIndex: entries.length - 1,
  });
  // StrictMode as in src/main.tsx: its double-run effects re-register a page's confirmation.
  render(
    <StrictMode>
      <AppProviders client={createQueryClient()}>
        <RouterProvider useTransitions={false} router={current} />
      </AppProviders>
    </StrictMode>,
  );
  return current;
}

function router() {
  if (current === undefined) throw new Error("openAt first");
  return current;
}

function url(): string {
  const { pathname, search } = router().state.location;
  return pathname + search;
}

async function tabNames(): Promise<string[]> {
  const list = await screen.findByRole("tablist", { name: "工作頁籤" });
  return within(list)
    .getAllByRole("tab")
    .map((tab) => tab.getAttribute("title") ?? "");
}

function activeTabName(): string | null {
  return screen.queryByRole("tab", { selected: true })?.getAttribute("title") ?? null;
}

/** Opens `paths` one after another by navigating, as links would. */
async function visit(...paths: string[]): Promise<void> {
  for (const path of paths) {
    await act(async () => {
      await router().navigate(path);
    });
  }
}

/** Stubs the window width: phone below 768px. */
function stubPhone(): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

beforeEach(() => {
  window.sessionStorage.clear();
  clearWorkspaceTabs();
  dismissToast();
  server.use(http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(SPEC_MEMBER))));
});

afterEach(() => {
  current?.dispose();
  current = undefined;
  clearWorkspaceTabs();
  dismissToast();
  vi.unstubAllGlobals();
});

describe("first judgement after mounting (design D3 row 1)", () => {
  it("每一頁都看得到頁籤列: opens the URL's page as the only, active tab", async () => {
    openAt("/dashboard/dashboard");

    expect(await tabNames()).toEqual(["儀表板"]);
    expect(activeTabName()).toBe("儀表板");
    expect(screen.getByRole("heading", { name: "page dashboard" })).toBeInTheDocument();
    expect(screen.getByRole("tabpanel", { name: "儀表板" })).toBeInTheDocument();
  });

  it("switches to the stored tab open at the URL, or opens a new one, never going back", async () => {
    openAt("/dashboard/dashboard");
    await tabNames();
    await visit("/p/a");
    await screen.findByRole("heading", { name: "page a" });
    router().dispose();
    current = undefined;
    document.body.innerHTML = "";

    openAt("/dashboard/dashboard");
    await waitFor(() => {
      expect(activeTabName()).toBe("儀表板");
    });
    expect(await tabNames()).toEqual(["儀表板", "任務列表"]);
    expect(url()).toBe("/dashboard/dashboard");
  });

  it("goes back to the active tab's URL on a POP to another path in the same mount", async () => {
    const memory = openAt("/dashboard/dashboard", "/p/a");
    await screen.findByRole("heading", { name: "page a" });

    await act(async () => {
      await memory.navigate(-1);
    });

    await waitFor(() => {
      expect(url()).toBe("/p/a");
    });
    expect(await tabNames()).toEqual(["任務列表"]);
  });
});

describe("opening and switching", () => {
  it("頁內切換撞到已開的頁籤: switches with a notice; the old tab keeps its URL", async () => {
    const user = userEvent.setup();
    openAt("/p/x?view=members");
    await tabNames();
    await visit("/dashboard/dashboard", "/p/x?view=overview");
    await screen.findByRole("heading", { name: "page x" });
    expect(await tabNames()).toHaveLength(3);

    await user.click(screen.getByRole("link", { name: "to members" }));

    await waitFor(() => {
      expect(url()).toBe("/p/x?view=members");
    });
    expect(await tabNames()).toHaveLength(3);
    expect(await screen.findByText("已切換至既有頁籤")).toBeInTheDocument();
  });

  it("上一頁只在同一個頁籤內移動", async () => {
    const memory = openAt("/dashboard/dashboard");
    await tabNames();
    await visit("/p/x?view=overview", "/p/x?view=members");

    await act(async () => {
      await memory.navigate(-1);
    });

    await waitFor(() => {
      expect(url()).toBe("/p/x?view=overview");
    });
    expect(await tabNames()).toHaveLength(2);
    expect(activeTabName()).toBe("任務列表");
  });

  it("全部都有未儲存變更時擋下: goes back to the active tab and warns", async () => {
    const user = userEvent.setup();
    openAt("/u/1");
    for (const slot of ["1", "2", "3", "4", "5", "6", "7", "8"]) {
      if (slot !== "1") await visit(`/u/${slot}`);
      await user.type(await screen.findByLabelText("draft"), "x");
    }
    expect(await tabNames()).toHaveLength(8);

    await visit("/p/new");

    await waitFor(() => {
      expect(url()).toBe("/u/8");
    });
    expect(await tabNames()).toHaveLength(8);
    expect(
      await screen.findByText(
        "已開 8 個頁籤，而且每一個都有還沒送出的內容。請先送出或關閉其中一個，再開新的頁面。",
      ),
    ).toBeInTheDocument();
  });
});

describe("closing", () => {
  it("關閉後沒有任何工作頁籤: the empty state, URL unchanged, focus on its title", async () => {
    const user = userEvent.setup();
    openAt("/dashboard/dashboard");
    await tabNames();

    await user.click(screen.getByRole("button", { name: "關閉 儀表板" }));

    expect(screen.queryByRole("tablist")).toBeNull();
    const titles = screen.getAllByText("沒有開啟的頁籤");
    expect(titles.length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("從左側選單開啟一個頁面，它會出現在這裡。")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "page dashboard" })).toBeNull();
    expect(url()).toBe("/dashboard/dashboard");
    await waitFor(() => {
      expect(document.activeElement?.id).toBe("workspace-tabs-empty-title");
    });
  });

  it("空狀態點回儀表板: opens the dashboard tab again", async () => {
    const user = userEvent.setup();
    openAt("/p/a");
    await tabNames();
    await user.click(screen.getByRole("button", { name: "關閉 任務列表" }));

    await user.click(screen.getByRole("button", { name: "回儀表板" }));

    await waitFor(() => {
      expect(url()).toBe("/dashboard/dashboard");
    });
    expect(await tabNames()).toEqual(["儀表板"]);
  });

  it("關閉作用中的頁籤後焦點移動 to the right neighbour", async () => {
    const user = userEvent.setup();
    openAt("/dashboard/dashboard");
    await tabNames();
    await visit("/p/a", "/u/1");
    await user.click(screen.getByRole("tab", { name: "任務列表" }));
    await waitFor(() => {
      expect(url()).toBe("/p/a");
    });

    await user.click(screen.getByRole("button", { name: "關閉 任務列表" }));

    await waitFor(() => {
      expect(url()).toBe("/u/1");
    });
    expect(await tabNames()).toEqual(["儀表板", "新增任務"]);
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole("tab", { name: "新增任務" }));
    });
  });

  it("關閉有未儲存變更的頁籤: the page's own dialog; keep leaves everything", async () => {
    const user = userEvent.setup();
    openAt("/u/1");
    await user.type(await screen.findByLabelText("draft"), "x");

    await user.click(screen.getByRole("button", { name: "關閉 新增任務" }));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "關閉 新增任務" }));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "keep" }));

    expect(await tabNames()).toEqual(["新增任務"]);
    expect(screen.getByLabelText("draft")).toHaveValue("x");
  });

  it("非作用中的未儲存頁籤: switches first, cancel stays, confirm returns to the original tab", async () => {
    const user = userEvent.setup();
    openAt("/u/1");
    await user.type(await screen.findByLabelText("draft"), "x");
    await visit("/dashboard/dashboard");
    await screen.findByRole("heading", { name: "page dashboard" });

    await user.click(screen.getByRole("button", { name: "關閉 新增任務" }));
    await screen.findByRole("dialog", { name: "discard?" });
    expect(url()).toBe("/u/1");
    await user.click(screen.getByRole("button", { name: "keep" }));
    expect(activeTabName()).toBe("新增任務");

    await user.click(screen.getByRole("button", { name: "關閉 新增任務" }));
    await user.click(await screen.findByRole("button", { name: "discard" }));

    await waitFor(() => {
      expect(url()).toBe("/dashboard/dashboard");
    });
    expect(await tabNames()).toEqual(["儀表板"]);
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole("tab", { name: "儀表板" }));
    });
  });

  it("其餘頁面一律視為沒有未儲存變更", async () => {
    const user = userEvent.setup();
    openAt("/p/a");
    await tabNames();
    await visit("/dashboard/dashboard");

    await user.click(screen.getByRole("button", { name: "關閉 任務列表" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await tabNames()).toEqual(["儀表板"]);
  });

  it("有未儲存變更的頁籤失去權限後仍關得掉, from the tab, Alt+W and the overview row", async () => {
    const user = userEvent.setup();
    openAt("/dashboard/dashboard");
    await tabNames();
    for (const via of ["tab", "altW", "overview"] as const) {
      await visit("/u/1");
      await user.type(await screen.findByLabelText("draft"), "x");
      await user.click(screen.getByRole("button", { name: "lose access" }));
      await screen.findByText("blocked screen");

      if (via === "tab") {
        await user.click(screen.getByRole("button", { name: "關閉 新增任務" }));
      } else if (via === "altW") {
        await user.keyboard("{Alt>}w{/Alt}");
      } else {
        await user.click(screen.getByRole("button", { name: /^已開啟 \d+ 頁$/ }));
        const menu = await screen.findByTestId("workspace-tab-overview-menu");
        await user.click(within(menu).getByRole("button", { name: "關閉 新增任務" }));
      }

      expect(screen.queryByRole("dialog", { name: "discard?" })).toBeNull();
      expect(await tabNames()).toEqual(["儀表板"]);
      await user.keyboard("{Escape}");
    }
  });

  it("換成攔阻畫面的未儲存頁籤不被全部關閉與淘汰", async () => {
    const user = userEvent.setup();
    openAt("/dashboard/dashboard");
    await tabNames();
    await visit("/u/1");
    await user.type(await screen.findByLabelText("draft"), "x");
    await user.click(screen.getByRole("button", { name: "lose access" }));

    await user.click(screen.getByRole("button", { name: /^已開啟 2 頁$/ }));
    await user.click(await screen.findByRole("button", { name: "全部關閉" }));

    expect(await tabNames()).toEqual(["新增任務"]);
    expect(await screen.findByText("1 個頁籤有未儲存變更，沒有關閉。")).toBeInTheDocument();
    expect(screen.queryByTestId("workspace-tab-overview-menu")).toBeNull();

    await visit("/p/1", "/p/2", "/p/3", "/p/4", "/p/5", "/p/6", "/p/7", "/p/8");
    expect(await tabNames()).toContain("新增任務");
    expect(await tabNames()).toHaveLength(8);
  });
});

describe("the overview menu", () => {
  it("全部關閉後沒有頁籤時顯示空狀態, the menu closed and the URL kept", async () => {
    const user = userEvent.setup();
    openAt("/p/a");
    await tabNames();
    await visit("/p/b", "/p/c");

    await user.click(screen.getByRole("button", { name: "已開啟 3 頁" }));
    await user.click(await screen.findByRole("button", { name: "全部關閉" }));

    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.getByText("從左側選單開啟一個頁面，它會出現在這裡。")).toBeInTheDocument();
    expect(url()).toBe("/p/c");
    await waitFor(() => {
      expect(document.activeElement?.id).toBe("workspace-tabs-empty-title");
    });
  });

  it("點總覽選單的項目切換頁籤, then reopen brings a closed tab back with focus on it", async () => {
    const user = userEvent.setup();
    openAt("/p/a");
    await tabNames();
    await visit("/p/b");

    await user.click(screen.getByRole("button", { name: "已開啟 2 頁" }));
    const menu = await screen.findByTestId("workspace-tab-overview-menu");
    await user.click(within(menu).getAllByRole("option")[0] ?? menu);
    await waitFor(() => {
      expect(url()).toBe("/p/a");
    });
    expect(screen.queryByTestId("workspace-tab-overview-menu")).toBeNull();

    const [firstClose] = screen.getAllByRole("button", { name: "關閉 任務列表" });
    if (firstClose !== undefined) await user.click(firstClose);
    await user.click(screen.getByRole("button", { name: /^已開啟 \d 頁$/ }));
    await user.click(await screen.findByRole("button", { name: "重開剛關閉的" }));

    expect(await tabNames()).toHaveLength(2);
    expect(screen.queryByTestId("workspace-tab-overview-menu")).toBeNull();
    await waitFor(() => {
      expect(document.activeElement?.getAttribute("role")).toBe("tab");
    });
  });
});

describe("the tab keys (design D8)", () => {
  it("Alt 加數字切換頁籤, and a position with no tab does nothing", async () => {
    const user = userEvent.setup();
    openAt("/dashboard/dashboard");
    await tabNames();
    await visit("/p/a", "/u/1");
    await user.click(screen.getByRole("tab", { name: "儀表板" }));
    document.body.focus();

    await user.keyboard("{Alt>}3{/Alt}");
    await waitFor(() => {
      expect(url()).toBe("/u/1");
    });
    await user.keyboard("{Alt>}5{/Alt}");
    expect(url()).toBe("/u/1");
    expect(await tabNames()).toHaveLength(3);
  });

  it("修飾鍵改變字元時仍能切換: Digit1 that types ¡", async () => {
    openAt("/dashboard/dashboard");
    await tabNames();
    await visit("/p/a");

    act(() => {
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { code: "Digit1", key: "¡", altKey: true, bubbles: true }),
      );
    });

    await waitFor(() => {
      expect(url()).toBe("/dashboard/dashboard");
    });
  });

  it("Alt+W 關閉作用中頁籤, focus on the next tab; 按 Alt+Shift+T 重開", async () => {
    const user = userEvent.setup();
    openAt("/dashboard/dashboard");
    await tabNames();
    await visit("/p/a", "/u/1");
    await user.click(screen.getByRole("tab", { name: "儀表板" }));

    await user.keyboard("{Alt>}w{/Alt}");
    await waitFor(() => {
      expect(url()).toBe("/p/a");
    });
    expect(await tabNames()).toEqual(["任務列表", "新增任務"]);
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole("tab", { name: "任務列表" }));
    });

    await user.keyboard("{Alt>}{Shift>}t{/Shift}{/Alt}");
    await waitFor(() => {
      expect(url()).toBe("/dashboard/dashboard");
    });
    expect(await tabNames()).toContain("儀表板");
  });

  it("輸入框內不攔截數字鍵、關閉鍵與重開鍵", async () => {
    const user = userEvent.setup();
    openAt("/dashboard/dashboard");
    await tabNames();
    await visit("/p/a", "/u/1");
    await user.click(screen.getByRole("button", { name: "關閉 任務列表" }));
    const draft = await screen.findByLabelText("draft");
    draft.focus();

    await user.keyboard("{Alt>}1{/Alt}");
    await user.keyboard("{Alt>}w{/Alt}");
    await user.keyboard("{Alt>}{Shift>}t{/Shift}{/Alt}");

    expect(url()).toBe("/u/1");
    expect(await tabNames()).toEqual(["儀表板", "新增任務"]);
  });

  it("小螢幕不攔截頁籤快捷鍵", async () => {
    const user = userEvent.setup();
    stubPhone();
    openAt("/p/a");
    await screen.findByRole("heading", { name: "page a" });
    await visit("/dashboard/dashboard");

    await user.keyboard("{Alt>}1{/Alt}");
    await user.keyboard("{Alt>}w{/Alt}");

    expect(url()).toBe("/dashboard/dashboard");
    expect(await screen.findByRole("button", { name: "已開啟 2 頁" })).toBeInTheDocument();
  });
});

describe("a close interrupted by switching away (design D4)", () => {
  it("still closes other tabs after leaving a tab whose page had not registered its confirmation", async () => {
    const user = userEvent.setup();
    openAt("/s/1");
    await user.type(await screen.findByLabelText("slow draft"), "x");
    await visit("/dashboard/dashboard");
    await visit("/p/a");

    await user.click(screen.getByRole("button", { name: "關閉 角色設定" }));
    await screen.findByRole("heading", { name: "slow page" });
    await user.click(screen.getByRole("tab", { name: "任務列表" }));
    await screen.findByRole("heading", { name: "page a" });
    await user.click(screen.getByRole("button", { name: "關閉 儀表板" }));

    expect(await tabNames()).toEqual(["角色設定", "任務列表"]);
  });

  it("closes an inactive unsaved tab on discard, though StrictMode re-registered its confirmation", async () => {
    const user = userEvent.setup();
    openAt("/u/1");
    await user.type(await screen.findByLabelText("draft"), "x");
    await visit("/dashboard/dashboard");
    await screen.findByRole("heading", { name: "page dashboard" });

    await user.click(screen.getByRole("button", { name: "關閉 新增任務" }));
    await user.click(await screen.findByRole("button", { name: "discard" }));

    await waitFor(async () => {
      expect(await tabNames()).toEqual(["儀表板"]);
    });
  });

  it("drops the close when a same-path POP changes the page with its confirmation open", async () => {
    const user = userEvent.setup();
    const memory = openAt("/u/1", "/u/1?view=2");
    await user.type(await screen.findByLabelText("draft"), "x");
    await user.click(screen.getByRole("button", { name: "關閉 新增任務" }));
    await screen.findByRole("dialog", { name: "discard?" });

    await act(async () => {
      await memory.navigate(-1);
    });
    await waitFor(() => {
      expect(url()).toBe("/u/1");
    });
    // The page stays, its draft included; this one leaves its own dialog open.
    expect(screen.getByLabelText("draft")).toHaveValue("x");

    // An answer after the change is about content that is gone.
    await user.click(screen.getByRole("button", { name: "discard" }));
    expect(screen.queryByRole("dialog", { name: "discard?" })).toBeNull();
    expect(await tabNames()).toEqual(["新增任務"]);

    // Closing again asks again.
    await user.click(screen.getByRole("button", { name: "關閉 新增任務" }));
    await user.click(await screen.findByRole("button", { name: "discard" }));
    await waitFor(() => {
      expect(screen.queryByRole("tablist")).toBeNull();
    });
  });

  it("still closes after its page went away with the confirmation open", async () => {
    const user = userEvent.setup();
    openAt("/u/1");
    await user.type(await screen.findByLabelText("draft"), "x");
    await visit("/dashboard/dashboard");
    await user.click(screen.getByRole("button", { name: "關閉 新增任務" }));
    await screen.findByRole("dialog", { name: "discard?" });

    await user.keyboard("{Alt>}1{/Alt}");
    expect(screen.getByRole("dialog", { name: "discard?" })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "儀表板" }));
    await screen.findByRole("heading", { name: "page dashboard" });

    await user.click(screen.getByRole("button", { name: "關閉 新增任務" }));
    expect(await screen.findByRole("dialog", { name: "discard?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "discard" }));
    await waitFor(async () => {
      expect(await tabNames()).toEqual(["儀表板"]);
    });
  });
});

describe("the scroll position (design D7)", () => {
  /** Sets the window's scroll position as the browser would, optionally firing `scroll`. */
  function scrollWindowTo(y: number, fire: boolean): void {
    Object.defineProperty(window, "scrollY", { configurable: true, value: y });
    if (fire) window.dispatchEvent(new Event("scroll"));
  }

  afterEach(() => {
    scrollWindowTo(0, false);
    window.scrollTo = () => undefined;
  });

  it("keeps the left tab's position when a link leaves it, though the browser clamped the scroll", async () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo;
    const user = userEvent.setup();
    openAt("/p/a");
    await screen.findByRole("heading", { name: "page a" });
    await visit("/dashboard/dashboard");
    await user.click(screen.getByRole("tab", { name: "任務列表" }));
    await screen.findByRole("heading", { name: "page a" });
    scrollWindowTo(600, true);

    // The new page replaces the old one; by the time the shell judges the
    // location, the browser has clamped the scroll of the shorter page.
    scrollWindowTo(0, false);
    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await screen.findByRole("heading", { name: "page dashboard" });

    const left = getWorkspaceTabsSnapshot().state.tabs.find((each) => each.url === "/p/a");
    expect(left?.scrollY).toBe(600);
    scrollTo.mockClear();
    await user.click(screen.getByRole("tab", { name: "任務列表" }));
    await waitFor(() => {
      expect(scrollTo).toHaveBeenLastCalledWith(0, 600);
    });
  });

  it("restores the position after a refused open sends the user back to the same tab", async () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo;
    const user = userEvent.setup();
    openAt("/u/1");
    for (const slot of ["1", "2", "3", "4", "5", "6", "7", "8"]) {
      if (slot !== "1") await visit(`/u/${slot}`);
      await user.type(await screen.findByLabelText("draft"), "x");
    }
    scrollWindowTo(450, true);
    scrollWindowTo(0, false);
    scrollTo.mockClear();

    await visit("/p/new");

    await waitFor(() => {
      expect(url()).toBe("/u/8");
    });
    await waitFor(() => {
      expect(scrollTo).toHaveBeenLastCalledWith(0, 450);
    });
  });
});

describe("the notice host", () => {
  it("shows one notice at a time, the later one", async () => {
    openAt("/dashboard/dashboard");
    await tabNames();

    act(() => {
      showToast({ variant: "info", message: "first notice" });
      showToast({ variant: "warning", message: "second notice" });
    });

    expect(await screen.findByText("second notice")).toBeInTheDocument();
    expect(screen.queryByText("first notice")).toBeNull();
  });

  it("draws a notice's supporting line under its message", async () => {
    openAt("/dashboard/dashboard");
    await tabNames();

    act(() => {
      showToast({ variant: "success", message: "User created", description: "Email sent" });
    });

    expect(await screen.findByText("User created")).toBeInTheDocument();
    expect(screen.getByText("Email sent")).toBeInTheDocument();
  });
});

describe("the phone layout", () => {
  it("小螢幕不顯示頁籤列: the brand bar's trigger says N 頁, named 已開啟 N 頁", async () => {
    stubPhone();
    openAt("/p/a");
    await screen.findByRole("heading", { name: "page a" });
    await visit("/p/b", "/p/c");

    expect(screen.queryByRole("tablist")).toBeNull();
    const trigger = await screen.findByRole("button", { name: "已開啟 3 頁" });
    expect(trigger).toHaveTextContent(/^3 頁$/);
  });

  it("小螢幕點選單切換頁籤, focus back on the trigger", async () => {
    const user = userEvent.setup();
    stubPhone();
    openAt("/p/a");
    await screen.findByRole("heading", { name: "page a" });
    await visit("/p/b");

    await user.click(await screen.findByRole("button", { name: "已開啟 2 頁" }));
    const menu = await screen.findByTestId("workspace-tab-overview-menu");
    await user.click(within(menu).getAllByRole("option")[0] ?? menu);

    await waitFor(() => {
      expect(url()).toBe("/p/a");
    });
    expect(screen.queryByTestId("workspace-tab-overview-menu")).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "已開啟 2 頁" }));
    });
  });

  it("小螢幕的空狀態說明", async () => {
    const user = userEvent.setup();
    stubPhone();
    openAt("/p/a");
    await screen.findByRole("heading", { name: "page a" });

    await user.click(await screen.findByRole("button", { name: "已開啟 1 頁" }));
    const menu = await screen.findByTestId("workspace-tab-overview-menu");
    await user.click(within(menu).getByRole("button", { name: "關閉 任務列表" }));
    await user.keyboard("{Escape}");

    expect(screen.getByText("從下方選單開啟一個頁面，它會出現在這裡。")).toBeInTheDocument();
  });
});

describe("removing a page that could not be entered (workspace-tabs design D11)", () => {
  /** Drops the active tab as a page does when its result is "denied", then goes to the dashboard. */
  async function dropActiveTab(): Promise<void> {
    const { activeId } = getWorkspaceTabsSnapshot().state;
    if (activeId === null) throw new Error("no active tab");
    act(() => {
      removeTab(activeId);
    });
    await visit("/dashboard/dashboard");
  }

  it("takes the fresh tab off the tab bar and Alt+Shift+T brings nothing back when the list was empty", async () => {
    const user = userEvent.setup();
    openAt("/dashboard/dashboard");
    await tabNames();
    await visit("/p/a");
    await screen.findByRole("heading", { name: "page a" });

    await dropActiveTab();

    expect(await tabNames()).toEqual(["儀表板"]);
    await user.keyboard("{Alt>}{Shift>}t{/Shift}{/Alt}");
    expect(await tabNames()).toEqual(["儀表板"]);
    expect(url()).toBe("/dashboard/dashboard");
    await user.click(screen.getByRole("button", { name: "已開啟 1 頁" }));
    expect(await screen.findByRole("button", { name: "重開剛關閉的" })).toBeDisabled();
  });

  it("reopens the entry that was already on the list, not the removed tab", async () => {
    const user = userEvent.setup();
    openAt("/p/a");
    await tabNames();
    await visit("/p/b");
    await user.click(screen.getAllByRole("button", { name: "關閉 任務列表" })[0] ?? document.body);
    await visit("/u/1");
    await screen.findByRole("heading", { name: "unsaved 1" });

    await dropActiveTab();
    await user.keyboard("{Alt>}{Shift>}t{/Shift}{/Alt}");

    await waitFor(() => {
      expect(url()).toBe("/p/a");
    });
    expect(await tabNames()).not.toContain("新增任務");
  });

  it("treats a tab restored after a reload as not fresh, and a newly opened one as fresh", async () => {
    openAt("/dashboard/dashboard");
    await tabNames();
    await visit("/p/a");
    await screen.findByRole("heading", { name: "page a" });
    const opened = getWorkspaceTabsSnapshot().state;
    expect(opened.freshIds).toContain(opened.activeId);
    router().dispose();
    current = undefined;
    document.body.innerHTML = "";
    // A reload starts the module again: the tabs come back from sessionStorage alone.
    const ownerId = getWorkspaceTabsSnapshot().ownerId;
    if (ownerId === null) throw new Error("no owner");
    loadWorkspaceTabs(ownerId);

    openAt("/p/a");
    await tabNames();

    await waitFor(() => {
      expect(activeTabName()).toBe("任務列表");
    });
    expect(getWorkspaceTabsSnapshot().state.freshIds).toEqual([]);
  });
});

describe("a page told apart by named params keeps its page (workspace-tab-content design D1, D6)", () => {
  /** Expands the section and types an answer. */
  async function fillItem(user: ReturnType<typeof userEvent.setup>): Promise<void> {
    await user.click(await screen.findByRole("button", { name: "section" }));
    await user.type(screen.getByLabelText("answer"), "x");
  }

  /** Expects the section and the typed answer still there, or both back to their defaults. */
  function expectItemState(kept: boolean): void {
    expect(screen.getByRole("button", { name: "section" })).toHaveAttribute(
      "aria-expanded",
      String(kept),
    );
    expect(screen.getByLabelText("answer")).toHaveValue(kept ? "x" : "");
  }

  /** The unsaved flag of each open item tab, by URL. */
  function unsavedByUrl(): Record<string, boolean> {
    const { tabs } = getWorkspaceTabsSnapshot().state;
    return Object.fromEntries(tabs.map((each) => [each.url, each.unsaved]));
  }

  it("在頁面裡換一筆: the same page, its focus, section and answer stay", async () => {
    const user = userEvent.setup();
    openAt(itemUrl(2));
    await fillItem(user);
    const page = screen.getByTestId("item-page");
    const mounts = itemPage.mounts;
    const next = screen.getByRole("button", { name: "next item" });

    await user.click(next);

    expect(await screen.findByRole("heading", { name: "T-1 item 3" })).toBeInTheDocument();
    expect(url()).toBe(itemUrl(3));
    expect(screen.getByTestId("item-page")).toBe(page);
    expect(itemPage.mounts).toBe(mounts);
    expect(next).toHaveFocus();
    expectItemState(true);
    expect(await tabNames()).toEqual(["標記 T-1"]);
    expect(unsavedByUrl()).toEqual({ [itemUrl(3)]: true });
  });

  it("上一頁回到前一筆: the page stays after a pushed item and back again", async () => {
    const user = userEvent.setup();
    const memory = openAt(itemUrl(1));
    await user.click(await screen.findByRole("link", { name: "to the next item" }));
    await screen.findByRole("heading", { name: "T-1 item 2" });
    await fillItem(user);
    const mounts = itemPage.mounts;

    await act(async () => {
      await memory.navigate(-1);
    });

    expect(await screen.findByRole("heading", { name: "T-1 item 1" })).toBeInTheDocument();
    expect(url()).toBe(itemUrl(1));
    expect(itemPage.mounts).toBe(mounts);
    expectItemState(true);
    expect(await tabNames()).toEqual(["標記 T-1"]);
  });

  it("starts the page anew at another item while it is blocked, so it is checked again", async () => {
    const memory = openAt(itemUrl(1), itemUrl(2));
    const page = await screen.findByTestId("item-page");
    act(() => {
      reportBlocked(true);
    });

    await act(async () => {
      await memory.navigate(-1);
    });

    expect(await screen.findByRole("heading", { name: "T-1 item 1" })).toBeInTheDocument();
    expect(screen.getByTestId("item-page")).not.toBe(page);
    expect(await tabNames()).toEqual(["標記 T-1"]);
  });

  it("點頁籤在兩個任務之間切換: each tab has its own page, and the unsaved one still asks", async () => {
    const user = userEvent.setup();
    openAt(itemUrl(2));
    await tabNames();
    await visit(itemUrl(1, "T-2"));
    await user.click(screen.getByRole("tab", { name: "標記 T-1" }));
    await screen.findByRole("heading", { name: "T-1 item 2" });
    await fillItem(user);

    await user.click(screen.getByRole("tab", { name: "標記 T-2" }));

    expect(await screen.findByRole("heading", { name: "T-2 item 1" })).toBeInTheDocument();
    expectItemState(false);
    expect(unsavedByUrl()).toEqual({ [itemUrl(2)]: true, [itemUrl(1, "T-2")]: false });

    await user.click(screen.getByRole("button", { name: "關閉 標記 T-1" }));
    await user.click(await screen.findByRole("button", { name: "discard the item" }));
    await waitFor(() => {
      expect(url()).toBe(itemUrl(1, "T-2"));
    });
    expect(await tabNames()).toEqual(["標記 T-2"]);
  });

  it("在工作區裡點別的任務: a link to the other task draws it afresh and keeps the first address", async () => {
    const user = userEvent.setup();
    openAt(itemUrl(2));
    await fillItem(user);

    await user.click(screen.getByRole("link", { name: "to the other task" }));

    expect(await screen.findByRole("heading", { name: "T-2 item 1" })).toBeInTheDocument();
    expectItemState(false);
    expect(await tabNames()).toEqual(["標記 T-1", "標記 T-2"]);
    expect(unsavedByUrl()).toEqual({ [itemUrl(2)]: true, [itemUrl(1, "T-2")]: false });
    expect(screen.queryByText("已切換至既有頁籤")).toBeNull();

    // Back by a link too: the open tab takes the address that was clicked.
    await user.click(screen.getByRole("link", { name: "to the other task" }));
    expect(await screen.findByRole("heading", { name: "T-1 item 1" })).toBeInTheDocument();
    expectItemState(false);
    expect(await tabNames()).toHaveLength(2);
  });

  it("確認對話開著時按上一頁: that close is off, though the page answers later; the next one asks again", async () => {
    const user = userEvent.setup();
    const memory = openAt(itemUrl(1));
    await user.click(await screen.findByRole("link", { name: "to the next item" }));
    await screen.findByRole("heading", { name: "T-1 item 2" });
    await fillItem(user);
    const asked = itemPage.asked;
    await user.click(screen.getByRole("button", { name: "關閉 標記 T-1" }));
    await screen.findByRole("button", { name: "discard the item" });

    await act(async () => {
      await memory.navigate(-1);
    });
    await screen.findByRole("heading", { name: "T-1 item 1" });
    await user.click(screen.getByRole("button", { name: "discard the item" }));

    expect(await tabNames()).toEqual(["標記 T-1"]);
    expect(unsavedByUrl()).toEqual({ [itemUrl(1)]: true });

    await user.click(screen.getByRole("button", { name: "關閉 標記 T-1" }));
    await user.click(await screen.findByRole("button", { name: "discard the item" }));
    expect(itemPage.asked).toBe(asked + 2);
    await waitFor(() => {
      expect(screen.queryByRole("tablist")).toBeNull();
    });
  });

  /** Leaves an unsaved item of the slow page, then asks to close its tab before it is ready. */
  async function closeSlowItem(user: ReturnType<typeof userEvent.setup>): Promise<void> {
    openAt("/slow-items?task=T-1&item=1");
    await user.type(await screen.findByLabelText("slow draft"), "x");
    await visit("/dashboard/dashboard");
    await screen.findByRole("heading", { name: "page dashboard" });
    await user.click(screen.getByRole("button", { name: "關閉 標記 T-1" }));
    await screen.findByRole("heading", { name: "slow page" });
  }

  it("drops a close still waiting for the page to ask when the item changes first", async () => {
    const user = userEvent.setup();
    const asked = slowPage.asked;
    await closeSlowItem(user);

    await visit("/slow-items?task=T-1&item=2");
    await user.click(screen.getByRole("button", { name: "ready" }));

    expect(slowPage.asked).toBe(asked);
    expect(await tabNames()).toEqual(["標記 T-1", "儀表板"]);
    expect(unsavedByUrl()["/slow-items?task=T-1&item=2"]).toBe(true);

    // The next close is a new one, and asks about the item on screen.
    await user.click(screen.getByRole("button", { name: "關閉 標記 T-1" }));
    await waitFor(async () => {
      expect(await tabNames()).toEqual(["儀表板"]);
    });
    expect(slowPage.asked).toBe(asked + 1);
  });

  it("still asks a page that registers late when its item stayed, and goes back after the close", async () => {
    const user = userEvent.setup();
    const asked = slowPage.asked;
    await closeSlowItem(user);

    await user.click(screen.getByRole("button", { name: "ready" }));

    await waitFor(async () => {
      expect(await tabNames()).toEqual(["儀表板"]);
    });
    expect(slowPage.asked).toBe(asked + 1);
    expect(url()).toBe("/dashboard/dashboard");
  });

  it("starts another item at the top, restores the same one, and leaves an in-page change alone", async () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo;
    const scrolled = (y: number) => {
      Object.defineProperty(window, "scrollY", { configurable: true, value: y });
      window.dispatchEvent(new Event("scroll"));
    };
    const user = userEvent.setup();
    openAt("/p/a");
    await screen.findByRole("heading", { name: "page a" });
    await visit(itemUrl(2));
    await screen.findByRole("heading", { name: "T-1 item 2" });
    scrolled(600);
    await user.click(screen.getByRole("tab", { name: "任務列表" }));
    await screen.findByRole("heading", { name: "page a" });
    scrolled(0);

    await visit(itemUrl(2));
    await waitFor(() => {
      expect(scrollTo).toHaveBeenLastCalledWith(0, 600);
    });

    scrolled(600);
    scrollTo.mockClear();
    await user.click(screen.getByRole("button", { name: "next item" }));
    await screen.findByRole("heading", { name: "T-1 item 3" });
    await act(async () => {
      await new Promise(requestAnimationFrame);
    });
    expect(scrollTo).not.toHaveBeenCalled();

    await user.click(screen.getByRole("tab", { name: "任務列表" }));
    await screen.findByRole("heading", { name: "page a" });
    scrolled(0);
    await visit(itemUrl(5));
    await screen.findByRole("heading", { name: "T-1 item 5" });
    await waitFor(() => {
      expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    });
    expect(getWorkspaceTabsSnapshot().state.tabs).toHaveLength(2);
    window.scrollTo = () => undefined;
  });

  it("每個頁籤各是自己的一份畫面 on a phone, switching from the overview menu", async () => {
    const user = userEvent.setup();
    stubPhone();
    openAt(itemUrl(1, "T-2"));
    await screen.findByRole("heading", { name: "T-2 item 1" });
    await visit(itemUrl(2));
    await screen.findByRole("heading", { name: "T-1 item 2" });
    await fillItem(user);

    await user.click(screen.getByRole("button", { name: "已開啟 2 頁" }));
    const menu = await screen.findByTestId("workspace-tab-overview-menu");
    await user.click(within(menu).getByRole("option", { name: "標記 T-2" }));

    expect(await screen.findByRole("heading", { name: "T-2 item 1" })).toBeInTheDocument();
    expectItemState(false);
  });

  it("瀏覽器不讓記東西時: another item keeps the page, another task draws it afresh", async () => {
    const user = userEvent.setup();
    const refuse = (): never => {
      throw new DOMException("denied", "SecurityError");
    };
    vi.stubGlobal("sessionStorage", { getItem: refuse, setItem: refuse, removeItem: refuse });
    openAt(itemUrl(2));
    await fillItem(user);
    const mounts = itemPage.mounts;

    await user.click(screen.getByRole("button", { name: "next item" }));
    await screen.findByRole("heading", { name: "T-1 item 3" });
    expect(itemPage.mounts).toBe(mounts);
    expectItemState(true);

    await user.click(screen.getByRole("link", { name: "to the other task" }));
    expect(await screen.findByRole("heading", { name: "T-2 item 1" })).toBeInTheDocument();
    expectItemState(false);
    expect(await tabNames()).toEqual(["標記 T-2"]);
  });
});

describe("the mark of a tab just opened (workspace-tab-content design D5)", () => {
  /** The addresses of the tabs marked as just opened. */
  function freshUrls(): string[] {
    const { tabs, freshIds } = getWorkspaceTabsSnapshot().state;
    return tabs.filter((each) => freshIds.includes(each.id)).map((each) => each.url);
  }

  /** Starts the page again from sessionStorage alone, as a reload at `path` would. */
  function reloadAt(path: string): void {
    const { ownerId } = getWorkspaceTabsSnapshot();
    if (ownerId === null) throw new Error("no owner");
    router().dispose();
    current = undefined;
    document.body.innerHTML = "";
    loadWorkspaceTabs(ownerId);
    openAt(path);
  }

  it.each(["its tab", "the overview menu", "the close of another tab"])(
    "還沒讀完就切走再切回: leaving by %s clears it, and coming back does not bring it back",
    async (way) => {
      const user = userEvent.setup();
      openAt("/u/1");
      await user.type(await screen.findByLabelText("draft"), "x");
      await visit("/p/a");
      await screen.findByRole("heading", { name: "page a" });
      expect(freshUrls()).toContain("/p/a");

      if (way === "its tab") {
        await user.click(screen.getByRole("tab", { name: "新增任務" }));
      } else if (way === "the overview menu") {
        await user.click(screen.getByRole("button", { name: "已開啟 2 頁" }));
        const menu = await screen.findByTestId("workspace-tab-overview-menu");
        await user.click(within(menu).getByRole("option", { name: "新增任務" }));
      } else {
        // An unsaved tab is switched to before its page asks; keeping it stays there.
        await user.click(screen.getByRole("button", { name: "關閉 新增任務" }));
        await user.click(await screen.findByRole("button", { name: "keep" }));
      }
      await screen.findByRole("heading", { name: "unsaved 1" });
      expect(freshUrls()).toEqual([]);

      await user.click(screen.getByRole("tab", { name: "任務列表" }));
      await screen.findByRole("heading", { name: "page a" });
      expect(freshUrls()).toEqual([]);
    },
  );

  it("在標記工作區的頁籤上重新整理: a page told apart by params is just opened again", async () => {
    openAt("/dashboard/dashboard");
    await tabNames();
    await visit(itemUrl(2));
    await screen.findByRole("heading", { name: "T-1 item 2" });

    reloadAt(itemUrl(2));

    expect(await screen.findByRole("heading", { name: "T-1 item 2" })).toBeInTheDocument();
    expect(freshUrls()).toEqual([itemUrl(2)]);
    expect(await tabNames()).toHaveLength(2);
  });

  it("is not on that tab when the reload was on another one", async () => {
    const user = userEvent.setup();
    openAt("/dashboard/dashboard");
    await tabNames();
    await visit(itemUrl(2));
    await user.click(screen.getByRole("tab", { name: "儀表板" }));
    await screen.findByRole("heading", { name: "page dashboard" });

    reloadAt("/dashboard/dashboard");
    await user.click(await screen.findByRole("tab", { name: "標記 T-1" }));

    expect(await screen.findByRole("heading", { name: "T-1 item 2" })).toBeInTheDocument();
    expect(freshUrls()).toEqual([]);
  });

  it("用網址開啟已開著的標記工作區: another item by its address is just opened, with one tab", async () => {
    openAt("/dashboard/dashboard");
    await tabNames();
    await visit(itemUrl(2), "/p/a");
    await screen.findByRole("heading", { name: "page a" });

    reloadAt(itemUrl(5));

    expect(await screen.findByRole("heading", { name: "T-1 item 5" })).toBeInTheDocument();
    expect(freshUrls()).toEqual([itemUrl(5)]);
    expect(await tabNames()).toEqual(["儀表板", "標記 T-1", "任務列表"]);
  });
});
