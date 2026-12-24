/**
 * Leaving the task detail while a return to draft, a completion or a retry is
 * not finished (spec task-lifecycle 「離開前先問還沒完成的動作」; the shell's
 * rules of spec workspace-tabs). MSW answers.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { TaskOverviewData } from "@/api/generated/label-suite.schemas";
import { getWorkspaceTabsSnapshot } from "@/features/app-shell";
import {
  closureData,
  closureHandler,
  draftOverview,
  nextRoundOption,
  officialOption,
  officialOverview,
  overviewError,
  overviewHandler,
  roundData,
  sentBackCycle,
  waitingOverview,
} from "@/features/task-management/task-detail/overview/overview-fixtures.test-helper";
import { getPublishWork } from "@/features/task-management/task-detail/overview/publish-store";
import { settingsEditKey } from "@/features/task-management/task-detail/settings/settings-edit-store";
import {
  TASK_ID,
  TASK_NAME,
  taskData,
  taskUrl,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import { server } from "@/test/msw-server";
import { signedOutHandlers } from "@/test/session-fixtures";

import {
  DETAIL_URL,
  LIST_PATH,
  answerTask,
  currentRouter,
  currentUrl,
  openAt,
} from "./task-detail-page.test-helper";

const LEAVE = "放棄未儲存的變更？";
const REASON = "測試用的退回原因";
const DETAIL_TAB = `詳情 ${TASK_NAME}`;
const IAA_OPEN = { iaaComputed: { met: false } };

/** A waiting task whose computation failed, with every action but the publications open. */
const FAILED = waitingOverview({
  rounds: [roundData({ iaaStatus: "failed" })],
  publications: [officialOption(IAA_OPEN), nextRoundOption(IAA_OPEN)],
});

function detailTab() {
  return getWorkspaceTabsSnapshot().state.tabs.find((tab) => tab.display.kind === "taskDetail");
}

/** Whether the browser would ask before a reload. */
function asksBeforeUnload(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

/** Opens the page on `overview`, with a header that agrees; the first page of a run loads slowly. */
async function openOn(overview: TaskOverviewData) {
  const { status, currentRoundNo } = overview;
  answerTask(taskData({ status, currentRoundNo }));
  server.use(overviewHandler(overview).handler);
  openAt(DETAIL_URL);
  await screen.findByTestId("next-step-card", {}, { timeout: 3000 });
}

/** A person who can press what a modal dialog covers, as the keyboard and the browser can. */
function setup(): UserEvent {
  return userEvent.setup({ pointerEventsCheck: 0 });
}

const hidden = (role: "button" | "link" | "tab", name: string) =>
  screen.getByRole(role, { name, hidden: true });
const reasonField = () => screen.findByRole("textbox", { name: "退回原因（選填）" });
const confirmButton = () =>
  within(screen.getByRole("dialog", { name: "退回草稿？" })).getByRole("button", {
    name: "退回草稿",
  });

async function openDialog(user: UserEvent) {
  await openOn(FAILED);
  await user.click(screen.getByRole("button", { name: "退回草稿" }));
  await reasonField();
}

async function typeReason(user: UserEvent) {
  await openDialog(user);
  await user.type(await reasonField(), REASON);
}

/** Every write stays out. */
function holdWrites() {
  server.use(http.post(`${taskUrl()}/*`, () => new Promise<never>(() => undefined)));
}

const STATES: [string, (user: UserEvent) => Promise<void>][] = [
  ["a reason is typed", typeReason],
  [
    "the return to draft is sent",
    async (user) => {
      await openDialog(user);
      holdWrites();
      await user.click(confirmButton());
    },
  ],
  [
    "the completion is sent",
    async (user) => {
      await openOn(officialOverview());
      holdWrites();
      await user.click(screen.getByRole("button", { name: "標記完成" }));
    },
  ],
  [
    "the retry is sent",
    async (user) => {
      await openOn(FAILED);
      holdWrites();
      await user.click(screen.getByRole("button", { name: "重試計算" }));
    },
  ],
];

async function closeTab(user: UserEvent) {
  await user.click(hidden("button", `關閉 ${DETAIL_TAB}`));
}

describe.each(STATES)("動作還沒完成時離開: while %s", (_state, reach) => {
  it("asks before closing the workspace tab; 取消 keeps it, 放棄變更 closes it", async () => {
    const user = setup();
    await reach(user);
    expect(detailTab()?.unsaved).toBe(true);
    const key = settingsEditKey(detailTab()?.id ?? "", TASK_ID);
    const before = getPublishWork(key);

    await closeTab(user);
    const dialog = await screen.findByRole("alertdialog", { name: LEAVE });
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog", { name: LEAVE })).toBeNull();
    });
    expect(getPublishWork(key)).toBe(before);

    await closeTab(user);
    await user.click(await screen.findByRole("button", { name: "放棄變更" }));
    await waitFor(() => {
      expect(detailTab()).toBeUndefined();
    });
  });

  it("asks before a reload, another tab of the page and the breadcrumb", async () => {
    const user = setup();
    await reach(user);
    expect(asksBeforeUnload()).toBe(true);

    await user.click(hidden("tab", "設定"));
    const dialog = await screen.findByRole("alertdialog", { name: LEAVE });
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    expect(currentUrl()).toBe(DETAIL_URL);

    const crumbs = screen.getByRole("navigation", { name: "頁面路徑", hidden: true });
    await user.click(within(crumbs).getByRole("link", { name: "任務管理", hidden: true }));
    await user.click(await screen.findByRole("button", { name: "放棄變更" }));
    await waitFor(() => {
      expect(currentUrl()).toBe(LIST_PATH);
    });
  });
});

