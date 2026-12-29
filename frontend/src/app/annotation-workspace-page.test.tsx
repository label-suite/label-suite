/**
 * The annotation workspace on its real route (annotation-workspace-open 7.5;
 * spec 04-02; ui-design §進來, §換一筆, §離開, §開著的時候情況變了, §響應式與
 * a11y): how it is entered and left, what stays while the reader moves on, what
 * is read out and where the focus goes. The real router, guards and shell are
 * rendered; MSW only drives the screen states.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  itemsPageHandler,
  taskHandler,
  taskData,
  taskBody,
  notFound,
  itemData,
} from "@/features/annotation/annotation-list/annotation-fixtures.test-helper";
import {
  reviewSummaryDataHandler,
  unitsPageHandler,
} from "@/features/annotation/annotation-list/review/review-fixtures.test-helper";
import {
  TASK_ID,
  idOf,
  workspaceBackend,
  workspaceUrl,
  type WorkspaceBackend,
} from "@/features/annotation/annotation-workspace/workspace-fixtures.test-helper";
import { reviewBackend } from "@/features/annotation/annotation-workspace/review/review-fixtures.test-helper";
import { getWorkspaceTabsSnapshot } from "@/features/app-shell";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import {
  CURRENT_SESSION_URL,
  SPEC_MEMBER,
  accountErrorBody,
  sessionBody,
} from "@/test/session-fixtures";

import {
  DASHBOARD_PATH,
  LIST_PATH,
  currentQuery,
  currentRouter,
  currentUrl,
  openAt,
  tabNames,
} from "./annotation-list-page.test-helper";

const PLACE = LIST_PATH.replace("annotation-list", "annotation-workspace");
const LIST_URL = `${LIST_PATH}?task_id=${TASK_ID}&role=annotator&run_type=dry_run`;

/** The list's own two reads: the task as he sees it there, or not found. */
function listReads(seen = true): void {
  server.use(
    taskHandler((_request, _n, params) =>
      seen
        ? HttpResponse.json(
            taskBody(
              taskData({ actingRole: params.actingRole === "reviewer" ? "reviewer" : "annotator" }),
            ),
          )
        : notFound(),
    ),
    itemsPageHandler({ items: [itemData()] }),
  );
}

let backend: WorkspaceBackend;

/** Opens the n-th item and waits for its question and the left column. */
async function open(n = 1, more = ""): Promise<void> {
  openAt(workspaceUrl(n, more));
  await screen.findByText(`CANARY-題目 ${String(n)}`);
  await screen.findByTestId("ws-sample-list");
}

const button = (name: string) => screen.getByRole("button", { name });
const next = () => userEvent.click(button("下一筆"));
const crumbs = () => screen.getByTestId("entry-breadcrumb");
const guide = () => screen.queryByTestId("ws-guideline-panel");
/** What the page's status line says now. */
const spoken = () => screen.getByTestId("ws-status").textContent;

async function elsewhereAndBack(): Promise<void> {
  const here = currentUrl();
  await act(() => currentRouter().navigate(DASHBOARD_PATH));
  await waitFor(() => {
    expect(screen.queryByTestId("ws-root")).toBeNull();
  });
  await userEvent.click(await screen.findByRole("tab", { name: "標記 CANARY-任務甲" }));
  await waitFor(() => {
    expect(currentUrl()).toBe(here);
  });
}

beforeEach(() => {
  backend = workspaceBackend(10);
  server.use(...backend.handlers);
  listReads();
});

