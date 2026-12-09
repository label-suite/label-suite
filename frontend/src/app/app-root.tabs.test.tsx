/**
 * Clearing the workspace tabs when the session ends (workspace-tabs task 5.1;
 * design D10; specs workspace-tabs 「登出後下一位從空白開始」「登入狀態失效後頁籤
 * 清空」, component layer). The real createAppRouter() tree; MSW answers the
 * session and counts the requests; nothing of this project is mocked.
 */
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { SessionUserData } from "@/api/generated/label-suite.schemas";
import {
  WORKSPACE_TABS_STORAGE_KEY,
  clearWorkspaceTabs,
  getWorkspaceTabsSnapshot,
} from "@/features/app-shell";
import { healthOkHandler } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import {
  CURRENT_SESSION_URL,
  SAMPLE_ADMIN,
  SPEC_MEMBER,
  accountErrorResponse,
  authOptionsHandler,
  sessionBody,
} from "@/test/session-fixtures";

import { App } from "./app";
import { createQueryClient } from "./query-client";
import { createAppRouter, type AppRouter } from "./router";

const LANDING = "/dashboard/dashboard";

let router: AppRouter | undefined;
/** The account the session endpoint answers with; null answers 401. */
let account: SessionUserData | null = SPEC_MEMBER;
/** How many session queries the backend answered. */
let answered = 0;

function openAt(path: string): AppRouter {
  window.history.replaceState(null, "", path);
  router = createAppRouter();
  render(<App router={router} queryClient={createQueryClient()} />);
  return router;
}

async function tabNames(): Promise<string[]> {
  const list = await screen.findByRole("tablist", { name: "工作頁籤" });
  return within(list)
    .getAllByRole("tab")
    .map((tab) => tab.getAttribute("title") ?? "");
}

/** A stored copy of the given owner holding one task-detail tab named 新聞情緒標記 and one closed entry. */
function storeForeignTabs(ownerId: string): void {
  const display = {
    kind: "taskDetail",
    title: {
      chipKey: "workspaceTabs.chip.detail",
      chipValues: {},
      chipTone: "neutral",
      kindNameKey: "workspaceTabs.kindName.taskDetail",
    },
    iconNavKey: "taskManagement",
    identity: "viewState",
    reportsUnsaved: false,
  };
  const taskName = { zh: "新聞情緒標記", en: "News Sentiment" };
  window.sessionStorage.setItem(
    WORKSPACE_TABS_STORAGE_KEY,
    JSON.stringify({
      version: 1,
      ownerId,
      tabs: [
        {
          id: "old",
          url: "/tasks/T-1/detail",
          display,
          taskName,
          taskId: "T-1",
          lastActiveAt: 1,
          unsaved: false,
          scrollY: 0,
        },
      ],
      activeId: "old",
      recentlyClosed: [{ url: "/tasks/T-2/detail", display, taskName, taskId: "T-2" }],
    }),
  );
}

beforeEach(() => {
  account = SPEC_MEMBER;
  answered = 0;
  window.sessionStorage.clear();
  clearWorkspaceTabs();
  server.use(
    authOptionsHandler(),
    healthOkHandler(),
    http.get(CURRENT_SESSION_URL, () => {
      answered += 1;
      return account === null
        ? accountErrorResponse("AUTH_REQUIRED", 401)
        : HttpResponse.json(sessionBody(account));
    }),
    http.delete(CURRENT_SESSION_URL, () => {
      account = null;
      return new HttpResponse(null, { status: 204 });
    }),
  );
});

afterEach(() => {
  router?.dispose();
  router = undefined;
  clearWorkspaceTabs();
  window.history.replaceState(null, "", "/");
});

describe("clearing the tabs when the session ends (design D10)", () => {
  it("clears the tabs, the recently closed list and the stored copy after signing out", async () => {
    const user = userEvent.setup();
    openAt(LANDING);
    expect(await tabNames()).toEqual(["儀表板"]);
    await user.click(screen.getByRole("button", { name: "關閉 儀表板" }));
    expect(getWorkspaceTabsSnapshot().state.recentlyClosed).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "登出" }));

    await screen.findByLabelText("電子郵件");
    expect(getWorkspaceTabsSnapshot().state).toEqual({
      tabs: [],
      activeId: null,
      recentlyClosed: [],
      blockedIds: [],
      freshIds: [],
    });
    expect(window.sessionStorage.getItem(WORKSPACE_TABS_STORAGE_KEY)).toBeNull();
  });

  it("clears them when a later check answers signed out (401)", async () => {
    const current = openAt(LANDING);
    await tabNames();

    account = null;
    await act(async () => {
      await current.navigate("/task-management/task-list");
    });

    await screen.findByLabelText("電子郵件");
    expect(getWorkspaceTabsSnapshot().state.tabs).toEqual([]);
    expect(window.sessionStorage.getItem(WORKSPACE_TABS_STORAGE_KEY)).toBeNull();
  });

  it("clears them when the session is already gone on a reload", async () => {
    storeForeignTabs(SPEC_MEMBER.id);
    account = null;

    openAt(LANDING);

    await screen.findByLabelText("電子郵件");
    expect(window.sessionStorage.getItem(WORKSPACE_TABS_STORAGE_KEY)).toBeNull();
    expect(getWorkspaceTabsSnapshot().state.tabs).toEqual([]);
  });

  it("never shows another owner's tabs: the next person starts with the dashboard only", async () => {
    const user = userEvent.setup();
    storeForeignTabs(SAMPLE_ADMIN.id);

    openAt(LANDING);

    expect(await tabNames()).toEqual(["儀表板"]);
    expect(screen.queryByText(/新聞情緒標記/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "已開啟 1 頁" }));
    expect(await screen.findByRole("button", { name: "重開剛關閉的" })).toBeDisabled();
    expect(window.sessionStorage.getItem(WORKSPACE_TABS_STORAGE_KEY)).not.toContain(
      SAMPLE_ADMIN.id,
    );
  });

  it("sends no extra session request from AppRoot on a developer page", async () => {
    openAt("/dev/health");

    await screen.findByRole("heading", { level: 1, name: "系統健康檢查" });
    await waitFor(() => {
      expect(answered).toBe(0);
    });
  });
});
