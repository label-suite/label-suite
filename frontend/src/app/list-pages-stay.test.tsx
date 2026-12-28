/**
 * The list pages in the real router, guards and shell while their conditions
 * change (list-page-stays-mounted specs): the page is not drawn anew, so the
 * search box is the same element with every letter and the focus, and the old
 * rows stay until the answer for the last conditions is there. MSW only
 * drives the screens; the typing pauses between two letters for longer than
 * the search waits, and goes on only once the address has changed.
 */
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { clearWorkspaceTabs, dismissToast } from "@/features/app-shell";
import {
  TASK_ID,
  itemData,
  itemsBody,
  itemsHandler,
  taskBody,
  taskData,
  taskHandler,
  taskOption,
  tasksPageHandler,
} from "@/features/annotation/annotation-list/annotation-fixtures.test-helper";
import {
  envelope,
  leaderRow,
  memberRow,
  memberUrl,
  overviewData,
} from "@/features/task-management/task-detail/members/member-fixtures.test-helper";
import { overviewHandler } from "@/features/task-management/task-detail/overview/overview-fixtures.test-helper";
import {
  detailHandler,
  settingsData,
  settingsOptionsHandler,
} from "@/features/task-management/task-detail/settings/settings-fixtures.test-helper";
import {
  OTHER_TASK_ID,
  TASK_ID as DETAIL_TASK_ID,
  TASK_NAME,
  getTaskHandler,
  taskData as detailData,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import {
  accessHandler,
  catalogHandler,
  listHandler,
  pageBody,
  taskItem,
} from "@/features/task-management/task-list/task-list-fixtures.test-helper";
import { clearListFocus } from "@/lib/list-focus";
import {
  ANNOTATION_LIST_PATH,
  TASK_LIST_HREF,
  USER_MANAGEMENT_HREF,
  taskDetailHref,
} from "@/lib/route-paths";
import { forgetShownTasks } from "@/pages/task-management-task-detail/shown-tasks";
import { server } from "@/test/msw-server";
import {
  SAMPLE_ADMIN,
  SPEC_MEMBER,
  authOptionsHandler,
  signedInHandler,
} from "@/test/session-fixtures";
import { USERS_URL, managedUser, userPageBody } from "@/test/user-fixtures";

import { App } from "./app";
import { createQueryClient } from "./query-client";
import { createAppRouter, type AppRouter } from "./router";

let router: AppRouter | undefined;
let observer: MutationObserver | undefined;

/** Opens `path` in a fresh browser tab, through the real router. */
function openAt(path: string): AppRouter {
  window.history.replaceState(null, "", path);
  router = createAppRouter();
  render(<App router={router} queryClient={createQueryClient()} />);
  return router;
}

/** The current query as parameters. */
function query(): URLSearchParams {
  return new URLSearchParams(router?.state.location.search);
}

/** Notes whether any of `texts` is in the document at any time from now on. */
function watch(...texts: string[]): () => string[] {
  const seen = new Set<string>();
  const check = () => {
    const shown = document.body.textContent;
    for (const text of texts) if (shown.includes(text)) seen.add(text);
  };
  check();
  observer = new MutationObserver(check);
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  return () => {
    check();
    return [...seen];
  };
}

/** A person at the keyboard: a short gap after every key. */
function typist() {
  return userEvent.setup({ delay: 20 });
}

/** An answer the test lets go of when it wants to. */
function held(): { wait: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

beforeEach(() => {
  server.use(signedInHandler(SPEC_MEMBER), authOptionsHandler());
});

afterEach(() => {
  observer?.disconnect();
  observer = undefined;
  cleanup();
  dismissToast();
  router?.dispose();
  router = undefined;
  document.title = "";
  window.history.replaceState(null, "", "/");
  window.sessionStorage.clear();
  clearWorkspaceTabs();
  clearListFocus();
  forgetShownTasks();
});

describe("the task list", () => {
  const NEWS = taskItem({ name: "news item review" });
  const OTHER = taskItem({ name: "sentiment" });

  /** Serves the tasks whose name holds the keyword, after `before` for that keyword. */
  function serve(before: (keyword: string) => Promise<void> | undefined = () => undefined) {
    const list = listHandler(async (request) => {
      const keyword = new URL(request.url).searchParams.get("keyword") ?? "";
      await before(keyword);
      const items = [NEWS, OTHER].filter((task) => task.name.includes(keyword));
      return HttpResponse.json(pageBody({ items }));
    });
    server.use(catalogHandler(), accessHandler(true), list);
    return list;
  }

  it("打字時頁面留著: every letter and the focus stay, over a pause and a space", async () => {
    const slow = held();
    serve((keyword) => (keyword === "" ? undefined : slow.wait));
    const user = typist();
    openAt(TASK_LIST_HREF);
    await screen.findByRole("link", { name: OTHER.name });
    const seen = watch("載入中");
    const box = screen.getByRole("searchbox");

    await user.click(box);
    await user.keyboard("news ");
    await waitFor(() => {
      expect(query().get("keyword")).toBe("news");
    });
    await user.keyboard("item");
    expect(screen.getByRole("searchbox")).toBe(box);
    expect(box).toHaveValue("news item");
    expect(box).toHaveFocus();
    // The answer is on its way: the old rows are there and say so.
    expect(screen.getByRole("link", { name: OTHER.name })).toBeVisible();
    expect(screen.getByRole("table")).toHaveAttribute("aria-busy", "true");

    await waitFor(() => {
      expect(query().get("keyword")).toBe("news item");
    });
    slow.release();
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: OTHER.name })).toBeNull();
    });
    expect(screen.getByRole("link", { name: NEWS.name })).toBeVisible();
    expect(screen.getByRole("searchbox")).toBe(box);
    expect(box).toHaveValue("news item");
    expect(box).toHaveFocus();
    expect(seen()).toEqual([]);
    expect(screen.getAllByRole("tab")).toHaveLength(1);
  });

  it("draws only the answer for the last conditions, whichever comes first", async () => {
    const first = held();
    const last = held();
    serve((keyword) => (keyword === "s" ? first.wait : keyword === "se" ? last.wait : undefined));
    const user = typist();
    openAt(TASK_LIST_HREF);
    await screen.findByRole("link", { name: NEWS.name });

    await user.type(screen.getByRole("searchbox"), "s");
    await waitFor(() => {
      expect(query().get("keyword")).toBe("s");
    });
    await user.keyboard("e");
    await waitFor(() => {
      expect(query().get("keyword")).toBe("se");
    });
    last.release();
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: NEWS.name })).toBeNull();
    });
    first.release();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    expect(screen.queryByRole("link", { name: NEWS.name })).toBeNull();
    expect(screen.getByRole("link", { name: OTHER.name })).toBeVisible();
    expect(screen.getByRole("searchbox")).toHaveValue("se");
  });

  it("用鍵盤換到最後一頁: the old rows stay until the page is there, focus on its number", async () => {
    const slow = held();
    server.use(
      catalogHandler(),
      accessHandler(true),
      listHandler(async (request) => {
        const second = new URL(request.url).searchParams.get("offset") === "20";
        if (second) await slow.wait;
        return HttpResponse.json(
          pageBody({ items: [second ? OTHER : NEWS], total: 21, offset: second ? 20 : 0 }),
        );
      }),
    );
    const user = typist();
    openAt(TASK_LIST_HREF);
    await screen.findByRole("link", { name: NEWS.name });
    const seen = watch("載入中");

    screen.getByRole("button", { name: "下一頁" }).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => {
      expect(query().get("page")).toBe("2");
    });
    expect(screen.getByRole("link", { name: NEWS.name })).toBeVisible();
    slow.release();

    expect(await screen.findByRole("link", { name: OTHER.name })).toBeVisible();
    const pages = within(screen.getByRole("navigation", { name: "分頁" }));
    expect(pages.getByRole("button", { name: "下一頁" })).toBeDisabled();
    expect(pages.getByRole("button", { name: "2" })).toHaveFocus();
    expect(seen()).toEqual([]);
  });
});

