/**
 * The annotation list page for one task (annotation-list-shell 8.4; spec 04-01
 * §任務資訊卡, §清單檢視狀態往返工作區, §空的與找不到; ui-design §畫面狀態):
 * what the card and the list read, how a failed or refused read is shown, and
 * what the workspace tab does then. The real router, guards and shell are
 * rendered; MSW only drives the screen states.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getGetAnnotationTaskQueryKey } from "@/api/generated/label-suite";
import {
  OTHER_TASK_ID,
  TASK_ID,
  denied,
  errorResponse,
  itemData,
  itemsBody,
  itemsHandler,
  itemsPageHandler,
  notFound,
  taskBody,
  taskData,
  taskDataHandler,
  taskHandler,
  tasksHandler,
} from "@/features/annotation/annotation-list/annotation-fixtures.test-helper";
import {
  nextUnitBody,
  nextUnitHandler,
  unitsPageHandler,
} from "@/features/annotation/annotation-list/review/review-fixtures.test-helper";
import { getWorkspaceTabsSnapshot } from "@/features/app-shell";
import { listHrefFromWorkspace, readTaskAddress, workspaceHref } from "@/lib/annotation-address";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { endSession } from "@/lib/session-signal";
import { server } from "@/test/msw-server";
import {
  CURRENT_SESSION_URL,
  SESSION_REFRESH_URL,
  SPEC_MEMBER,
  sessionBody,
} from "@/test/session-fixtures";

import { createQueryClient } from "./query-client";
import {
  DASHBOARD_PATH,
  LIST_PATH,
  currentQuery,
  currentRouter,
  currentUrl,
  openAt,
  tabNames,
} from "./annotation-list-page.test-helper";

const TASK_URL = `${LIST_PATH}?task_id=${TASK_ID}&role=annotator&run_type=dry_run`;
const REVIEWER_URL = `${LIST_PATH}?task_id=${TASK_ID}&role=reviewer&run_type=dry_run`;

/** True when the active tab carries the blocked mark. */
function activeTabBlocked(): boolean {
  const { state } = getWorkspaceTabsSnapshot();
  return state.activeId !== null && state.blockedIds.includes(state.activeId);
}

