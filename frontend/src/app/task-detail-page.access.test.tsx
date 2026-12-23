/**
 * Who cannot get in, and what the page and its workspace tab do then
 * (task-detail-overview design D4; spec task-detail 「直接打開進不去的任務詳情
 * 時帶回任務列表」, 「已經開著的任務詳情失權時留在本頁顯示無權限面板」,
 * 「找不到任務時標頭不顯示任務名稱」). MSW drives the answers only.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import {
  draftOption,
  draftOverview,
  overviewError,
  overviewHandler,
  publicationHandler,
} from "@/features/task-management/task-detail/overview/overview-fixtures.test-helper";
import {
  TASK_ID,
  TASK_NAME,
  taskData,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import { server } from "@/test/msw-server";

import {
  DENIED_NOTICE,
  DETAIL_PATH,
  DETAIL_URL,
  LIST_PATH,
  activeTabBlocked,
  activeTabName,
  answerTask,
  currentRouter,
  currentUrl,
  openAt,
  paragraphText,
  reload,
  tabNames,
} from "./task-detail-page.test-helper";

/** Opens the task list first, so its tab is open, then goes to the dashboard. */
async function withTaskListTab(): Promise<void> {
  openAt(LIST_PATH);
  await waitFor(() => {
    expect(tabNames()).toContain("任務列表");
  });
  await act(() => currentRouter().navigate("/dashboard/dashboard"));
  await screen.findByRole("heading", { level: 1, name: "儀表板" });
}

describe("opening a task detail that cannot be entered", () => {
  it("標記員直接打開被帶回任務列表: no detail tab, the task list active, the notice once", async () => {
    answerTask("PERMISSION_DENIED");

    openAt(DETAIL_URL);

    expect(await screen.findByText(DENIED_NOTICE)).toBeInTheDocument();
    expect(currentUrl()).toBe(LIST_PATH);
    expect(tabNames()).toEqual(["任務列表"]);
    expect(activeTabName()).toBe("任務列表");
    expect(screen.queryByText(TASK_NAME)).toBeNull();
  });

  it("已開著任務列表頁籤時切過去: the open task list tab becomes active, no tab is added", async () => {
    await withTaskListTab();
    const before = tabNames();
    answerTask("PERMISSION_DENIED");

    await act(() => currentRouter().navigate(DETAIL_URL));

    expect(await screen.findByText(DENIED_NOTICE)).toBeInTheDocument();
    await waitFor(() => {
      expect(activeTabName()).toBe("任務列表");
    });
    expect(tabNames()).toEqual(before);
  });

  it("重新整理時權限已被撤銷算直接打開", async () => {
    answerTask([taskData({ roles: ["reviewer"] }), "PERMISSION_DENIED"]);
    openAt(DETAIL_URL);
    await screen.findByRole("heading", { level: 1, name: TASK_NAME });

    reload(DETAIL_URL);

    expect(await screen.findByText(DENIED_NOTICE)).toBeInTheDocument();
    expect(currentUrl()).toBe(LIST_PATH);
    expect(tabNames()).not.toContain(`詳情 ${TASK_NAME}`);
  });
});