describe("the user management", () => {
  const LIN = managedUser({ id: "11111111-0000-4000-8000-000000000001", name: "Lin Mei" });
  const ALEX = managedUser({ id: "11111111-0000-4000-8000-000000000002", name: "Alex Wang" });

  beforeEach(() => {
    server.use(signedInHandler(SAMPLE_ADMIN));
  });

  it("打字時頁面留著: every letter and the focus stay, over a pause and a space", async () => {
    const slow = held();
    server.use(
      http.get(USERS_URL, async ({ request }) => {
        const q = new URL(request.url).searchParams.get("q");
        if (q === null) return HttpResponse.json(userPageBody([LIN, ALEX]));
        await slow.wait;
        return HttpResponse.json(userPageBody([LIN]));
      }),
    );
    const user = typist();
    openAt(USER_MANAGEMENT_HREF);
    await screen.findByRole("cell", { name: "Alex Wang" });
    const seen = watch("載入中");
    const box = screen.getByRole("searchbox");

    await user.click(box);
    await user.keyboard("lin ");
    await waitFor(() => {
      expect(query().get("q")).toBe("lin");
    });
    await user.keyboard("mei");
    expect(screen.getByRole("searchbox")).toBe(box);
    expect(box).toHaveValue("lin mei");
    expect(box).toHaveFocus();
    expect(screen.getByRole("cell", { name: "Alex Wang" })).toBeVisible();
    expect(screen.getByRole("table")).toHaveAttribute("aria-busy", "true");

    await waitFor(() => {
      expect(query().get("q")).toBe("lin mei");
    });
    slow.release();
    await waitFor(() => {
      expect(screen.queryByRole("cell", { name: "Alex Wang" })).toBeNull();
    });
    expect(screen.getByRole("cell", { name: "Lin Mei" })).toBeVisible();
    expect(screen.getByRole("searchbox")).toBe(box);
    expect(box).toHaveValue("lin mei");
    expect(box).toHaveFocus();
    expect(seen()).toEqual([]);
  });

  it("用鍵盤換到最後一頁: the old rows stay until the page is there, focus on its number", async () => {
    const slow = held();
    server.use(
      http.get(USERS_URL, async ({ request }) => {
        const second = new URL(request.url).searchParams.get("offset") === "20";
        if (second) await slow.wait;
        return HttpResponse.json(
          userPageBody([second ? ALEX : LIN], { total: 21, offset: second ? 20 : 0 }),
        );
      }),
    );
    const user = typist();
    openAt(USER_MANAGEMENT_HREF);
    await screen.findByRole("cell", { name: "Lin Mei" });
    const seen = watch("載入中");

    screen.getByRole("button", { name: "下一頁" }).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => {
      expect(query().get("page")).toBe("2");
    });
    const pages = within(screen.getByRole("navigation", { name: "分頁" }));
    expect(screen.getByRole("cell", { name: "Lin Mei" })).toBeVisible();
    expect(pages.getByRole("button", { name: "下一頁" })).toBeDisabled();
    expect(pages.getByRole("button", { name: "2" })).toHaveFocus();
    slow.release();

    expect(await screen.findByRole("cell", { name: "Alex Wang" })).toBeVisible();
    expect(pages.getByRole("button", { name: "2" })).toHaveFocus();
    expect(seen()).toEqual([]);
  });
});

