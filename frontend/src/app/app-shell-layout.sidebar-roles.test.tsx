/**
 * The sidebar's click-time check, through the real router and shell
 * (sidebar-task-role-disable task 3.3; design D3, D4; spec app-shell-sidebar
 * 「沒有任務角色時從側欄進入標記作業被擋下」「沒有任務角色時從側欄進入資料集分析
 * 被擋下落在任務列表」「在任一任務是專案負責人時資料集分析可點」).
 *
 * A plain click on 標記作業 or 資料集分析 drawn clickable reads the newest
 * task-role summary first and only then decides: the link, or the landing
 * page with the one-time explanation. A failed read, or one slower than two
 * seconds, follows the link. While it reads, the item is aria-busy and a
 * second click is ignored. The 例外處置 reading is not checked.
 *
 * The annotation list and the dataset analysis list are not built yet, so a
 * click that follows the link comes back to the dashboard through `*` and `/`;
 * the tests therefore record every location the router visits and assert the
 * first stop, never the final address.
 */
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TaskRoleSummaryDataHeldRolesItem } from "@/api/generated/label-suite.schemas";
import { clearWorkspaceTabs, dismissToast } from "@/features/app-shell";
import {
  accessHandler,
  catalogHandler,
  pageHandler,
} from "@/features/task-management/task-list/task-list-fixtures.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { errorBody } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";
import { SPEC_MEMBER, authOptionsHandler, signedInHandler } from "@/test/session-fixtures";
import { TASK_ROLE_SUMMARY_URL, taskRoleSummaryBody } from "@/test/task-role-fixtures";

import { App } from "./app";
import { createQueryClient } from "./query-client";
import { createAppRouter, type AppRouter } from "./router";

const DASHBOARD = "/dashboard/dashboard";
const TASK_LIST = "/task-management/task-list";
const ANNOTATION_LINK = "/annotation/annotation-list?entry=nav";
const DATASET_LINK = "/dataset/dataset-analysis-list";
const ANNOTATION_NOTICE = "你目前在任何任務都沒有標記或審核角色，所以還不能進入標記作業。";
const DATASET_NOTICE = "資料集分析只開放給專案負責人，你目前不是任何任務的專案負責人。";
const DATASET_NOTICE_EN =
  "Dataset analysis is only for project leads, and you don't lead any task right now.";
const SUMMARY_READ = "GET /api/v1/task-role-summary";

let router: AppRouter | undefined;
/** The roles the summary answers with now; a test changes it to model a role removed meanwhile. */
let held: TaskRoleSummaryDataHeldRolesItem[] = [];
/** When set, the summary is answered by this instead. */
let answerSummary: (() => Promise<Response>) | null = null;
/** Every request the app sent, as `METHOD /path`. */
let requests: string[] = [];
/** Every location the router visited, as path plus query. */
let visited: string[] = [];

beforeEach(() => {
  held = [];
  answerSummary = null;
  requests = [];
  visited = [];
  server.use(
    authOptionsHandler(),
    signedInHandler(SPEC_MEMBER),
    catalogHandler(),
    accessHandler(true),
    pageHandler({ items: [] }),
    http.get(TASK_ROLE_SUMMARY_URL, () =>
      answerSummary === null ? HttpResponse.json(taskRoleSummaryBody(held)) : answerSummary(),
    ),
  );
  server.events.on("request:start", ({ request }) => {
    requests.push(`${request.method} ${new URL(request.url).pathname}`);
  });
});

afterEach(async () => {
  vi.useRealTimers();
  server.events.removeAllListeners();
  router?.dispose();
  router = undefined;
  clearWorkspaceTabs();
  dismissToast();
  window.history.replaceState(null, "", "/");
  await act(async () => {
    await changeInterfaceLanguage("zh-TW");
  });
});

/** Opens the dashboard with the summary answering `roles`, and records every location from then on. */
async function openDashboard(roles: TaskRoleSummaryDataHeldRolesItem[]): Promise<AppRouter> {
  held = roles;
  window.history.replaceState(null, "", DASHBOARD);
  const current = createAppRouter();
  router = current;
  render(
    <StrictMode>
      <App router={current} queryClient={createQueryClient()} />
    </StrictMode>,
  );
  await screen.findByRole("navigation", { name: /主導覽|Main navigation/ });
  await waitFor(() => {
    expect(requests).toContain(SUMMARY_READ);
  });
  // Let the first answer reach the sidebar before the test acts.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  current.subscribe((state) => {
    visited.push(`${state.location.pathname}${state.location.search}`);
  });
  return current;
}

