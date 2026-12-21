/**
 * The task list page through the real router, guards and shell (task-list
 * tasks 7.6): the browser title, the workspace tab it declares, and where the
 * dataset analysis notice sits (spec frontend-routing 「任務列表的瀏覽器標題」;
 * task-list 「任務列表是一種工作頁籤」; app-shell-sidebar 「沒有任務角色時點擊資料
 * 集分析」, 「英文介面的資料集分析擋下說明」, 「換頁後語言保持」).
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import {
  TASKS_URL,
  pageBody,
} from "@/features/task-management/task-list/task-list-fixtures.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import {
  DASHBOARD_PATH,
  DATASET_NOTICE,
  LISTED,
  LIST_PATH,
  currentUrl,
  openAt,
  tabNames,
  datasetLinkReady,
  leadThenLoseRole,
} from "./task-list-page.test-helper";

/** Waits for the list's heading and its first row. */
async function listShown(name = "任務列表"): Promise<void> {
  await screen.findByRole("heading", { level: 1, name });
  await screen.findByRole("link", { name: LISTED[0]?.name ?? "" });
}

describe("任務列表的瀏覽器標題", () => {
  it("is 「Label Suite — 任務列表」, also while reading and after a failed read; English after a switch", async () => {
    let answer: "wait" | "fail" | "ok" = "wait";
    server.use(
      http.get(TASKS_URL, async () => {
        if (answer === "wait") await new Promise((resolve) => setTimeout(resolve, 50));
        if (answer === "fail") return HttpResponse.json({}, { status: 500 });
        return HttpResponse.json(pageBody({ items: LISTED }));
      }),
    );
    answer = "fail";
    openAt(LIST_PATH);

    await screen.findByRole("heading", { level: 1, name: "任務列表" });
    expect(document.title).toBe("Label Suite — 任務列表");
    await screen.findByText("任務列表載入失敗");
    expect(document.title).toBe("Label Suite — 任務列表");

    await act(async () => {
      await changeInterfaceLanguage("en");
    });

    await waitFor(() => {
      expect(document.title).toBe("Label Suite — Task List");
    });
  });
});

describe("任務列表是一種工作頁籤", () => {
  it("英文介面的頁籤名稱: the tab reads Task List, with no chip", async () => {
    await changeInterfaceLanguage("en");
    openAt(LIST_PATH);
    await listShown("Task List");

    const tab = screen.getByRole("tab", { name: "Task List", selected: true });
    expect(tab.textContent).toBe("Task List");
  });

  it("不同條件的任務列表是不同頁籤: the sidebar opens a second, unconditioned tab", async () => {
    const user = userEvent.setup();
    openAt(LIST_PATH);
    await listShown();
    await user.selectOptions(screen.getByRole("combobox", { name: "依狀態篩選" }), "draft");
    await waitFor(() => {
      expect(currentUrl()).toBe(`${LIST_PATH}?status=draft`);
    });

    await user.click(screen.getByRole("link", { name: "任務管理" }));

    await waitFor(() => {
      expect(currentUrl()).toBe(LIST_PATH);
    });
    expect(tabNames()).toEqual(["任務列表", "任務列表"]);
    const tabs = within(screen.getByRole("tablist", { name: "工作頁籤" })).getAllByRole("tab");
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
  });

  it("改條件撞到已開的頁籤時切過去: choosing draft on P switches to Q", async () => {
    const user = userEvent.setup();
    openAt(`${LIST_PATH}?status=draft`);
    await listShown();
    await user.click(screen.getByRole("link", { name: "任務管理" }));
    await waitFor(() => {
      expect(currentUrl()).toBe(LIST_PATH);
    });
    await listShown();
    expect(tabNames()).toHaveLength(2);

    await user.selectOptions(screen.getByRole("combobox", { name: "依狀態篩選" }), "draft");

    await waitFor(() => {
      expect(currentUrl()).toBe(`${LIST_PATH}?status=draft`);
    });
    expect(tabNames()).toHaveLength(2);
    const tabs = within(screen.getByRole("tablist", { name: "工作頁籤" })).getAllByRole("tab");
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
  });
});

describe("資料集分析被擋下而落在任務列表", () => {
  it("[07-01-S19] 沒有任務角色時點擊資料集分析: drawn clickable, no task led by the click → the list without a query, the notice once between the header and the toolbar", async () => {
    const user = userEvent.setup();
    const loseRole = leadThenLoseRole();
    openAt(DASHBOARD_PATH);
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    const link = await datasetLinkReady();
    loseRole();

    await user.click(link);

    const notice = await screen.findByText(DATASET_NOTICE);
    expect(currentUrl()).toBe(LIST_PATH);
    expect(screen.getAllByText(DATASET_NOTICE)).toHaveLength(1);
    const heading = screen.getByRole("heading", { level: 1, name: "任務列表" });
    const toolbar = screen.getByRole("search", { name: "任務搜尋與篩選" });
    expect(heading.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(notice.compareDocumentPosition(toolbar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("英文介面的資料集分析擋下說明, and 換頁後語言保持: English notice, title and sidebar", async () => {
    await changeInterfaceLanguage("en");
    const user = userEvent.setup();
    const loseRole = leadThenLoseRole();
    openAt(DASHBOARD_PATH);
    await screen.findByRole("heading", { level: 1, name: "Dashboard" });
    const link = await datasetLinkReady("Dataset Analytics");
    loseRole();

    await user.click(link);

    expect(
      await screen.findByText(
        "Dataset analysis is only for project leads, and you don't lead any task right now.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("heading", { level: 1, name: "Task List" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Task Management" })).toBeInTheDocument();
    expect(document.title).toBe("Label Suite — Task List");
  });
});