describe("the annotation list", () => {
  /** Serves a card, and two pages of rows of which `slow` holds back the ones it names. */
  function serve(slow: { second?: Promise<void>; first?: Promise<void> }) {
    const card = taskHandler(() => HttpResponse.json(taskBody(taskData({ itemCount: 21 }))));
    server.use(
      card,
      itemsHandler(async (request) => {
        const second = new URL(request.url).searchParams.get("offset") === "20";
        await (second ? slow.second : slow.first);
        return HttpResponse.json(
          itemsBody({
            items: [itemData({ sampleId: second ? "S-LAST" : "S-FIRST" })],
            total: 21,
            offset: second ? 20 : 0,
          }),
        );
      }),
    );
    return card;
  }

  it("換頁時保留目前的列: the card is not read again, focus ends on the page number", async () => {
    const slow = held();
    const card = serve({ second: slow.wait });
    const user = typist();
    openAt(`${ANNOTATION_LIST_PATH}?task_id=${TASK_ID}&role=annotator&run_type=dry_run`);
    await screen.findByText("S-FIRST");
    const name = screen.getByRole("heading", { level: 2, name: "CANARY-任務甲" });
    const reads = card.count();
    const seen = watch("載入中");

    screen.getByRole("button", { name: "下一頁" }).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => {
      expect(query().get("page")).toBe("2");
    });
    expect(screen.getByText("S-FIRST")).toBeVisible();
    slow.release();

    expect(await screen.findByText("S-LAST")).toBeVisible();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "2" })).toHaveFocus();
    });
    expect(screen.getByRole("heading", { level: 2, name: "CANARY-任務甲" })).toBe(name);
    expect(card.count()).toBe(reads);
    expect(seen()).toEqual([]);
  });

  it("換任務時顯示載入中: picking a task starts the page anew, focus on its name", async () => {
    const slow = held();
    serve({ first: slow.wait });
    server.use(tasksPageHandler({ items: [taskOption()] }));
    const user = typist();
    openAt(`${ANNOTATION_LIST_PATH}?entry=nav`);

    await user.click(await screen.findByRole("link", { name: "進入 CANARY-任務甲（標記員）" }));
    expect(await screen.findByText("載入中")).toBeVisible();
    expect(screen.queryByText("S-FIRST")).toBeNull();
    slow.release();

    expect(await screen.findByText("S-FIRST")).toBeVisible();
    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 2, name: "CANARY-任務甲" })).toHaveFocus();
    });
    expect(screen.getAllByRole("tab")).toHaveLength(1);
  });
});