describe("有沒完成的內容時先問", () => {
  it("取消 stays on the link, 放棄變更 goes to 成員管理, whose tab takes the focus", async () => {
    const user = setup();
    const short = { ...IAA_OPEN, annotators: { met: false, actual: 2 } };
    await openOn(
      waitingOverview({
        rounds: [roundData({ iaaStatus: "failed" })],
        publications: [officialOption(short), nextRoundOption(short)],
      }),
    );
    holdWrites();
    await user.click(screen.getByRole("button", { name: "重試計算" }));
    const link = screen.getByRole("link", { name: "前往成員管理" });

    await user.click(link);
    const dialog = await screen.findByRole("alertdialog", { name: LEAVE });
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    await waitFor(() => {
      expect(link).toHaveFocus();
    });
    expect(currentUrl()).toBe(DETAIL_URL);

    await user.click(link);
    await user.click(await screen.findByRole("button", { name: "放棄變更" }));
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "成員管理" })).toHaveFocus();
    });
    expect(currentUrl()).toBe(`${DETAIL_URL}&tab=member-management`);
  });
});

/** Goes to the dashboard as the sidebar does, and returns through the workspace tab. */
async function leaveAndReturn(user: UserEvent) {
  await act(() => currentRouter().navigate("/dashboard/dashboard"));
  await screen.findByRole("heading", { level: 1, name: "儀表板" });
  expect(screen.queryByRole("alertdialog")).toBeNull();
  await user.click(screen.getByRole("tab", { name: DETAIL_TAB }));
}

describe("leaving by route and coming back", () => {
  it("打了退回原因後切走再回來: the dialog and the reason, which is in no storage or address", async () => {
    const user = setup();
    await typeReason(user);

    await leaveAndReturn(user);

    expect(await reasonField()).toHaveValue(REASON);
    const kept = JSON.stringify([window.localStorage, window.sessionStorage]) + currentUrl();
    expect(kept).not.toContain(REASON);
  });

  it("finds an action still being sent", async () => {
    const user = setup();
    await openOn(FAILED);
    holdWrites();
    await user.click(screen.getByRole("button", { name: "重試計算" }));

    await leaveAndReturn(user);

    const retry = await screen.findByRole("button", { name: "重試計算" });
    expect(retry).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "退回草稿" })).toBeDisabled();
  });
});

describe("沒有原因時不問", () => {
  /** The tab closes at once, without a question. */
  async function expectNoQuestion(user: UserEvent) {
    expect(detailTab()?.unsaved).toBe(false);
    expect(asksBeforeUnload()).toBe(false);
    await closeTab(user);
    await waitFor(() => {
      expect(detailTab()).toBeUndefined();
    });
    expect(screen.queryByRole("alertdialog", { name: LEAVE })).toBeNull();
  }

  it("with the dialog open and the reason blank", async () => {
    const user = setup();
    await openDialog(user);
    await user.type(await reasonField(), "  ");

    await expectNoQuestion(user);
  });

  it("after 取消", async () => {
    const user = setup();
    await typeReason(user);
    await user.click(screen.getByRole("button", { name: "取消" }));

    await expectNoQuestion(user);
  });

  it("after no answer to a return without a reason", async () => {
    const user = setup();
    await openDialog(user);
    server.use(closureHandler(overviewError(500, "INTERNAL_ERROR")).handler);
    await user.click(confirmButton());
    await screen.findByText(/^沒有收到退回草稿的結果。/);

    await expectNoQuestion(user);
  });

  it("after a success, which the header shows with the overview", async () => {
    const user = setup();
    await typeReason(user);
    answerTask(taskData());
    server.use(
      closureHandler(closureData()).handler,
      overviewHandler(draftOverview({ cycles: [sentBackCycle(REASON)], rounds: [roundData()] }))
        .handler,
    );
    await user.click(confirmButton());
    await screen.findByText("任務已退回草稿");

    expect(screen.getByRole("heading", { level: 1 }).parentElement).toHaveTextContent("草稿");
    await expectNoQuestion(user);
  });
});

describe("the session ending while sending back", () => {
  // Signed in, the browser has the session's cookie; the HTTP boundary goes by it.
  beforeEach(() => {
    vi.spyOn(document, "cookie", "get").mockReturnValue("__Host-ls_csrf=session-1");
    return () => {
      vi.restoreAllMocks();
    };
  });

  it("goes to sign-in and forgets the reason", async () => {
    const user = setup();
    await typeReason(user);
    const key = settingsEditKey(detailTab()?.id ?? "", TASK_ID);
    server.use(...signedOutHandlers(), closureHandler(overviewError(401, "AUTH_REQUIRED")).handler);

    await user.click(confirmButton());

    await waitFor(() => {
      expect(currentUrl()).toBe("/account/login");
    });
    expect(getPublishWork(key)).toEqual(getPublishWork("nothing"));
  });
});