describe("打開", () => {
  it("shows the breadcrumb, his own list, the question and the guidelines, and one tab for the task", async () => {
    backend.submitted = new Set([1, 2, 3]);
    await open(2);

    expect(
      within(crumbs())
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["標記作業", "CANARY-任務甲（試標）", "樣本 2 / 10"]);
    expect(within(crumbs()).getByRole("link", { name: "標記作業" })).toHaveAttribute(
      "href",
      DASHBOARD_PATH,
    );
    expect(within(crumbs()).getByText("樣本 2 / 10")).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("navigation", { name: "標記清單" })).toBeVisible();
    expect(screen.getByRole("complementary", { name: "說明與檔案" })).toBeVisible();
    expect(screen.getByText("3 / 10 已送出")).toBeVisible();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "標記作業 - CANARY-任務甲（試標） - 樣本 2 / 10",
    );
    expect(tabNames()).toEqual(["標記 CANARY-任務甲"]);
  });

  it.each([
    ["no stage", ""],
    ["an empty stage", "&run_type="],
    ["an unknown stage", "&run_type=x"],
  ])("[04-02-S06] 標記階段缺值回退成試標: %s is the dry run", async (_what, stage) => {
    openAt(`${PLACE}?task_id=${TASK_ID}&sample_id=${idOf(1)}${stage}`);

    expect(
      await within(await screen.findByTestId("entry-breadcrumb")).findByText(/（試標）/),
    ).toBeVisible();
    expect(currentQuery().get("run_type")).toBe("dry_run");
    expect(currentQuery().get("role")).toBe("annotator");
    expect(backend.asked.every(({ url }) => !url.includes("official_run"))).toBe(true);
  });

  it("中欄沒有任務標題卡: neither the task's name nor a language switch beside the question", async () => {
    await open();

    const middle = screen.getByTestId("ws-content-scroll");
    expect(middle).toHaveTextContent("CANARY-題目 1");
    expect(middle).not.toHaveTextContent("CANARY-任務甲");
    expect(within(middle).queryByRole("button", { name: /語言|English|中文/ })).toBeNull();
  });

  it("標記工作區的瀏覽器標題: the same in every state, without a name or a place", async () => {
    const release = backend.hold(({ part }) => part === "frame");
    openAt(workspaceUrl(1));
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — 標記作業");
    });
    act(release);
    await screen.findByText("CANARY-題目 1");
    await next();
    await screen.findByText("CANARY-題目 2");
    expect(document.title).toBe("Label Suite — 標記作業");

    backend.access = "notFound";
    await next();
    await screen.findByText("找不到這個任務");
    expect(document.title).toBe("Label Suite — 標記作業");
    await act(() => changeInterfaceLanguage("en"));
    expect(document.title).toBe("Label Suite — Annotate");
  });

  it("gives no name, no number and no question before the frame is there, and says 「載入中」", async () => {
    const release = backend.hold(({ part }) => part === "frame");
    openAt(workspaceUrl(1));

    const root = await screen.findByTestId("ws-root");
    expect(spoken()).toBe("載入中");
    expect(root.textContent).not.toMatch(/CANARY|\d|目前只能/);
    act(release);
    await screen.findByText("CANARY-題目 1");
    expect(spoken()).toBe("");
  });
});

describe("進不來就回清單", () => {
  it("goes to the task's list when the address names no item, and reads no question", async () => {
    openAt(workspaceUrl(1, "&status=pending&annotator_id=u1").replace(/&sample_id=[^&]+/, ""));

    await waitFor(() => {
      expect(currentUrl()).toBe(`${LIST_URL}&annotator_id=u1&status=pending`);
    });
    expect(tabNames()).toEqual(["標記清單"]);
    expect(backend.asked).toEqual([]);
  });

  it("goes to the list that says no task was chosen when the address names none", async () => {
    openAt(PLACE);

    expect(await screen.findByText("尚未選擇任務")).toBeVisible();
    expect(currentUrl()).toBe(LIST_PATH);
  });

  it("goes to the list when the task cannot be seen; no workspace tab is left, nor one to reopen", async () => {
    backend.access = "notFound";
    listReads(false);
    openAt(workspaceUrl(1));

    expect(await screen.findByText("找不到這個任務")).toBeVisible();
    expect(currentUrl()).toBe(LIST_URL);
    expect(tabNames()).toEqual(["標記清單"]);
    expect(getWorkspaceTabsSnapshot().state.recentlyClosed).toEqual([]);
  });

  it("審核員回到自己的清單: the role stays the reviewer's", async () => {
    // He has no unit at all.
    server.use(
      ...reviewBackend(0).handlers,
      unitsPageHandler({ items: [] }),
      reviewSummaryDataHandler(),
    );
    openAt(workspaceUrl(1).replace("role=annotator", "role=reviewer"));

    await waitFor(() => {
      expect(currentUrl()).toBe(LIST_URL.replace("annotator", "reviewer"));
    });
    expect(await screen.findByRole("button", { name: "快速審核" })).toBeVisible();
    expect(screen.queryByText("找不到這個任務")).toBeNull();
    expect(backend.asked).toEqual([]);
  });

  it("開著時退回草稿: his share is empty now, so the next move goes to the list without a tab left behind", async () => {
    await open();
    backend.share = [];

    await next();

    await waitFor(() => {
      expect(currentUrl()).toBe(LIST_URL);
    });
    expect(tabNames()).toEqual(["標記清單"]);
  });
});