describe("麵包屑與任務資訊卡", () => {
  it("[04-01-S15] 麵包屑只有兩層: 「標記作業」 to the dashboard, then the task and stage as the current level", async () => {
    server.use(taskDataHandler(taskData()), itemsPageHandler({ items: [itemData()] }));
    openAt(TASK_URL);

    const trail = await screen.findByRole("navigation", { name: "頁面路徑" });
    await within(trail).findByText("CANARY-任務甲（試標）");
    expect(within(trail).getByRole("link", { name: "標記作業" })).toHaveAttribute(
      "href",
      DASHBOARD_PATH,
    );
    expect(within(trail).getByText("CANARY-任務甲（試標）")).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(trail).getAllByRole("listitem")).toHaveLength(2);
  });

  it("[04-01-S216] 切換語言時任務名稱不變: the name stays and the stage word changes", async () => {
    server.use(taskDataHandler(taskData()), itemsPageHandler({ items: [itemData()] }));
    openAt(TASK_URL);
    const trail = await screen.findByRole("navigation", { name: "頁面路徑" });
    await within(trail).findByText("CANARY-任務甲（試標）");

    await act(async () => {
      await changeInterfaceLanguage("en");
    });

    expect(await within(trail).findByText("CANARY-任務甲 (Dry Run)")).toBeVisible();
    expect(screen.getByRole("heading", { level: 2, name: "CANARY-任務甲" })).toBeVisible();
  });

  it("[04-01-S25] 預設值不寫進網址: the address and every workspace link carry no empty filter", async () => {
    server.use(
      taskDataHandler(taskData()),
      itemsPageHandler({ items: [itemData({ datasetItemId: "d-1", sampleId: "S-1" })] }),
    );
    openAt(TASK_URL);

    const edit = await screen.findByRole("link", { name: "編輯 S-1" });
    for (const href of [edit.getAttribute("href") ?? "", currentUrl()]) {
      const query = new URL(href, "http://x").searchParams;
      for (const key of ["status", "q", "limit", "page", "notice"])
        expect(query.has(key)).toBe(false);
    }
    const resume = screen.getByRole("link", { name: "快速繼續" });
    expect(new URL(resume.getAttribute("href") ?? "", "http://x").searchParams.has("status")).toBe(
      false,
    );
  });

  it("從工作區返回還原: the address made from a workspace address reads the same page of the same view", async () => {
    const address = readTaskAddress(
      new URLSearchParams(
        `task_id=${TASK_ID}&role=annotator&run_type=dry_run&status=pending&q=客服&limit=50&page=2`,
      ),
    );
    if (address === null) throw new Error("the fixture names a task");
    const back = listHrefFromWorkspace(
      new URL(workspaceHref(address, "item-1"), "http://x").searchParams,
    );
    const items = itemsHandler(() =>
      HttpResponse.json(itemsBody({ items: [itemData()], total: 120, limit: 50, offset: 50 })),
    );
    server.use(taskDataHandler(taskData()), items);

    openAt(back);

    expect(await screen.findByText("共 120 筆 · 第 2 / 3 頁")).toBeVisible();
    expect(currentUrl()).toBe(back);
    const asked = items.urls().at(-1)?.searchParams;
    expect([
      asked?.get("status"),
      asked?.get("limit"),
      asked?.get("offset"),
      asked?.get("runType"),
    ]).toEqual(["pending", "50", "50", "dry_run"]);
    expect(asked?.has("q")).toBe(false);
  });

  it("換任務時不殘留: while the other task is read, the first one's name, numbers and rows are gone", async () => {
    server.use(
      taskDataHandler(taskData()),
      itemsPageHandler({ items: [itemData({ sampleId: "S-A" })] }),
    );
    openAt(TASK_URL);
    await screen.findByText("S-A");
    server.use(
      taskHandler(() => new Promise<Response>(() => undefined)),
      itemsHandler(() => new Promise<Response>(() => undefined)),
    );

    await act(() =>
      currentRouter().navigate(
        `${LIST_PATH}?task_id=${OTHER_TASK_ID}&role=annotator&run_type=dry_run`,
      ),
    );

    await waitFor(() => {
      expect(screen.queryByText("CANARY-任務甲")).toBeNull();
    });
    expect(screen.queryByText("S-A")).toBeNull();
    expect(screen.queryByText(/完成率/)).toBeNull();
  });
});

describe("換標記階段", () => {
  it("the task information of the new stage comes first, the list is late: the old stage's rows are not shown under it", async () => {
    server.use(
      taskDataHandler(taskData()),
      itemsHandler(() =>
        HttpResponse.json(itemsBody({ items: [itemData({ sampleId: "S-DRY" })] })),
      ),
    );
    openAt(TASK_URL);
    await screen.findByText("S-DRY");
    server.use(
      taskHandler(() => HttpResponse.json(taskBody(taskData({ runType: "official_run" })))),
      itemsHandler(() => new Promise<Response>(() => undefined)),
    );

    await act(() =>
      currentRouter().navigate(
        `${LIST_PATH}?task_id=${TASK_ID}&role=annotator&run_type=official_run`,
      ),
    );

    await screen.findByText(/共 10 筆資料/);
    expect(screen.queryByText("S-DRY")).toBeNull();
    expect(screen.getByText("載入中")).toBeVisible();
  });
});

