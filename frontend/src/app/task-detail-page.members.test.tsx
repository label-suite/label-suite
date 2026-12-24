/**
 * Member management through the real router, guards and signed-in shell
 * (task-members-settings task 5.7; spec task-members 「成員管理的載入中、載入失敗
 * 與沒有未儲存變更」「成員清單的頁碼記在網址的 mm_page 與 mm_limit」). MSW only
 * drives the screen states; whether an action is allowed is the backend's.
 */
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { getWorkspaceTabsSnapshot } from "@/features/app-shell";
import {
  envelope,
  leaderRow,
  memberError,
  memberRow,
  memberUrl,
  overviewData,
} from "@/features/task-management/task-detail/members/member-fixtures.test-helper";
import {
  TASK_NAME,
  taskData,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import { server } from "@/test/msw-server";
import { SESSION_REFRESH_URL, sessionCreatedResponse } from "@/test/session-fixtures";

import { DETAIL_URL, answerTask, currentUrl, openAt } from "./task-detail-page.test-helper";

const MEMBERS_URL = `${DETAIL_URL}&tab=member-management`;
const DETAIL_TAB = `詳情 ${TASK_NAME}`;
const THREE = [leaderRow(), memberRow({ name: "林小華" }), memberRow({ name: "陳大文" })];

/** Answers the overview in turn (the last answer repeats) and returns the request count. */
function answerOverview(...answers: (Response | ReturnType<typeof overviewData>)[]): () => number {
  let count = 0;
  server.use(
    http.get(memberUrl("task-member-overview"), () => {
      const answer = answers[Math.min(count, answers.length - 1)];
      count += 1;
      if (answer === undefined) return HttpResponse.json(envelope(overviewData()));
      return answer instanceof Response ? answer.clone() : HttpResponse.json(envelope(answer));
    }),
  );
  return () => count;
}

function detailTab() {
  return getWorkspaceTabsSnapshot().state.tabs.find((tab) => tab.display.kind === "taskDetail");
}

beforeEach(() => {
  answerTask(taskData());
});

describe("member management in the shell", () => {
  it("shows the tab's load error under the header and tabs, and Retry reads it again", async () => {
    const user = userEvent.setup();
    answerOverview(memberError(500, "INTERNAL_ERROR"), overviewData(THREE));
    openAt(MEMBERS_URL);

    expect(await screen.findByText("這個分頁載入失敗", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: TASK_NAME })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "成員管理" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "重試" }));

    expect(await screen.findByRole("heading", { level: 2, name: "審核指派" })).toBeInTheDocument();
    expect(screen.getByText("林小華")).toBeInTheDocument();
  });

  it("replaces the content with the no-permission panel when the read is refused", async () => {
    answerOverview(memberError(403, "PERMISSION_DENIED"));
    answerTask([taskData(), "PERMISSION_DENIED"]);
    openAt(MEMBERS_URL);

    expect(
      await screen.findByRole("heading", { level: 2, name: "無權限檢視此任務" }, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "重試" })).toBeNull();
  });

  it("a 401 while the sign-in is good stops at the tab's Retry, and nothing is read by itself", async () => {
    // Signed in, the browser has the session's cookie; the HTTP boundary goes by it.
    const cookie = vi.spyOn(document, "cookie", "get").mockReturnValue("__Host-ls_csrf=session-1");
    onTestFinished(() => {
      cookie.mockRestore();
    });
    const user = userEvent.setup();
    server.use(http.post(SESSION_REFRESH_URL, () => sessionCreatedResponse()));
    const taskReads = answerTask(taskData());
    const reads = answerOverview(memberError(401, "AUTH_REQUIRED"));
    openAt(MEMBERS_URL);

    expect(await screen.findByText("這個分頁載入失敗", {}, { timeout: 3000 })).toBeInTheDocument();
    const before = [taskReads(), reads()];
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
    expect([taskReads(), reads()]).toEqual(before);
    expect(screen.getByRole("heading", { level: 1, name: TASK_NAME })).toBeInTheDocument();

    answerOverview(overviewData(THREE));
    await user.click(screen.getByRole("button", { name: "重試" }));
    expect(await screen.findByText("林小華")).toBeInTheDocument();
  });

  it("asks nothing on leaving or closing after typing a search and an invitation", async () => {
    const user = userEvent.setup();
    answerOverview(overviewData(THREE));
    server.use(
      http.get(memberUrl("task-member-search"), () => HttpResponse.json(envelope({ items: [] }))),
    );
    openAt(MEMBERS_URL);
    await user.type(
      await screen.findByRole("searchbox", { name: "搜尋平台成員" }, { timeout: 3000 }),
      "小明",
    );
    await user.type(screen.getByLabelText("邀請的電子郵件"), "a@example.com");
    expect(currentUrl()).toBe(MEMBERS_URL);

    await user.click(screen.getByRole("tab", { name: "概覽" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() => {
      expect(currentUrl()).toBe(DETAIL_URL);
    });
    expect(detailTab()?.unsaved).toBe(false);

    await user.click(screen.getByRole("button", { name: `關閉 ${DETAIL_TAB}` }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() => {
      expect(detailTab()).toBeUndefined();
    });
  });

  it("falls back to the first page from mm_page=9 without a history entry", async () => {
    answerOverview(overviewData(THREE));
    openAt(`${MEMBERS_URL}&mm_page=9`);

    expect(await screen.findByText("陳大文", {}, { timeout: 3000 })).toBeInTheDocument();
    await waitFor(() => {
      expect(currentUrl()).toBe(MEMBERS_URL);
    });
    expect(screen.getByText("共 3 筆 · 第 1 / 1 頁")).toBeInTheDocument();
  });
});