describe("an open task detail that loses access", () => {
  it("權限被撤銷時留在本頁: the denied screen, the tab marked blocked, and no read on focus", async () => {
    const user = userEvent.setup();
    const requests = answerTask([taskData({ roles: ["reviewer"] }), "PERMISSION_DENIED"]);
    openAt(DETAIL_URL);
    await screen.findByRole("heading", { level: 1, name: TASK_NAME });

    await user.click(screen.getByRole("tab", { name: "設定" }));

    expect(
      await screen.findByRole("heading", { level: 2, name: "無權限檢視此任務" }),
    ).toBeInTheDocument();
    expect(
      paragraphText(`你目前無權限檢視任務編號 ${TASK_ID}，請回到任務列表或聯絡管理員。`),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "回任務列表" })).toHaveAttribute("href", LIST_PATH);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("任務詳情");
    expect(screen.queryByRole("tablist", { name: "任務詳情分頁" })).toBeNull();
    expect(currentUrl()).toBe(`${DETAIL_URL}&tab=settings`);
    await waitFor(() => {
      expect(activeTabBlocked()).toBe(true);
    });
    expect(activeTabName()).toBe(`詳情 ${TASK_NAME}`);

    const seen = requests();
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(requests()).toBe(seen);
    expect(screen.getByRole("heading", { level: 2, name: "無權限檢視此任務" })).toBeInTheDocument();
  });

  it("整個被移出的人看到找不到", async () => {
    const user = userEvent.setup();
    answerTask([taskData(), "NOT_FOUND"]);
    openAt(DETAIL_URL);
    await screen.findByRole("heading", { level: 1, name: TASK_NAME });

    await user.click(screen.getByRole("tab", { name: "工時紀錄" }));

    expect(
      await screen.findByRole("heading", { level: 2, name: "找不到任務" }),
    ).toBeInTheDocument();
    expect(currentUrl()).toBe(`${DETAIL_URL}&tab=work-log`);
  });
});

describe("losing access while publishing", () => {
  it.each([
    ["PERMISSION_DENIED", 403, "無權限檢視此任務"],
    ["NOT_FOUND", 404, "找不到任務"],
  ] as const)(
    "發布時失去權限 (%s): the dialog closes and the whole page changes",
    async (code, status, heading) => {
      const user = userEvent.setup();
      answerTask([taskData(), code]);
      server.use(
        overviewHandler(
          draftOverview({ publications: [draftOption({}, { arbiterMissing: true })] }),
          overviewError(status, code),
        ).handler,
        publicationHandler(overviewError(status, code)).handler,
      );
      openAt(DETAIL_URL);
      await user.click(await screen.findByRole("button", { name: "新增試標回合 R1" }));

      await user.click(screen.getByRole("button", { name: "發布" }));

      expect(await screen.findByRole("heading", { level: 2, name: heading })).toBeInTheDocument();
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(screen.queryByTestId("next-step-card")).toBeNull();
    },
  );
});

describe("a task that cannot be found", () => {
  it("任務不存在時標頭不顯示名稱: 任務詳情 and 任務管理 only, the id only in the description", async () => {
    answerTask("NOT_FOUND");

    openAt(DETAIL_URL);

    expect(
      await screen.findByRole("heading", { level: 2, name: "找不到任務" }),
    ).toBeInTheDocument();
    expect(
      paragraphText(`任務編號 ${TASK_ID} 不存在，請確認網址或回到任務列表重新選擇任務。`),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual([
      "任務詳情",
    ]);
    const nav = screen.getByRole("navigation", { name: "頁面路徑" });
    expect(within(nav).getAllByRole("listitem")).toHaveLength(1);
    expect(within(nav).queryByText(TASK_ID)).toBeNull();
    expect(screen.queryByRole("tablist", { name: "任務詳情分頁" })).toBeNull();
    expect(tabNames()).toContain(`詳情 ${TASK_ID}`);
  });

  it("網址沒有指定任務: the no-task sentence, no task id and no read", async () => {
    const requests = answerTask(taskData());

    openAt(DETAIL_PATH);

    expect(
      await screen.findByText("網址沒有指定任務，請回到任務列表重新選擇任務。"),
    ).toBeInTheDocument();
    expect(requests()).toBe(0);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("任務詳情");
  });

  it("整頁載入失敗顯示重試: Retry draws the overview without reloading", async () => {
    const user = userEvent.setup();
    answerTask(["INTERNAL_ERROR", taskData()]);
    openAt(DETAIL_URL);

    expect(await screen.findByText("任務詳情載入失敗")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重試" }));

    expect(await screen.findByRole("heading", { level: 1, name: TASK_NAME })).toBeInTheDocument();
    expect(screen.getByRole("tabpanel", { name: "概覽" })).toBeInTheDocument();
  });
});