describe("讀取失敗", () => {
  it("任務資訊卡讀取失敗: one failure block for the card and the list, and 「重試」 reads both", async () => {
    let n = 0;
    const task = taskHandler(() => {
      n += 1;
      return n === 1
        ? errorResponse("INTERNAL_ERROR", 500)
        : HttpResponse.json(taskBody(taskData()));
    });
    const items = itemsPageHandler({ items: [itemData({ sampleId: "S-9" })] });
    server.use(task, items);
    openAt(TASK_URL);
    const user = userEvent.setup();

    expect(await screen.findByText("標記清單載入失敗")).toBeVisible();
    expect(screen.queryByRole("table")).toBeNull();
    await user.click(screen.getByRole("button", { name: "重試" }));

    expect(await screen.findByText("S-9")).toBeVisible();
    expect(task.count()).toBe(2);
  });

  it("只有清單讀取失敗: the header and the card stay, the failure is in the list, and 「重試」 reads only the list", async () => {
    let n = 0;
    const task = taskDataHandler(taskData());
    const items = itemsHandler(() => {
      n += 1;
      return n === 1
        ? errorResponse("INTERNAL_ERROR", 500)
        : HttpResponse.json(itemsBody({ items: [itemData({ sampleId: "S-5" })] }));
    });
    server.use(task, items);
    openAt(TASK_URL);
    const user = userEvent.setup();

    expect(await screen.findByText("標記清單載入失敗")).toBeVisible();
    expect(screen.getByRole("heading", { level: 2, name: "CANARY-任務甲" })).toBeVisible();
    expect(screen.getAllByRole("columnheader")).toHaveLength(6);
    expect(screen.queryByText("目前尚無資料。")).toBeNull();
    await user.click(screen.getByRole("button", { name: "重試" }));

    expect(await screen.findByText("S-5")).toBeVisible();
    expect(task.count()).toBe(1);
  });
});

describe("看不到的任務", () => {
  it("[04-01-S14] a task that is not there says 找不到這個任務 with its code and one way back, and no retry", async () => {
    server.use(
      taskHandler(() => notFound()),
      itemsHandler(() => notFound()),
    );
    openAt(TASK_URL);

    expect(await screen.findByRole("heading", { name: "找不到這個任務" })).toBeVisible();
    expect(screen.getByText(TASK_ID)).toBeVisible();
    expect(screen.getByRole("link", { name: "回儀表板" })).toHaveAttribute("href", DASHBOARD_PATH);
    expect(screen.queryByRole("button", { name: "重試" })).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    expect(tabNames()).toContain("標記清單");
  });

  it("開著的時候失去角色: the next read says 找不到這個任務, the tab stays, and it does not come back by itself", async () => {
    let answer: "ok" | "gone" = "ok";
    server.use(
      taskHandler(() => (answer === "ok" ? HttpResponse.json(taskBody(taskData())) : notFound())),
      itemsHandler(() =>
        answer === "ok" ? HttpResponse.json(itemsBody({ items: [itemData()] })) : notFound(),
      ),
    );
    openAt(TASK_URL);
    await screen.findByRole("heading", { level: 2, name: "CANARY-任務甲" });

    answer = "gone";
    await act(() => currentRouter().navigate(DASHBOARD_PATH));
    await act(() => currentRouter().navigate(TASK_URL));

    expect(await screen.findByRole("heading", { name: "找不到這個任務" })).toBeVisible();
    expect(tabNames()).toContain("標記清單");
    expect(activeTabBlocked()).toBe(true);

    answer = "ok";
    expect(screen.getByRole("heading", { name: "找不到這個任務" })).toBeVisible();
    await act(() => currentRouter().navigate(DASHBOARD_PATH));
    await act(() => currentRouter().navigate(TASK_URL));
    expect(await screen.findByRole("heading", { level: 2, name: "CANARY-任務甲" })).toBeVisible();
    await waitFor(() => {
      expect(activeTabBlocked()).toBe(false);
    });
  });

  it("平台關掉那個角色的權限: 無法開啟標記清單 with 「回儀表板」, no retry, and the tab stays and is marked", async () => {
    server.use(
      taskHandler(() => denied()),
      itemsHandler(() => denied()),
    );
    openAt(TASK_URL);

    expect(await screen.findByRole("heading", { name: "無法開啟標記清單" })).toBeVisible();
    expect(screen.getByRole("link", { name: "回儀表板" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "重試" })).toBeNull();
    expect(tabNames()).toContain("標記清單");
    await waitFor(() => {
      expect(activeTabBlocked()).toBe(true);
    });
  });
});

