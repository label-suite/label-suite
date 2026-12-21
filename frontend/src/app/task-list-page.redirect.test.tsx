/**
 * A task list tab newly opened while 「檢視任務列表」 is closed (spec task-list
 * 「沒有會被切到的任務列表頁籤時那一格關掉就帶回儀表板」; task-list tasks 7.6;
 * design decision 9). The page waits for the read and the one recheck with the
 * skeleton, then replaces the location with the dashboard, carrying the notice,
 * and takes its own tab off the tab bar. MSW answers the endpoints; whether the
 * cell is really closed is the backend integration tests' business.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import { SAMPLE_ADMIN, signedInHandler } from "@/test/session-fixtures";

import {
  DASHBOARD_PATH,
  DATASET_NOTICE,
  LIST_PATH,
  VIEW_NOTICE,
  currentUrl,
  openAt,
  tabNames,
  viewClosed,
  watchTasks,
  datasetLinkReady,
  leadThenLoseRole,
} from "./task-list-page.test-helper";

/** Opens the dashboard and waits for its heading. */
async function onDashboard(): Promise<void> {
  openAt(DASHBOARD_PATH);
  await screen.findByRole("heading", { level: 1, name: "儀表板" });
}

describe("那一格關掉就進不來", () => {
  it("[03-01-S04] 那一格關掉就進不來 (the screen half): a member from the sidebar is back on the dashboard with the notice once, no task ever drawn, no task list tab", async () => {
    const user = userEvent.setup();
    await onDashboard();
    viewClosed();
    const watch = watchTasks();

    await user.click(screen.getByRole("link", { name: "任務管理" }));

    expect(await screen.findByText(VIEW_NOTICE)).toBeVisible();
    expect(currentUrl()).toBe(DASHBOARD_PATH);
    expect(screen.getAllByText(VIEW_NOTICE)).toHaveLength(1);
    expect(watch.seen()).toBe(false);
    watch.stop();
    expect(tabNames()).toEqual(["儀表板"]);
    expect(screen.queryByText(/筆 · 第/)).toBeNull();
  });

  it("[03-01-S04] 那一格關掉就進不來 (the screen half): a system administrator opening the address is sent back the same way", async () => {
    server.use(signedInHandler(SAMPLE_ADMIN));
    viewClosed();
    const watch = watchTasks();

    openAt(LIST_PATH);

    expect(await screen.findByText(VIEW_NOTICE)).toBeVisible();
    expect(currentUrl()).toBe(DASHBOARD_PATH);
    expect(watch.seen()).toBe(false);
    watch.stop();
    expect(tabNames()).not.toContain("任務列表");
  });

  it("[03-01-S05] 那一格缺列也進不來 (the screen half): the same refusal, the same way back", async () => {
    const user = userEvent.setup();
    await onDashboard();
    viewClosed();

    await user.click(screen.getByRole("link", { name: "任務管理" }));

    expect(await screen.findByText(VIEW_NOTICE)).toBeVisible();
    expect(currentUrl()).toBe(DASHBOARD_PATH);
  });

  it("英文介面被帶回儀表板的說明", async () => {
    await changeInterfaceLanguage("en");
    const user = userEvent.setup();
    openAt(DASHBOARD_PATH);
    await screen.findByRole("heading", { level: 1, name: "Dashboard" });
    viewClosed();

    await user.click(screen.getByRole("link", { name: "Task Management" }));

    expect(await screen.findByText("No permission to view the task list")).toBeVisible();
    expect(currentUrl()).toBe(DASHBOARD_PATH);
  });

  it("[03-01-S77] 只開著帶條件的頁籤時點側欄被帶回儀表板: the conditioned tab stays, no new tab is left", async () => {
    const user = userEvent.setup();
    openAt(`${LIST_PATH}?status=draft`);
    await screen.findByRole("heading", { level: 1, name: "任務列表" });
    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    expect(tabNames()).toEqual(["任務列表", "儀表板"]);
    viewClosed();

    await user.click(screen.getByRole("link", { name: "任務管理" }));

    expect(await screen.findByText(VIEW_NOTICE)).toBeVisible();
    expect(currentUrl()).toBe(DASHBOARD_PATH);
    await waitFor(() => {
      expect(tabNames()).toEqual(["任務列表", "儀表板"]);
    });
  });

  it("資料集分析被擋下又失去檢視任務列表時只顯示一句", async () => {
    const user = userEvent.setup();
    const loseRole = leadThenLoseRole();
    await onDashboard();
    const link = await datasetLinkReady();
    viewClosed();
    loseRole();

    await user.click(link);

    expect(await screen.findByText(VIEW_NOTICE)).toBeVisible();
    expect(currentUrl()).toBe(DASHBOARD_PATH);
    expect(screen.queryByText(DATASET_NOTICE)).toBeNull();
    expect(screen.queryByRole("heading", { name: "無法開啟任務列表" })).toBeNull();
  });
});
