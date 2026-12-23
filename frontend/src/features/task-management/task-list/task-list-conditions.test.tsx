/**
 * What changing the task list's conditions leaves behind while the page stays
 * on screen (list-page-stays-mounted specs/task-list).
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it } from "vitest";

import { server } from "@/test/msw-server";
import { CURRENT_SESSION_URL, sessionBody } from "@/test/session-fixtures";

import { LIST_PATH, renderTaskList } from "./render-task-list.test-helper";
import {
  CATALOG_URL,
  CATALOG_ZH,
  accessHandler,
  catalogBody,
  catalogHandler,
  listHandler,
  pageBody,
  taskErrorResponse,
  taskItem,
  viewDenied,
} from "./task-list-fixtures.test-helper";

const ALL = [taskItem({ name: "情緒分類" }), taskItem({ name: "新聞實體標註" })];

/** Serves every task without a condition, the first for the keyword 情緒, none for another. */
function serveByKeyword(): void {
  server.use(
    catalogHandler(),
    accessHandler(true),
    listHandler((request) => {
      const keyword = new URL(request.url).searchParams.get("keyword");
      const items = keyword === null ? ALL : ALL.filter((task) => task.name.includes(keyword));
      return HttpResponse.json(pageBody({ items }));
    }),
  );
}

describe("清除篩選後的焦點", () => {
  it("goes to the table from the toolbar's button, which goes away", async () => {
    serveByKeyword();
    const user = userEvent.setup();
    const view = renderTaskList({ url: `${LIST_PATH}?keyword=情緒&status=draft` });
    await screen.findByText("情緒分類");

    screen.getByRole("button", { name: "清除篩選" }).focus();
    await user.keyboard("{Enter}");

    expect(await screen.findByText("新聞實體標註")).toBeVisible();
    expect(view.location()).toBe(LIST_PATH);
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(screen.queryByRole("button", { name: "清除篩選" })).toBeNull();
    expect(screen.getByRole("region", { name: "任務列表" })).toHaveFocus();
  });

  it("goes to the table from the empty result's button too", async () => {
    serveByKeyword();
    const user = userEvent.setup();
    renderTaskList({ url: `${LIST_PATH}?keyword=沒有` });
    const clear = await screen.findByRole("button", { name: "清除所有篩選" });

    clear.focus();
    await user.keyboard("{Enter}");

    expect(await screen.findByText("新聞實體標註")).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "清除所有篩選" })).toBeNull();
    });
    expect(screen.getByRole("region", { name: "任務列表" })).toHaveFocus();
  });
});

let observer: MutationObserver | undefined;

afterEach(() => {
  observer?.disconnect();
  observer = undefined;
});

/** Notes whether any of `texts` is in the document at any time from now on. */
function watch(...texts: string[]): () => string[] {
  const seen = new Set<string>();
  const check = () => {
    const shown = document.body.textContent;
    for (const text of texts) if (shown.includes(text)) seen.add(text);
  };
  observer = new MutationObserver(check);
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  return () => {
    check();
    return [...seen];
  };
}

/** An answer the test lets go of when it wants to. */
function held(): { wait: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

/** Answers the list by its status filter; the other reads succeed and the session is good. */
function serveByStatus(
  answer: (status: string | null, n: number) => Response | Promise<Response>,
): { asked: () => (string | null)[] } {
  const list = listHandler((request, n) =>
    answer(new URL(request.url).searchParams.get("status"), n),
  );
  server.use(
    http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody())),
    catalogHandler(),
    accessHandler(true),
    list,
  );
  return { asked: () => list.urls().map((url) => url.searchParams.get("status")) };
}

/** A page with the one task `name`. */
function listing(name: string): Response {
  return HttpResponse.json(pageBody({ items: [taskItem({ name })] }));
}

const FAILED = "任務列表載入失敗";
const NONE_YET = "尚無任務";
const NO_MATCH = "找不到符合條件的任務";

/** The skeleton stands where the rows go. */
function expectLoading(): void {
  expect(screen.getByRole("status")).toHaveTextContent("載入中");
}

function statusFilter(): HTMLElement {
  return screen.getByRole("combobox", { name: "依狀態篩選" });
}