describe("審核員與快速審核", () => {
  const reviewerTask = taskData({
    actingRole: "reviewer",
    itemCount: null,
    workStats: null,
    resumeDatasetItemId: null,
  });

  it("審核員打開清單: the heads, 「目前尚無資料。」 and a 「快速審核」 button that can be pressed", async () => {
    server.use(taskDataHandler(reviewerTask), unitsPageHandler({ items: [] }));
    openAt(REVIEWER_URL);

    expect(await screen.findByRole("button", { name: "快速審核" })).toBeVisible();
    expect(await screen.findAllByText("目前尚無資料。")).not.toHaveLength(0);
    expect(screen.getAllByRole("columnheader")).toHaveLength(9);
    expect(screen.queryByRole("navigation", { name: "分頁" })).toBeNull();
    expect(screen.getByText("請先選擇要審查的資料筆次，再進入審核作業頁。")).toBeVisible();
  });

  it("快速審核沒有可處理的單位: the notice replaces the empty words, focus stays, and the address says so", async () => {
    server.use(
      taskDataHandler(reviewerTask),
      unitsPageHandler({ items: [] }),
      nextUnitHandler(() => HttpResponse.json(nextUnitBody(null))),
    );
    openAt(REVIEWER_URL);
    const user = userEvent.setup();
    await screen.findAllByText("目前尚無資料。");

    await user.click(await screen.findByRole("button", { name: "快速審核" }));

    expect(await screen.findByText("這個任務沒有待你處理的審核")).toBeVisible();
    expect(screen.queryByText("目前尚無資料。")).toBeNull();
    // The address changed, so the page may have mounted again: ask for the button as it is now.
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "快速審核" })).toHaveFocus();
    });
    expect(currentQuery().get("notice")).toBe("no_actionable_review");
    expect(
      screen
        .getAllByRole("status")
        .some(
          (region) =>
            region.textContent ===
            "這個任務沒有待你處理的審核。你在這個任務的審核工作都完成了。有新的標記送出或你取得仲裁資格時，這裡會再出現。",
        ),
    ).toBe(true);
  });

  it("沒有可處理的說明記在網址上: opening the address with it shows it without taking focus", async () => {
    server.use(taskDataHandler(reviewerTask), unitsPageHandler({ items: [] }));
    openAt(`${REVIEWER_URL}&notice=no_actionable_review`);

    expect(await screen.findByText("這個任務沒有待你處理的審核")).toBeVisible();
    expect(screen.getByRole("button", { name: "快速審核" })).not.toHaveFocus();
    expect(currentQuery().get("notice")).toBe("no_actionable_review");
  });

  it("沒有可處理的說明對標記員沒有作用: the address drops it and nothing is said", async () => {
    server.use(taskDataHandler(taskData()), itemsPageHandler({ items: [itemData()] }));
    openAt(`${TASK_URL}&notice=no_actionable_review`);

    await screen.findByRole("table", { name: "標記清單" });
    await waitFor(() => {
      expect(currentQuery().has("notice")).toBe(false);
    });
    expect(screen.queryByText("這個任務沒有待你處理的審核")).toBeNull();
  });
});

