/**
 * The task detail page through the real router and shell (task-detail-overview
 * task 4.5; spec task-detail 「任務詳情是一種以完整檢視狀態去重的工作頁籤」,
 * 「切換分頁在頁內進行並重新檢查權限」). MSW answers `getTask`.
 */
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import {
  TASK_ID,
  TASK_NAME,
  taskBody,
  taskData,
  taskUrl,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import {
  overviewError,
  overviewHandler,
} from "@/features/task-management/task-detail/overview/overview-fixtures.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import { SESSION_REFRESH_URL, sessionCreatedResponse } from "@/test/session-fixtures";

import {
  DETAIL_URL,
  activeTabName,
  answerTask,
  currentRouter,
  currentUrl,
  openAt,
} from "./task-detail-page.test-helper";

describe("the task detail page", () => {
  it("draws the task with its overview, and names the tab 詳情 and the task", async () => {
    answerTask(taskData());

    openAt(DETAIL_URL);

    expect(await screen.findByRole("heading", { level: 1, name: TASK_NAME })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "概覽" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "概覽" })).toBeInTheDocument();
    await waitFor(() => {
      expect(activeTabName()).toBe(`詳情 ${TASK_NAME}`);
    });
  });

  it("名稱讀不到時退回任務編號: the tab is named by the task id until the read answers", async () => {
    server.use(
      http.get(taskUrl(), async () => {
        await delay(150);
        return HttpResponse.json(taskBody());
      }),
    );

    openAt(DETAIL_URL);

    await waitFor(() => {
      expect(activeTabName()).toBe(`詳情 ${TASK_ID}`);
    });
    expect(screen.getByRole("status")).toHaveTextContent("載入中");
    await waitFor(() => {
      expect(activeTabName()).toBe(`詳情 ${TASK_NAME}`);
    });
  });

  it("keeps 「Label Suite — 任務詳情」 as the browser title in both languages and every state", async () => {
    answerTask(taskData());
    openAt(DETAIL_URL);
    await screen.findByRole("heading", { level: 1, name: TASK_NAME });

    expect(document.title).toBe("Label Suite — 任務詳情");
    await act(() => changeInterfaceLanguage("en"));
    await waitFor(() => {
      expect(document.title).toBe("Label Suite — Task Detail");
    });
  });

  it("切換分頁不換頁: switching tabs pushes tab=work-log and reads the task once more", async () => {
    const user = userEvent.setup();
    const requests = answerTask(taskData());
    openAt(DETAIL_URL);
    await screen.findByRole("heading", { level: 1, name: TASK_NAME });
    expect(requests()).toBe(1);

    await user.click(screen.getByRole("tab", { name: "工時紀錄" }));

    expect(currentUrl()).toBe(`${DETAIL_URL}&tab=work-log`);
    expect(screen.getByRole("tabpanel", { name: "工時紀錄" })).toHaveTextContent(
      "這個分頁尚未開放，其他分頁可以照常使用。",
    );
    await waitFor(() => {
      expect(requests()).toBe(2);
    });
    expect(screen.getByRole("heading", { level: 1, name: TASK_NAME })).toBeInTheDocument();
  });

  it("切分頁可以用上一頁回去: Back returns to the overview of the same task", async () => {
    const user = userEvent.setup();
    answerTask(taskData());
    openAt(DETAIL_URL);
    await screen.findByRole("heading", { level: 1, name: TASK_NAME });
    await user.click(screen.getByRole("tab", { name: "工時紀錄" }));

    await act(() => currentRouter().navigate(-1));

    await waitFor(() => {
      expect(currentUrl()).toBe(DETAIL_URL);
    });
    expect(screen.getByRole("tab", { name: "概覽" })).toHaveAttribute("aria-selected", "true");
  });

  it("an overview refused with a 401 while the sign-in is good stops at Retry, and nothing is read by itself", async () => {
    // Signed in, the browser has the session's cookie; the HTTP boundary goes by it.
    const cookie = vi.spyOn(document, "cookie", "get").mockReturnValue("__Host-ls_csrf=session-1");
    onTestFinished(() => {
      cookie.mockRestore();
    });
    const user = userEvent.setup();
    let overviewReads = 0;
    const taskReads = answerTask(taskData());
    server.use(
      http.post(SESSION_REFRESH_URL, () => sessionCreatedResponse()),
      http.get(`${taskUrl()}/task-overview`, () => {
        overviewReads += 1;
        return overviewError(401, "AUTH_REQUIRED");
      }),
    );
    openAt(DETAIL_URL);

    expect(await screen.findByText("這個分頁載入失敗")).toBeInTheDocument();
    const before = [taskReads(), overviewReads];
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
    expect([taskReads(), overviewReads]).toEqual(before);
    expect(screen.getByRole("heading", { level: 1, name: TASK_NAME })).toBeInTheDocument();

    server.use(overviewHandler().handler);
    await user.click(screen.getByRole("button", { name: "重試" }));
    await waitFor(() => {
      expect(screen.queryByText("這個分頁載入失敗")).toBeNull();
    });
  });

  it("does not read again when the window regains focus", async () => {
    const requests = answerTask(taskData());
    openAt(DETAIL_URL);
    await screen.findByRole("heading", { level: 1, name: TASK_NAME });

    act(() => {
      window.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(requests()).toBe(1);
  });

  it("審核員直連成員管理被導回概覽: replaces the URL and shows the notice", async () => {
    answerTask(taskData({ roles: ["reviewer"] }));

    openAt(`${DETAIL_URL}&tab=member-management&mm_page=2`);

    expect(await screen.findByText("審核員無權限檢視成員管理，已導回概覽。")).toBeInTheDocument();
    await waitFor(() => {
      expect(currentUrl()).toBe(DETAIL_URL);
    });
    expect(screen.getByRole("tab", { name: "概覽" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("tab", { name: "成員管理" })).toBeNull();
  });
});