describe("平台關掉標記員那一格", () => {
  it("stays here with the denied screen and one way back, and nothing of the task", async () => {
    backend.access = "denied";
    openAt(workspaceUrl(1));

    expect(await screen.findByRole("heading", { name: "無法開啟標記工作區" })).toBeVisible();
    expect(screen.getByRole("link", { name: "回儀表板" })).toHaveAttribute("href", DASHBOARD_PATH);
    expect(screen.queryByRole("button", { name: "重試" })).toBeNull();
    expect(screen.getByTestId("ws-root")).not.toHaveTextContent(/CANARY|\d/);
    expect(crumbs()).toHaveTextContent(/^標記作業$/);
    expect(within(crumbs()).queryByRole("link")).toBeNull();
    const { state } = getWorkspaceTabsSnapshot();
    expect(state.blockedIds).toEqual([state.activeId]);
  });
});

describe("換一筆時不變的", () => {
  it("[04-02-S34] 翻筆後說明還在: the guidelines stay, with their text and as far as they were scrolled", async () => {
    await open();
    const panel = guide();
    const scrolled = screen.getByTestId("ws-guideline-scroll");
    scrolled.scrollTop = 120;

    await next();
    await screen.findByText("CANARY-題目 2");

    expect(guide()).toBe(panel);
    expect(panel).toHaveTextContent(/CANARY-任務甲.*CANARY-指引/s);
    expect(screen.getByTestId("ws-guideline-scroll").scrollTop).toBe(120);
  });

  it("[04-02-S35] 翻筆不自行改變收合狀態: three moves later they are still open", async () => {
    await open();
    for (const n of [2, 3, 4]) {
      await next();
      await screen.findByText(`CANARY-題目 ${String(n)}`);
    }

    expect(guide()).toBeVisible();
    expect(button("收合說明區")).toBeVisible();
  });

  it("[04-02-S36] 手動收起後翻筆維持收起: hidden by him, they stay hidden", async () => {
    await open();
    await userEvent.click(button("收合說明區"));
    expect(guide()).toBeNull();
    expect(button("展開說明區")).toHaveFocus();

    await next();
    await screen.findByText("CANARY-題目 2");

    expect(guide()).toBeNull();
    expect(button("展開說明區")).toBeVisible();
  });

  it("keeps the phone's drawer as it is", async () => {
    await open();
    const drawer = screen.getByTestId("ws-guideline-mobile-drawer-handle");
    await userEvent.click(drawer);
    await next();
    await screen.findByText("CANARY-題目 2");

    expect(screen.getByTestId("ws-guideline-mobile-drawer-handle")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("adds no entry to the browser's history, and keeps what the page does not read", async () => {
    await open(1, "&from=mail&tag=b&tag=a");
    const entries = window.history.length;
    await next();
    await screen.findByText("CANARY-題目 2");

    expect(window.history.length).toBe(entries);
    expect(currentQuery().get("sample_id")).toBe(idOf(2));
    expect(currentQuery().get("from")).toBe("mail");
    expect(currentQuery().getAll("tag")).toEqual(["b", "a"]);
    expect(tabNames()).toHaveLength(1);
  });

  it("the key does what the button does", async () => {
    await open();

    await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");

    expect(await screen.findByText("CANARY-題目 2")).toBeVisible();
  });
});

describe("換筆的朗讀、捲動與焦點", () => {
  it("reads out the new place once its question is there, and not 「載入中」", async () => {
    await open();
    const release = backend.hold(({ part, id }) => part === "item" && id === idOf(2));
    await next();
    expect(spoken()).toBe("");
    act(release);

    await waitFor(() => {
      expect(spoken()).toBe("樣本 2 / 10");
    });
  });

  it("連續換筆只顯示最後一筆: only the last place is read out", async () => {
    await open();
    const heard: string[] = [];
    const watch = new MutationObserver(() => heard.push(spoken()));
    watch.observe(screen.getByTestId("ws-status"), {
      childList: true,
      characterData: true,
      subtree: true,
    });
    const releases = [2, 3].map((n) =>
      backend.hold(({ part, id }) => part === "item" && id === idOf(n)),
    );
    for (let time = 0; time < 3; time += 1) await next();
    await screen.findByText("CANARY-題目 4");
    await waitFor(() => {
      expect(spoken()).toBe("樣本 4 / 10");
    });
    for (const release of releases) act(release);
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    watch.disconnect();

    expect(new Set(heard)).toEqual(new Set(["樣本 4 / 10"]));
  });

  it("goes back to the top of the page with a new question, and not when it opens", async () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    await open();
    await act(() => new Promise((resolve) => setTimeout(resolve, 40)));
    scrollTo.mockClear();

    await next();
    await screen.findByText("CANARY-題目 2");

    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    scrollTo.mockRestore();
  });

  it("leaves the focus on the button, and takes none when the page opens", async () => {
    await open();
    expect(document.body).toHaveFocus();

    await next();
    await screen.findByText("CANARY-題目 2");
    expect(button("下一筆")).toHaveFocus();
  });

  it("puts the focus on the page's title when what had it is gone", async () => {
    await open(3);
    const row = screen.getByRole("link", { name: /^4 ?CANARY/ });
    backend.share = backend.share.filter((n) => n !== 4);

    await userEvent.click(row);

    await screen.findByText("CANARY-題目 1");
    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    });
    await waitFor(() => {
      expect(crumbs()).toHaveTextContent("樣本 1 / 9");
    });
  });
});