describe("先送出自己的標記", () => {
  const WORDS = "先送出自己的標記，才能審核這一筆";
  const said = () =>
    screen.getAllByRole("status").filter((region) => region.textContent === WORDS).length;

  it("說明記在網址上而且只給審核員: it is there on opening, and read out once", async () => {
    server.use(
      taskDataHandler(
        taskData({
          actingRole: "reviewer",
          itemCount: null,
          workStats: null,
          resumeDatasetItemId: null,
        }),
      ),
      unitsPageHandler({ items: [] }),
    );
    openAt(`${REVIEWER_URL}&notice=own_annotation_first`);

    expect(await screen.findByTestId("list-own-annotation-first")).toHaveTextContent(WORDS);
    expect(screen.queryByText("目前尚無資料。")).toBeNull();
    expect(screen.queryByText("這個任務沒有待你處理的審核")).toBeNull();
    expect(currentQuery().get("notice")).toBe("own_annotation_first");
    await waitFor(() => {
      expect(said()).toBe(1);
    });
  });

  it.each([
    ["an annotator's address", `${TASK_URL}&notice=own_annotation_first`],
    ["a notice nobody knows", `${REVIEWER_URL}&notice=another`],
  ])("%s has none, and drops it", async (_what, url) => {
    server.use(
      taskDataHandler(taskData()),
      itemsPageHandler({ items: [itemData()] }),
      unitsPageHandler({ items: [] }),
    );
    openAt(url);

    await waitFor(() => {
      expect(currentQuery().has("notice")).toBe(false);
    });
    expect(screen.queryByText(WORDS)).toBeNull();
  });
});

describe("快速審核的朗讀", () => {
  it("reads one complete English text, with its own full stop and no Chinese mark", async () => {
    await changeInterfaceLanguage("en");
    server.use(
      taskDataHandler(
        taskData({
          actingRole: "reviewer",
          itemCount: null,
          workStats: null,
          resumeDatasetItemId: null,
        }),
      ),
      unitsPageHandler({ items: [] }),
    );
    openAt(`${REVIEWER_URL}&notice=no_actionable_review`);

    await screen.findAllByText("No reviews waiting for you in this task");
    const text = screen
      .getAllByRole("status")
      .map((region) => region.textContent)
      .find((each) => each.includes("No reviews"));
    expect(text).toBe(
      "No reviews waiting for you in this task. You've finished all review work in this task. Items will appear here when there are new submissions or when you become eligible to arbitrate.",
    );
    expect(text).not.toContain("。");
  });
});

describe("讀取跟著登入", () => {
  it("an answer that comes after the sign-in ended does not enter the cache", async () => {
    const client = createQueryClient();
    let release: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      taskHandler(async () => {
        await waiting;
        return HttpResponse.json(taskBody(taskData()));
      }),
      itemsHandler(() => new Promise<Response>(() => undefined)),
    );
    openAt(TASK_URL, client);
    await screen.findByText("載入中");

    endSession(client);
    release();
    await act(async () => {
      await waiting;
    });

    const key = getGetAnnotationTaskQueryKey(TASK_ID, "annotator", { runType: "dry_run" });
    expect(
      client.getQueriesData({ queryKey: key }).filter(([, data]) => data !== undefined),
    ).toEqual([]);
    expect(screen.queryByText("CANARY-任務甲")).toBeNull();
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

  it.each(["the card", "the list", "the tasks to pick"] as const)(
    "a 401 of %s leads to the sign-in page, and never to a page that loads for ever",
    async (part) => {
      let ended = false;
      const refused = () => {
        ended = true;
        return errorResponse("AUTH_REQUIRED", 401);
      };
      server.use(
        http.get(CURRENT_SESSION_URL, () =>
          ended ? errorResponse("AUTH_REQUIRED", 401) : HttpResponse.json(sessionBody(SPEC_MEMBER)),
        ),
        http.post(SESSION_REFRESH_URL, () => errorResponse("AUTH_REQUIRED", 401)),
        part === "the card" ? taskHandler(refused) : taskDataHandler(taskData()),
        part === "the list" ? itemsHandler(refused) : itemsPageHandler({ items: [itemData()] }),
        tasksHandler(refused),
      );
      openAt(part === "the tasks to pick" ? `${LIST_PATH}?entry=nav` : TASK_URL);

      expect(await screen.findByRole("region", { name: "登入" })).toBeVisible();
      expect(currentRouter().state.location.pathname).toBe("/account/login");
      expect(document.body.textContent).not.toContain("CANARY");
    },
  );
});
