/**
 * The task detail as a workspace tab (spec task-detail 「任務詳情是一種以完整
 * 檢視狀態去重的工作頁籤」; workspace-tabs 「帶回合數的參數值選出帶數字的小標籤」
 * and 「每個頁籤各是自己的一份畫面」, workspace-tab-content design D1).
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import {
  envelope,
  impactData,
  leaderRow,
  memberRow,
  memberUrl,
  overviewData,
} from "@/features/task-management/task-detail/members/member-fixtures.test-helper";
import {
  settingsBody,
  settingsData,
  settingsOptionsHandler,
  settingsUrl,
} from "@/features/task-management/task-detail/settings/settings-fixtures.test-helper";
import {
  OTHER_TASK_ID,
  TASK_ID,
  TASK_NAME,
  getTaskHandler,
  taskData,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import { server } from "@/test/msw-server";

import {
  DETAIL_PATH,
  DETAIL_URL,
  activeTabName,
  answerTask,
  currentRouter,
  currentUrl,
  openAt,
  tabNames,
} from "./task-detail-page.test-helper";

describe("the task detail's workspace tab", () => {
  it("階段小標跟著網址的階段: official, r2 and none are three tabs with three chips", async () => {
    answerTask(taskData());
    openAt(`${DETAIL_URL}&ap_stage=official`);
    await screen.findByRole("heading", { level: 1, name: TASK_NAME });

    // Each address is opened from another page, as a link elsewhere would.
    for (const [url, title] of [
      [`${DETAIL_URL}&ap_stage=r2`, `試標 R2 ${TASK_NAME}`],
      [DETAIL_URL, `詳情 ${TASK_NAME}`],
    ] as const) {
      await act(() => currentRouter().navigate("/dashboard/dashboard"));
      await screen.findByRole("heading", { level: 1, name: "儀表板" });
      await act(() => currentRouter().navigate(url));
      await waitFor(() => {
        expect(activeTabName()).toBe(title);
      });
    }

    const detailTabs = tabNames().filter((name) => name !== "儀表板");
    expect(detailTabs).toHaveLength(3);
    expect(new Set(detailTabs)).toEqual(
      new Set([`正式 ${TASK_NAME}`, `試標 R2 ${TASK_NAME}`, `詳情 ${TASK_NAME}`]),
    );
  });

  it("在任務詳情頁時任務管理是目前位置", async () => {
    answerTask(taskData());

    openAt(DETAIL_URL);
    await screen.findByRole("heading", { level: 1, name: TASK_NAME });

    expect(screen.getByRole("link", { name: "任務管理", current: "page" })).toBeInTheDocument();
    expect(
      screen.getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page"),
    ).toHaveLength(1);
  });
});

describe("two task details open side by side", () => {
  const OTHER_NAME = "新聞情緒標記";
  const MEMBER = memberRow({ name: "林小華" });
  const TAB_A = `詳情 ${TASK_NAME}`;
  const TAB_B = `詳情 ${OTHER_NAME}`;

  /** The address of `taskId`'s detail on sub-tab `tab`. */
  function address(taskId: string, tab: string): string {
    return `${DETAIL_PATH}?task_id=${taskId}&tab=${tab}`;
  }

  /**
   * Opens task A, then the dashboard, then task B, both details on sub-tab
   * `tab`, and goes back to A's tab: A is the first tab and B the third.
   */
  async function openBoth(user: UserEvent, tab: string): Promise<void> {
    server.use(
      getTaskHandler(taskData()).handler,
      getTaskHandler(taskData({ id: OTHER_TASK_ID, name: OTHER_NAME }), OTHER_TASK_ID).handler,
    );
    openAt(address(TASK_ID, tab));
    await screen.findByRole("heading", { level: 1, name: TASK_NAME }, { timeout: 3000 });
    await act(() => currentRouter().navigate("/dashboard/dashboard"));
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    await act(() => currentRouter().navigate(address(OTHER_TASK_ID, tab)));
    await screen.findByRole("heading", { level: 1, name: OTHER_NAME });
    await user.click(screen.getByRole("tab", { name: TAB_A }));
    await screen.findByRole("heading", { level: 1, name: TASK_NAME });
    expect(tabNames()).toEqual([TAB_A, "儀表板", TAB_B]);
  }

  /** Answers both tasks' member lists with the same people; returns every write, by address. */
  function answerMembers(): string[] {
    const written: string[] = [];
    const members = envelope(overviewData([leaderRow(), MEMBER]));
    const record = ({ request }: { request: Request }) => {
      written.push(`${request.method} ${new URL(request.url).pathname}`);
      return HttpResponse.json(envelope(MEMBER));
    };
    for (const taskId of [TASK_ID, OTHER_TASK_ID]) {
      const url = (path: string) => memberUrl(path).replace(TASK_ID, taskId);
      server.use(
        http.get(url("task-member-overview"), () => HttpResponse.json(members)),
        http.get(url(`task-membership-impacts/${MEMBER.id}`), () =>
          HttpResponse.json(envelope(impactData())),
        ),
        http.post(url("task-member-invitations"), record),
        http.delete(url(`task-memberships/${MEMBER.id}`), record),
      );
    }
    return written;
  }

  it("打好的邀請 Email 不帶到另一個任務", async () => {
    const user = userEvent.setup();
    const written = answerMembers();
    await openBoth(user, "member-management");
    await user.type(await screen.findByLabelText("邀請的電子郵件"), "a@example.com");

    await user.click(screen.getByRole("tab", { name: TAB_B }));

    await screen.findByRole("heading", { level: 1, name: OTHER_NAME });
    expect(currentUrl()).toBe(address(OTHER_TASK_ID, "member-management"));
    expect(await screen.findByLabelText("邀請的電子郵件")).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "寄送邀請" }));
    expect(written).toEqual([]);
  });

  it("移除成員的對話不帶到另一個任務", async () => {
    const user = userEvent.setup();
    const written = answerMembers();
    await openBoth(user, "member-management");
    await user.click(await screen.findByRole("button", { name: "移除林小華（標記員）" }));
    await screen.findByRole("alertdialog", { name: "移除林小華（標記員）？" });

    // The dialog covers the tab bar, so the tab is reached by its key.
    await user.keyboard("{Alt>}3{/Alt}");

    await waitFor(() => {
      expect(currentUrl()).toBe(address(OTHER_TASK_ID, "member-management"));
    });
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(await screen.findByRole("heading", { level: 1, name: OTHER_NAME })).toBeInTheDocument();
    expect(await screen.findByText("林小華")).toBeInTheDocument();
    expect(written).toEqual([]);
  });

  it("沒儲存的設定留在自己的任務", async () => {
    const user = userEvent.setup();
    server.use(
      settingsOptionsHandler().handler,
      http.get(settingsUrl("task-settings-options", OTHER_TASK_ID), () =>
        HttpResponse.redirect(settingsUrl("task-settings-options")),
      ),
      http.get(settingsUrl("task-settings-detail"), () => HttpResponse.json(settingsBody())),
      http.get(settingsUrl("task-settings-detail", OTHER_TASK_ID), () =>
        HttpResponse.json(settingsBody(settingsData({ name: OTHER_NAME }))),
      ),
    );
    await openBoth(user, "settings");
    await user.click(await screen.findByRole("button", { name: "編輯基本資料" }));
    const field = screen.getByLabelText(/任務名稱/);
    await user.clear(field);
    await user.type(field, "改過的名稱");

    await user.click(screen.getByRole("tab", { name: TAB_B }));

    expect(await screen.findByRole("button", { name: "編輯基本資料" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: OTHER_NAME })).toBeInTheDocument();
    expect(screen.queryByLabelText(/任務名稱/)).toBeNull();
    expect(screen.queryByText("改過的名稱")).toBeNull();

    await user.click(screen.getByRole("tab", { name: TAB_A }));

    expect(await screen.findByLabelText(/任務名稱/)).toHaveValue("改過的名稱");
    await user.click(screen.getByRole("button", { name: `關閉 ${TAB_A}` }));
    await user.click(await screen.findByRole("button", { name: "取消" }));
    expect(tabNames()).toContain(TAB_A);
    await user.click(screen.getByRole("button", { name: `關閉 ${TAB_A}` }));
    const dialog = await screen.findByRole("alertdialog", { name: "放棄未儲存的變更？" });
    await user.click(within(dialog).getByRole("button", { name: "放棄變更" }));
    await waitFor(() => {
      expect(tabNames()).toEqual(["儀表板", TAB_B]);
    });
  });
});