/** How many summary reads the app has sent. */
function summaryReads(): number {
  return requests.filter((request) => request === SUMMARY_READ).length;
}

/** A summary answer the test releases by hand. */
function heldBack(): { release: (roles: TaskRoleSummaryDataHeldRolesItem[]) => void } {
  let release: (roles: TaskRoleSummaryDataHeldRolesItem[]) => void = () => undefined;
  const answered = new Promise<TaskRoleSummaryDataHeldRolesItem[]>((resolve) => {
    release = resolve;
  });
  answerSummary = async () => HttpResponse.json(taskRoleSummaryBody(await answered));
  return {
    release: (roles) => {
      release(roles);
    },
  };
}

function mainNav(): HTMLElement {
  return screen.getByRole("navigation", { name: /主導覽|Main navigation/ });
}

describe("標記作業 drawn clickable, checked at the click", () => {
  it("[07-01-S13] 沒有任務角色時點擊標記作業: roles gone by the click → back on the dashboard with the explanation, once", async () => {
    const user = userEvent.setup();
    const current = await openDashboard(["annotator"]);
    held = [];

    await user.click(within(mainNav()).getByRole("link", { name: "標記作業" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(ANNOTATION_NOTICE);
    expect(screen.getAllByText(ANNOTATION_NOTICE)).toHaveLength(1);
    expect(visited[0]).toBe(DASHBOARD);
    expect(visited).not.toContain(ANNOTATION_LINK);
    expect(current.state.location.search).toBe("");
    // Kept in component state, cleared from the router: a reload does not show it again.
    await waitFor(() => {
      expect(current.state.location.state).toBeNull();
    });
  });

  it("[07-01-S14] 在別的任務有角色時點擊標記作業（側欄半段）: the first stop is the annotation list, with no explanation", async () => {
    const user = userEvent.setup();
    await openDashboard(["annotator"]);
    const before = summaryReads();

    await user.click(within(mainNav()).getByRole("link", { name: "標記作業" }));

    await waitFor(() => {
      expect(visited[0]).toBe(ANNOTATION_LINK);
    });
    expect(summaryReads()).toBeGreaterThan(before);
    expect(screen.queryByText(ANNOTATION_NOTICE)).toBeNull();
  });

  it("[04-01-S13] 沒有可挑的任務時顯示空狀態（側欄半段）: a role still held at the click is not blocked, even if it is removed right after", async () => {
    const user = userEvent.setup();
    await openDashboard(["reviewer"]);
    const read = heldBack();

    await user.click(within(mainNav()).getByRole("link", { name: "標記作業" }));
    read.release(["reviewer"]);
    held = [];
    answerSummary = null;

    await waitFor(() => {
      expect(visited[0]).toBe(ANNOTATION_LINK);
    });
    expect(screen.queryByText(ANNOTATION_NOTICE)).toBeNull();
  });

  it("does not check the 例外處置 reading: it goes to the task list with no read", async () => {
    const user = userEvent.setup();
    await openDashboard(["project_leader"]);
    const before = summaryReads();

    await user.click(within(mainNav()).getByRole("link", { name: "例外處置" }));

    await waitFor(() => {
      expect(visited[0]).toBe(TASK_LIST);
    });
    // The page change reads again in the background; the click itself sent none first.
    expect(visited).not.toContain(DASHBOARD);
    expect(summaryReads()).toBeLessThanOrEqual(before + 1);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("資料集分析 drawn clickable, checked at the click", () => {
  it("[07-01-S19] 沒有任務角色時點擊資料集分析: no longer leading any task → the task list with the new explanation, once", async () => {
    const user = userEvent.setup();
    const current = await openDashboard(["project_leader"]);
    held = ["reviewer"];

    await user.click(within(mainNav()).getByRole("link", { name: "資料集分析" }));

    const notice = await screen.findByText(DATASET_NOTICE);
    expect(visited[0]).toBe(TASK_LIST);
    expect(visited).not.toContain(DATASET_LINK);
    expect(current.state.location.search).toBe("");
    expect(screen.getAllByText(DATASET_NOTICE)).toHaveLength(1);
    const heading = screen.getByRole("heading", { level: 1, name: "任務列表" });
    expect(heading.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await waitFor(() => {
      expect(current.state.location.state).toBeNull();
    });
  });

  it("英文介面的資料集分析擋下說明", async () => {
    await act(async () => {
      await changeInterfaceLanguage("en");
    });
    const user = userEvent.setup();
    await openDashboard(["project_leader"]);
    held = [];

    await user.click(within(mainNav()).getByRole("link", { name: "Dataset Analytics" }));

    expect(await screen.findByText(DATASET_NOTICE_EN)).toBeVisible();
    expect(visited[0]).toBe(TASK_LIST);
  });

  it("[07-01-S99] 在別的任務是專案負責人時資料集分析可以點（側欄半段）: passes through the analysis list, never the task list", async () => {
    const user = userEvent.setup();
    await openDashboard(["project_leader", "reviewer"]);

    await user.click(within(mainNav()).getByRole("link", { name: "資料集分析" }));

    await waitFor(() => {
      expect(visited).toContain(DATASET_LINK);
    });
    expect(visited[0]).toBe(DATASET_LINK);
    expect(visited).not.toContain(TASK_LIST);
    expect(screen.queryByText(DATASET_NOTICE)).toBeNull();
  });

  it("[07-01-S100] 專案負責人進得去資料集分析（側欄半段）: passes through the analysis list, never the task list", async () => {
    const user = userEvent.setup();
    await openDashboard(["project_leader"]);

    await user.click(within(mainNav()).getByRole("link", { name: "資料集分析" }));

    await waitFor(() => {
      expect(visited).toContain(DATASET_LINK);
    });
    expect(visited).not.toContain(TASK_LIST);
    expect(screen.queryByText(DATASET_NOTICE)).toBeNull();
  });
});

describe("while the click-time read is under way (design D4)", () => {
  it("連點兩次只導覽一次: a second click while reading is ignored", async () => {
    const user = userEvent.setup();
    await openDashboard(["annotator"]);
    const before = summaryReads();
    const read = heldBack();
    const link = within(mainNav()).getByRole("link", { name: "標記作業" });

    await user.click(link);
    await user.click(link);
    read.release(["annotator"]);

    await waitFor(() => {
      expect(visited).toContain(ANNOTATION_LINK);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(visited.filter((location) => location === ANNOTATION_LINK)).toHaveLength(1);
    expect(summaryReads()).toBeLessThanOrEqual(before + 2);
  });

  it("marks the clicked item aria-busy while reading, and removes it after a success", async () => {
    const user = userEvent.setup();
    await openDashboard(["annotator"]);
    const read = heldBack();
    const link = within(mainNav()).getByRole("link", { name: "標記作業" });

    await user.click(link);

    await waitFor(() => {
      expect(link).toHaveAttribute("aria-busy", "true");
    });
    expect(within(mainNav()).getByRole("link", { name: "資料集分析" })).not.toHaveAttribute(
      "aria-busy",
    );

    read.release(["annotator"]);

    await waitFor(() => {
      expect(visited).toContain(ANNOTATION_LINK);
    });
    expect(screen.queryByRole("link", { busy: true })).toBeNull();
  });

  it("a failed read follows the link, unblocked, and removes aria-busy", async () => {
    const user = userEvent.setup();
    await openDashboard(["annotator"]);
    answerSummary = () =>
      Promise.resolve(HttpResponse.json(errorBody({ code: "INTERNAL_ERROR" }), { status: 500 }));

    await user.click(within(mainNav()).getByRole("link", { name: "標記作業" }));

    await waitFor(() => {
      expect(visited[0]).toBe(ANNOTATION_LINK);
    });
    expect(screen.queryByText(ANNOTATION_NOTICE)).toBeNull();
    expect(screen.queryByRole("link", { busy: true })).toBeNull();
  });

  it("慢或逾時的讀取仍導向連結，不擋: after two seconds it follows the link, and a late answer changes nothing", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    await openDashboard(["project_leader"]);
    const read = heldBack();
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] });
    const link = within(mainNav()).getByRole("link", { name: "資料集分析" });

    await user.click(link);
    await waitFor(() => {
      expect(link).toHaveAttribute("aria-busy", "true");
    });
    act(() => {
      vi.advanceTimersByTime(1900);
    });
    expect(visited).toEqual([]);

    act(() => {
      vi.advanceTimersByTime(200);
    });

    await waitFor(() => {
      expect(visited[0]).toBe(DATASET_LINK);
    });
    expect(screen.queryByRole("link", { busy: true })).toBeNull();
    vi.useRealTimers();

    read.release([]);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(visited).not.toContain(TASK_LIST);
    expect(screen.queryByText(DATASET_NOTICE)).toBeNull();
  });

  it("leaves a Ctrl-click to the browser: no read, no redirect", async () => {
    const user = userEvent.setup();
    const current = await openDashboard(["annotator"]);
    const before = summaryReads();
    const key = current.state.location.key;
    let leftToBrowser = false;
    const recordDefault = (event: MouseEvent) => {
      leftToBrowser = !event.defaultPrevented;
      event.preventDefault();
    };
    window.addEventListener("click", recordDefault);

    await user.keyboard("{Control>}");
    await user.click(within(mainNav()).getByRole("link", { name: "標記作業" }));
    await user.keyboard("{/Control}");
    window.removeEventListener("click", recordDefault);

    expect(leftToBrowser).toBe(true);
    expect(current.state.location.key).toBe(key);
    expect(summaryReads()).toBe(before);
  });
});

/** Whether the main navigation draws `name` as a disabled item (no href) rather than a link. */
function isDisabled(name: string): boolean {
  const item = within(mainNav()).getByRole("link", { name });
  return item.getAttribute("aria-disabled") === "true" && !item.hasAttribute("href");
}

describe("when the drawn disabled state changes (07-01 rule 12; design D4)", () => {
  it("[07-01-S101] 任務角色改變時停用狀態不立刻變: leading a task meanwhile changes nothing until the next page", async () => {
    const user = userEvent.setup();
    await openDashboard(["annotator"]);
    expect(isDisabled("資料集分析")).toBe(true);

    held = ["project_leader", "annotator"];
    act(() => {
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("visibilitychange"));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(isDisabled("資料集分析")).toBe(true);

    await user.click(within(mainNav()).getByRole("link", { name: "任務管理" }));

    await waitFor(() => {
      expect(isDisabled("資料集分析")).toBe(false);
    });
    expect(within(mainNav()).getByRole("link", { name: "資料集分析" })).toHaveAttribute(
      "href",
      DATASET_LINK,
    );
  });

  it("任務角色被移除時可點狀態不立刻變: still clickable on the same page, disabled after the next page", async () => {
    const user = userEvent.setup();
    await openDashboard(["annotator"]);
    expect(isDisabled("標記作業")).toBe(false);

    held = [];
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(isDisabled("標記作業")).toBe(false);

    await user.click(within(mainNav()).getByRole("link", { name: "任務管理" }));

    await waitFor(() => {
      expect(isDisabled("標記作業")).toBe(true);
    });
  });

  it("任務角色讀取失敗時兩項可點: a failed re-read on the next page turns the source to error, and both items are clickable links with no error in the sidebar", async () => {
    const user = userEvent.setup();
    await openDashboard([]);
    expect(isDisabled("標記作業")).toBe(true);
    expect(isDisabled("資料集分析")).toBe(true);
    answerSummary = () =>
      Promise.resolve(HttpResponse.json(errorBody({ code: "INTERNAL_ERROR" }), { status: 500 }));

    await user.click(within(mainNav()).getByRole("link", { name: "任務管理" }));

    await waitFor(() => {
      expect(isDisabled("標記作業")).toBe(false);
    });
    expect(isDisabled("資料集分析")).toBe(false);
    expect(within(mainNav()).getByRole("link", { name: "標記作業" })).toHaveAttribute(
      "href",
      ANNOTATION_LINK,
    );
    expect(within(mainNav()).queryByRole("alert")).toBeNull();
    expect(within(mainNav()).queryByText(/錯誤|失敗/)).toBeNull();
  });

  it("任務角色讀取中時兩項可點: before the first answer both items are links with no hint", async () => {
    answerSummary = () => new Promise<Response>(() => undefined);
    held = [];
    window.history.replaceState(null, "", DASHBOARD);
    const current = createAppRouter();
    router = current;
    render(
      <StrictMode>
        <App router={current} queryClient={createQueryClient()} />
      </StrictMode>,
    );
    await screen.findByRole("navigation", { name: "主導覽" });

    expect(isDisabled("標記作業")).toBe(false);
    expect(isDisabled("資料集分析")).toBe(false);
    expect(document.querySelector('[data-slot="tooltip-content"]')).toBeNull();
  });
});