describe("一塊失敗不影響其他塊", () => {
  it("the question: the rest stays; 「重試」 brings it and the focus goes to its title", async () => {
    backend.trouble.set(idOf(2), "broken");
    await open();
    await next();

    expect(await screen.findByText("這一筆載入失敗")).toBeVisible();
    expect(screen.getByRole("navigation", { name: "標記清單" })).toHaveTextContent("10 筆");
    expect(guide()).toHaveTextContent("CANARY-任務甲");
    expect(button("下一筆")).not.toHaveAttribute("aria-disabled", "true");

    backend.trouble.clear();
    await userEvent.click(button("重試"));
    expect(await screen.findByText("CANARY-題目 2")).toBeVisible();
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "原始文本" })).toHaveFocus();
    });
    expect(currentQuery().get("sample_id")).toBe(idOf(2));
  });

  it("the question again: still a failure, and the focus stays on 「重試」", async () => {
    backend.trouble.set(idOf(1), "broken");
    openAt(workspaceUrl(1));
    await userEvent.click(await screen.findByRole("button", { name: "重試" }));

    await waitFor(() => {
      expect(backend.count("item", idOf(1))).toBe(2);
    });
    await waitFor(() => {
      expect(button("重試")).not.toHaveAttribute("aria-busy", "true");
    });
    expect(button("重試")).toHaveFocus();
  });

  it("the left column: the question stays and both buttons are off; 「重試」 leads to the current row", async () => {
    backend.trouble.set("queue", "broken");
    openAt(workspaceUrl(2));

    expect(await screen.findByText("清單載入失敗")).toBeVisible();
    expect(await screen.findByText("CANARY-題目 2")).toBeVisible();
    expect(button("上一筆")).toHaveAttribute("aria-disabled", "true");
    expect(button("下一筆")).toHaveAttribute("aria-disabled", "true");
    expect(crumbs()).toHaveTextContent("樣本 2 / 10");

    backend.trouble.clear();
    await userEvent.click(button("重試"));
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /^2 ?CANARY/ })).toHaveFocus();
    });
  });

  it("the whole page: says so with the task's code still leading to the list; 「重試」 leads to the title", async () => {
    backend.trouble.set("frame", "broken");
    openAt(workspaceUrl(1));

    expect(await screen.findByText("標記工作區載入失敗")).toBeVisible();
    expect(screen.getByText("請重試，或稍後再回到這一頁。")).toBeVisible();
    expect(within(crumbs()).getByRole("link", { name: `${TASK_ID}（試標）` })).toHaveAttribute(
      "href",
      LIST_URL,
    );
    expect(screen.queryByText(/0 筆|沒有內容/)).toBeNull();

    backend.trouble.clear();
    await userEvent.click(button("重試"));
    await screen.findByText("CANARY-題目 1");
    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    });
  });
});