describe("原來沒有列時換條件", () => {
  it("清除篩選時不先說尚無任務: the skeleton until the tasks are there", async () => {
    const slow = held();
    serveByStatus(async (status) => {
      if (status !== null) return HttpResponse.json(pageBody({ items: [] }));
      await slow.wait;
      return listing("情緒分類");
    });
    const user = userEvent.setup();
    renderTaskList({ url: `${LIST_PATH}?status=draft` });
    const clear = await screen.findByRole("button", { name: "清除所有篩選" });
    const seen = watch(NONE_YET);

    await user.click(clear);
    expectLoading();
    expect(screen.queryByText(NO_MATCH)).toBeNull();
    slow.release();

    expect(await screen.findByRole("link", { name: "情緒分類" })).toBeVisible();
    expect(seen()).toEqual([]);
  });

  it("沒有結果之後換關鍵字: the skeleton, not the answer for the earlier word", async () => {
    const slow = held();
    server.use(
      catalogHandler(),
      accessHandler(true),
      listHandler(async (request) => {
        if (new URL(request.url).searchParams.get("keyword") === "b") await slow.wait;
        return HttpResponse.json(pageBody({ items: [] }));
      }),
    );
    const user = userEvent.setup();
    const view = renderTaskList({ url: `${LIST_PATH}?keyword=a` });
    await screen.findByText(NO_MATCH);

    await user.clear(screen.getByRole("searchbox"));
    await user.type(screen.getByRole("searchbox"), "b");
    await waitFor(() => {
      expect(view.location()).toBe(`${LIST_PATH}?keyword=b`);
    });
    expectLoading();
    expect(screen.queryByText(NO_MATCH)).toBeNull();
    slow.release();

    expect(await screen.findByText(NO_MATCH)).toBeVisible();
  });

  it("載入失敗之後換條件: the skeleton, not the rows from before the failure", async () => {
    const slow = held();
    serveByStatus(async (status) => {
      if (status === null) return listing("最早的任務");
      if (status === "draft") return taskErrorResponse("DATABASE_UNAVAILABLE", 503);
      await slow.wait;
      return listing("已完成的任務");
    });
    const user = userEvent.setup();
    renderTaskList();
    await screen.findByRole("link", { name: "最早的任務" });
    await user.selectOptions(statusFilter(), "draft");
    await screen.findByText(FAILED);
    const seen = watch("最早的任務");

    await user.selectOptions(statusFilter(), "completed");
    await waitFor(() => {
      expectLoading();
    });
    expect(screen.queryByText(FAILED)).toBeNull();
    slow.release();

    expect(await screen.findByRole("link", { name: "已完成的任務" })).toBeVisible();
    expect(seen()).toEqual([]);
  });

  it("does so too while a Retry of the earlier conditions is still out", async () => {
    const slow = held();
    serveByStatus(async (status, n) => {
      if (status === null) return n === 1 ? taskErrorResponse("INTERNAL_ERROR", 500) : slowly();
      return slowly();
    });
    async function slowly(): Promise<Response> {
      await slow.wait;
      return listing("重試後的任務");
    }
    const user = userEvent.setup();
    renderTaskList();
    await user.click(await screen.findByRole("button", { name: "重試" }));

    await user.selectOptions(statusFilter(), "draft");
    expectLoading();
    expect(screen.queryByText(FAILED)).toBeNull();
    slow.release();
    expect(await screen.findByRole("link", { name: "重試後的任務" })).toBeVisible();
  });

  it("reads a catalog that had failed again, since the list waits for it", async () => {
    serveByStatus(() => listing("名單回來後的任務"));
    let down = true;
    server.use(
      http.get(CATALOG_URL, () =>
        down
          ? taskErrorResponse("DATABASE_UNAVAILABLE", 503)
          : HttpResponse.json(catalogBody(CATALOG_ZH)),
      ),
    );
    const user = userEvent.setup();
    renderTaskList();
    await screen.findByText(FAILED);

    down = false;
    await user.selectOptions(statusFilter(), "draft");
    expect(await screen.findByRole("link", { name: "名單回來後的任務" })).toBeVisible();
  });
});