describe("the task detail", () => {
  const OTHER_NAME = "新聞情緒標記";
  const URL_A = taskDetailHref(DETAIL_TASK_ID);
  const URL_B = taskDetailHref(OTHER_TASK_ID);

  /** Answers the members of `taskId`, two pages of them; returns every invitation sent. */
  function answerMembers(taskId: string): string[] {
    const sent: string[] = [];
    const url = (path: string) => memberUrl(path).replace(DETAIL_TASK_ID, taskId);
    server.use(
      http.get(url("task-member-overview"), ({ request }) => {
        const second = new URL(request.url).searchParams.get("offset") === "20";
        const rows = second ? [memberRow({ name: "陳美" })] : [leaderRow(), memberRow()];
        return HttpResponse.json(envelope(overviewData(rows, {}, 21)));
      }),
      http.post(url("task-member-invitations"), () => {
        sent.push(taskId);
        return HttpResponse.json(envelope(memberRow()));
      }),
    );
    return sent;
  }

  /** Answers every read of task A's overview and settings. */
  function answerTaskA(): void {
    server.use(
      getTaskHandler(detailData()).handler,
      overviewHandler().handler,
      detailHandler(settingsData()).handler,
      settingsOptionsHandler().handler,
    );
  }

  it("成員清單換頁不掉邀請 Email", async () => {
    answerTaskA();
    const sent = answerMembers(DETAIL_TASK_ID);
    const user = typist();
    openAt(`${URL_A}&tab=member-management`);
    const email = await screen.findByLabelText("邀請的電子郵件", {}, { timeout: 3000 });
    await user.type(email, "a@example.com");

    screen.getByRole("button", { name: "下一頁" }).focus();
    await user.keyboard("{Enter}");

    expect(await screen.findByText("陳美")).toBeVisible();
    expect(screen.getByLabelText("邀請的電子郵件")).toBe(email);
    expect(email).toHaveValue("a@example.com");
    expect(screen.getByRole("button", { name: "2" })).toHaveFocus();
    expect(sent).toEqual([]);
  });

  it("切分頁後焦點在分頁上: the header and the row are the same elements throughout", async () => {
    answerTaskA();
    const user = typist();
    openAt(URL_A);
    const title = await screen.findByRole("heading", { level: 1, name: TASK_NAME });
    const settings = screen.getByRole("tab", { name: "設定" });

    screen.getByRole("tab", { name: "概覽" }).focus();
    await user.keyboard("{ArrowRight}");

    expect(await screen.findByRole("tablist", { name: "設定區塊" })).toBeVisible();
    expect(query().get("tab")).toBe("settings");
    expect(screen.getByRole("tab", { name: "設定" })).toBe(settings);
    expect(settings).toHaveFocus();
    expect(screen.getByRole("heading", { level: 1, name: TASK_NAME })).toBe(title);
  });

  it("同一個頁籤換成另一個任務: nothing typed travels, nothing is sent", async () => {
    answerTaskA();
    server.use(
      getTaskHandler(detailData({ id: OTHER_TASK_ID, name: OTHER_NAME }), OTHER_TASK_ID).handler,
    );
    const sent = [answerMembers(DETAIL_TASK_ID), answerMembers(OTHER_TASK_ID)];
    const user = typist();
    const current = openAt(`${URL_A}&tab=member-management`);
    await user.type(await screen.findByLabelText("邀請的電子郵件"), "a@example.com");

    await act(() => current.navigate(`${URL_B}&tab=member-management`));

    await screen.findByRole("heading", { level: 1, name: OTHER_NAME });
    expect(await screen.findByLabelText("邀請的電子郵件")).toHaveValue("");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.queryByRole("heading", { name: TASK_NAME })).toBeNull();
    expect(sent).toEqual([[], []]);
  });

  it("找不到之後按上一頁重新讀取", async () => {
    answerTaskA();
    const current = openAt(URL_A);
    await screen.findByRole("heading", { level: 1, name: TASK_NAME });

    server.use(getTaskHandler("NOT_FOUND").handler);
    await userEvent.click(screen.getByRole("tab", { name: "工時紀錄" }));
    await screen.findByRole("heading", { name: "找不到任務" });

    answerTaskA();
    await act(() => current.navigate(-1));

    expect(await screen.findByRole("heading", { level: 1, name: TASK_NAME })).toBeVisible();
    expect(screen.getByRole("tab", { name: "概覽" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("heading", { name: "找不到任務" })).toBeNull();
  });

  it("任務詳情的離開確認開著時按上一頁: the edit is there on return, the tab was not closed", async () => {
    answerTaskA();
    const user = typist();
    const current = openAt(URL_A);
    await user.click(await screen.findByRole("tab", { name: "設定" }));
    await user.click(await screen.findByRole("button", { name: "編輯基本資料" }));
    const field = screen.getByLabelText(/任務名稱/);
    await user.clear(field);
    await user.type(field, "改過");
    await user.click(screen.getByRole("button", { name: `關閉 詳情 ${TASK_NAME}` }));
    await screen.findByRole("alertdialog", { name: "放棄未儲存的變更？" });

    await act(() => current.navigate(-1));

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(screen.getByRole("tab", { name: "概覽" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: `關閉 詳情 ${TASK_NAME}` })).toBeVisible();
    await act(() => current.navigate(`${URL_A}&tab=settings`));
    expect(await screen.findByLabelText(/任務名稱/)).toHaveValue("改過");
  });
});
