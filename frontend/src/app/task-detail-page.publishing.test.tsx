/**
 * Leaving the task detail while a publication is not finished (spec
 * task-publication 「離開前先問還沒完成的發布」; the shell's rules of spec
 * workspace-tabs 「關閉有未儲存變更的頁籤時沿用該頁的確認對話」): with revision
 * notes typed, while sending, and while nobody knows the result. MSW answers.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { http } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { getWorkspaceTabsSnapshot } from "@/features/app-shell";
import {
  draftOverview,
  overviewError,
  overviewHandler,
  publicationHandler,
  runningOverview,
  waitingOverview,
} from "@/features/task-management/task-detail/overview/overview-fixtures.test-helper";
import {
  TASK_NAME,
  taskData,
  taskUrl,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import { server } from "@/test/msw-server";

import {
  DETAIL_URL,
  LIST_PATH,
  answerTask,
  currentRouter,
  currentUrl,
  openAt,
} from "./task-detail-page.test-helper";

const LEAVE = "放棄未儲存的變更？";
const FINDINGS = "測試用的前一輪發現";
const DETAIL_TAB = `詳情 ${TASK_NAME}`;

function detailTab() {
  return getWorkspaceTabsSnapshot().state.tabs.find((tab) => tab.display.kind === "taskDetail");
}

/** Whether the browser would ask before a reload. */
function asksBeforeUnload(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

/** Opens the page on `overview` and finds the button `name`; the first page of a run loads slowly. */
async function openOn(overview = waitingOverview()) {
  server.use(overviewHandler(overview).handler);
  openAt(DETAIL_URL);
  await screen.findByTestId("next-step-card", {}, { timeout: 3000 });
}

const findings = () => screen.findByRole("textbox", { name: /前一輪發現摘要/ });

async function typeNotes(user: UserEvent) {
  await openOn();
  await user.click(screen.getByRole("button", { name: "新增試標回合 R2" }));
  await user.type(await findings(), FINDINGS);
}

async function sendAndHold(user: UserEvent) {
  await openOn(draftOverview());
  server.use(
    http.post(`${taskUrl()}/task-publications`, () => new Promise<never>(() => undefined)),
  );
  await user.click(screen.getByRole("button", { name: "新增試標回合 R1" }));
}

async function sendWithoutResult(user: UserEvent) {
  await openOn(draftOverview());
  server.use(publicationHandler(overviewError(500, "INTERNAL_ERROR")).handler);
  await user.click(screen.getByRole("button", { name: "新增試標回合 R1" }));
  await screen.findByText(/^沒有收到發布的結果。/);
}

const STATES: [string, (user: UserEvent) => Promise<void>][] = [
  ["notes are typed", typeNotes],
  ["it is being sent", sendAndHold],
  ["nobody knows the result", sendWithoutResult],
];

/** A person who can press what a modal dialog covers, as the keyboard and the browser can. */
function setup(): UserEvent {
  return userEvent.setup({ pointerEventsCheck: 0 });
}

const hidden = (role: "button" | "link" | "tab", name: string) =>
  screen.getByRole(role, { name, hidden: true });

beforeEach(() => {
  answerTask(taskData());
});

describe.each(STATES)("leaving while %s", (_state, reach) => {
  it("asks before closing the workspace tab; 取消 keeps it, 放棄變更 closes it", async () => {
    const user = setup();
    await reach(user);
    expect(detailTab()?.unsaved).toBe(true);

    await user.click(hidden("button", `關閉 ${DETAIL_TAB}`));
    const dialog = await screen.findByRole("alertdialog", { name: LEAVE });
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog", { name: LEAVE })).toBeNull();
    });
    expect(detailTab()?.unsaved).toBe(true);

    await user.click(hidden("button", `關閉 ${DETAIL_TAB}`));
    await user.click(await screen.findByRole("button", { name: "放棄變更" }));
    await waitFor(() => {
      expect(detailTab()).toBeUndefined();
    });
  });

  it("asks before the breadcrumb and another tab of the page leave", async () => {
    const user = setup();
    await reach(user);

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

  it("has the browser ask before a reload", async () => {
    await reach(setup());

    expect(asksBeforeUnload()).toBe(true);
  });
});

/** Goes to the dashboard as the sidebar or Back does, and returns through the workspace tab. */
async function leaveAndReturn(user: UserEvent) {
  await act(() => currentRouter().navigate("/dashboard/dashboard"));
  await screen.findByRole("heading", { level: 1, name: "儀表板" });
  expect(screen.queryByRole("alertdialog")).toBeNull();
  await user.click(screen.getByRole("tab", { name: DETAIL_TAB }));
}

describe("leaving by route and coming back", () => {
  it("does not ask and finds the typed notes again, which are in no storage or address", async () => {
    const user = setup();
    await typeNotes(user);

    await leaveAndReturn(user);

    expect(await findings()).toHaveValue(FINDINGS);
    const kept = JSON.stringify([window.localStorage, window.sessionStorage]) + currentUrl();
    expect(kept).not.toContain(FINDINGS);
  });

  it("is still sending", async () => {
    const user = setup();
    await sendAndHold(user);

    await leaveAndReturn(user);

    expect(await screen.findByRole("button", { name: "新增試標回合 R1" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
  });

  it("sends the same request again after no result, with the same key", async () => {
    const user = setup();
    await openOn(draftOverview());
    const publication = publicationHandler(overviewError(500, "INTERNAL_ERROR"));
    server.use(publication.handler);
    await user.click(screen.getByRole("button", { name: "新增試標回合 R1" }));
    await screen.findByText(/^沒有收到發布的結果。/);

    await leaveAndReturn(user);
    await user.click(await screen.findByRole("button", { name: "新增試標回合 R1" }));

    await waitFor(() => {
      expect(publication.sent()).toHaveLength(2);
    });
    expect(publication.sent()[1]).toEqual(publication.sent()[0]);
  });

  it("stops asking once the overview shows what became of it", async () => {
    const user = setup();
    await sendWithoutResult(user);
    server.use(overviewHandler(runningOverview()).handler);

    await leaveAndReturn(user);

    await screen.findByRole("button", { name: "新增試標回合 R2" });
    await waitFor(() => {
      expect(detailTab()?.unsaved).toBe(false);
    });
  });
});

describe("nothing to lose", () => {
  it("does not ask with the notes open and nothing typed", async () => {
    const user = setup();
    await openOn();
    await user.click(screen.getByRole("button", { name: "新增試標回合 R2" }));
    await findings();

    expect(detailTab()?.unsaved).toBe(false);
    expect(asksBeforeUnload()).toBe(false);
    await user.click(hidden("button", `關閉 ${DETAIL_TAB}`));

    await waitFor(() => {
      expect(detailTab()).toBeUndefined();
    });
    expect(screen.queryByRole("alertdialog", { name: LEAVE })).toBeNull();
  });

  it("does not ask after a success, nor after 取消", async () => {
    const user = setup();
    await typeNotes(user);
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(asksBeforeUnload()).toBe(false);

    server.use(publicationHandler().handler, overviewHandler(runningOverview()).handler);
    await user.click(screen.getByRole("button", { name: "開始正式標記" }));
    await screen.findByText("已啟動正式標記");

    expect(detailTab()?.unsaved).toBe(false);
    expect(asksBeforeUnload()).toBe(false);
  });
});