describe("權限重查的結果只對當時的條件有效", () => {
  it("重查失敗後換條件: reads the new conditions", async () => {
    let down = true;
    serveByStatus((status) => (status === "draft" ? viewDenied() : listing("平台恢復後的任務")));
    server.use(
      http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody())),
      listHandler((request, n) => {
        if (!down) return listing("平台恢復後的任務");
        const draft = new URL(request.url).searchParams.get("status") === "draft";
        return draft && n === 1 ? viewDenied() : taskErrorResponse("DATABASE_UNAVAILABLE", 503);
      }),
    );
    const user = userEvent.setup();
    renderTaskList({ url: `${LIST_PATH}?status=draft` });
    await screen.findByText(FAILED);

    down = false;
    await user.selectOptions(statusFilter(), "completed");
    expect(await screen.findByRole("link", { name: "平台恢復後的任務" })).toBeVisible();
  });

  it("重查仍可看之後換回原來的條件: every change reads again", async () => {
    const { asked } = serveByStatus((status, n) =>
      n === 1 ? viewDenied() : listing(`任務 ${status ?? "全部"} ${String(n)}`),
    );
    const user = userEvent.setup();
    renderTaskList({ url: `${LIST_PATH}?status=draft` });
    await screen.findByRole("link", { name: "任務 draft 2" });

    await user.selectOptions(statusFilter(), "completed");
    await screen.findByRole("link", { name: "任務 completed 3" });
    await user.selectOptions(statusFilter(), "draft");
    expect(await screen.findByRole("link", { name: "任務 draft 4" })).toBeVisible();

    await user.selectOptions(statusFilter(), "completed");
    expect(await screen.findByRole("link", { name: "任務 completed 5" })).toBeVisible();
    expect(asked()).toEqual(["draft", "draft", "completed", "draft", "completed"]);
  });

  it("rechecks at the new conditions while the catalog still holds its refusal", async () => {
    let closed = false;
    serveByStatus(() => (closed ? viewDenied() : listing("還看得到")));
    // The catalog was read once, so its later refusal stays beside the old names.
    server.use(
      http.get(CATALOG_URL, () =>
        closed ? viewDenied() : HttpResponse.json(catalogBody(CATALOG_ZH)),
      ),
    );
    const user = userEvent.setup();
    const first = renderTaskList();
    await screen.findByRole("link", { name: "還看得到" });
    first.unmount();

    // The first recheck gets no answer from the platform.
    closed = true;
    let down = true;
    server.use(
      http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody())),
      listHandler(() => (down ? taskErrorResponse("DATABASE_UNAVAILABLE", 503) : viewDenied())),
    );
    renderTaskList({ client: first.client });
    await screen.findByText(FAILED);

    down = false;
    await user.selectOptions(statusFilter(), "completed");
    expect(await screen.findByText("access denied")).toBeVisible();
  });

  it("shows no permission when the new conditions are refused as well", async () => {
    let closed = false;
    serveByStatus((_status, n) => (n === 1 || closed ? viewDenied() : listing("還看得到")));
    const user = userEvent.setup();
    renderTaskList({ url: `${LIST_PATH}?status=draft` });
    await screen.findByRole("link", { name: "還看得到" });

    closed = true;
    await user.selectOptions(statusFilter(), "completed");
    expect(await screen.findByText("access denied")).toBeVisible();
  });
});

describe("切回之後讀取失敗再改篩選", () => {
  it("never shows the blocked screen for conditions that are still being read", async () => {
    let blocked = true;
    const slow = held();
    serveByStatus(async (status) => {
      if (status === null) return taskErrorResponse("DATABASE_UNAVAILABLE", 503);
      await slow.wait;
      return listing("權限恢復後的任務");
    });
    const user = userEvent.setup();
    renderTaskList({ blocked: () => blocked });
    await screen.findByText(FAILED);
    // The error is a final result: the page has lifted the tab's mark.
    blocked = false;
    const seen = watch("access denied");

    await user.selectOptions(statusFilter(), "draft");
    await waitFor(() => {
      expectLoading();
    });
    slow.release();

    expect(await screen.findByRole("link", { name: "權限恢復後的任務" })).toBeVisible();
    expect(seen()).toEqual([]);
  });
});