describe("開著時失去角色", () => {
  it("stays in its tab and says the task was not found, with nothing of before", async () => {
    await open();
    backend.access = "notFound";

    await next();

    const title = await screen.findByRole("heading", { name: "找不到這個任務" });
    expect(title).toHaveFocus();
    const root = screen.getByTestId("ws-root");
    expect(root).not.toHaveTextContent("CANARY");
    expect(root).toHaveTextContent(TASK_ID);
    expect(
      within(root)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["回儀表板"]);
    expect(currentUrl()).toBe(workspaceUrl(1));
    expect(tabNames()).toEqual(["標記 CANARY-任務甲"]);
  });

  it("權限恢復不自己換回去: only after going to another tab and back", async () => {
    await open();
    backend.access = "notFound";
    await next();
    await screen.findByText("找不到這個任務");

    backend.access = null;
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.getByText("找不到這個任務")).toBeVisible();

    await elsewhereAndBack();
    expect(await screen.findByText("CANARY-題目 1")).toBeVisible();
    await waitFor(() => {
      expect(getWorkspaceTabsSnapshot().state.blockedIds).toEqual([]);
    });
  });

  it("stays here too when it is found out on coming back to the tab", async () => {
    await open(2);
    backend.access = "notFound";

    await elsewhereAndBack();

    expect(await screen.findByText("找不到這個任務")).toBeVisible();
    expect(currentUrl()).toBe(workspaceUrl(2));
    expect(screen.getByTestId("ws-root")).not.toHaveTextContent("CANARY");
  });
});

describe("登入在平台上結束", () => {
  // Signed in, the browser has the session's cookie; the HTTP boundary goes by it.
  beforeEach(() => {
    vi.spyOn(document, "cookie", "get").mockReturnValue("__Host-ls_csrf=session-1");
    return () => {
      vi.restoreAllMocks();
    };
  });

  /** Answers the session as good until the workspace has asked for `part`, and as ended after. */
  function endsAfter(part: "frame" | "queue" | "item"): void {
    server.use(
      http.get(CURRENT_SESSION_URL, () =>
        backend.asked.some((asked) => asked.part === part)
          ? HttpResponse.json(accountErrorBody("AUTH_REQUIRED"), { status: 401 })
          : HttpResponse.json(sessionBody(SPEC_MEMBER)),
      ),
    );
  }

  it.each(["frame", "queue", "item"] as const)(
    "a 401 of the %s leads to the sign-in page, and never to a page that loads for ever",
    async (part) => {
      endsAfter(part);
      backend.trouble.set(part, "signedOut");
      openAt(workspaceUrl(1));

      expect(await screen.findByRole("region", { name: "登入" })).toBeVisible();
      expect(currentRouter().state.location.pathname).toBe("/account/login");
      expect(document.body.textContent).not.toContain("CANARY");
    },
  );

  it("pressing 「下一筆」 after it was ended leads there, too", async () => {
    let ended = false;
    server.use(
      http.get(CURRENT_SESSION_URL, () =>
        ended
          ? HttpResponse.json(accountErrorBody("AUTH_REQUIRED"), { status: 401 })
          : HttpResponse.json(sessionBody(SPEC_MEMBER)),
      ),
    );
    await open();
    ended = true;
    backend.access = "signedOut";

    await next();

    expect(await screen.findByRole("region", { name: "登入" })).toBeVisible();
    expect(currentRouter().state.location.pathname).toBe("/account/login");
  });

  it("a 401 while the sign-in is still good is a failure with 「重試」, not an endless wait", async () => {
    backend.trouble.set(idOf(1), "signedOut");
    openAt(workspaceUrl(1));

    expect(await screen.findByText("這一筆載入失敗")).toBeVisible();
    backend.trouble.clear();
    await userEvent.click(button("重試"));
    expect(await screen.findByText("CANARY-題目 1")).toBeVisible();
  });
});

describe("離開", () => {
  it("the breadcrumb's second level goes to the list he came from, with its view and identities", async () => {
    await open(2, "&annotator_id=u1&status=pending&limit=50&page=2");
    await next();
    await screen.findByText("CANARY-題目 3");

    expect(within(crumbs()).getByRole("link", { name: "CANARY-任務甲（試標）" })).toHaveAttribute(
      "href",
      `${LIST_URL}&annotator_id=u1&status=pending&limit=50&page=2`,
    );
  });

  it("lets go of what was read once the tab is closed", async () => {
    await open();
    await act(() => currentRouter().navigate(DASHBOARD_PATH));
    const asked = backend.count("frame");
    await userEvent.click(await screen.findByRole("button", { name: /關閉.*CANARY-任務甲/ }));

    const release = backend.hold(({ part }) => part === "frame");
    await act(() => currentRouter().navigate(workspaceUrl(1)));
    await waitFor(() => {
      expect(backend.count("frame")).toBe(asked + 1);
    });
    expect(screen.getByTestId("ws-root")).not.toHaveTextContent("CANARY");
    act(release);
    expect(await screen.findByText("CANARY-題目 1")).toBeVisible();
  });
});
