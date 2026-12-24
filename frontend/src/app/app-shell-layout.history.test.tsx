/**
 * An entry of the browser's history that is not the active workspace tab's
 * (tab-history-back specs 「不屬於自己頁籤的紀錄留在原地」, 「上一頁與下一頁只走自己
 * 頁籤的紀錄」): the page, the text and the tabs stay as they are.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { TASK_NAME } from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import { DASHBOARD_HREF, TASK_LIST_HREF } from "@/lib/route-paths";
import { server } from "@/test/msw-server";
import {
  CURRENT_SESSION_URL,
  SESSIONS_URL,
  SPEC_MEMBER,
  sessionBody,
  sessionCreatedResponse,
  signedOutHandlers,
} from "@/test/session-fixtures";
import {
  OTHER_NAME,
  A,
  B,
  MEMBERS,
  WORK_LOG,
  SETTINGS,
  LEAVE,
  setScrollY,
  openAt,
  address,
  tabUrls,
  activeId,
  entry,
  tabAt,
  watchHeadings,
  go,
  press,
  titled,
  twoTasks,
  reached,
} from "./tab-history.test-helper";

describe("an entry that is not the active tab's", () => {
  it("別的頁籤的紀錄不動到打到一半的字: nothing is drawn anew, and B's own history still works", async () => {
    await twoTasks();
    const email = await screen.findByLabelText("邀請的電子郵件");
    await userEvent.type(email, "some");
    const headings = watchHeadings();
    const tabs = tabUrls();

    await press(-1);
    await press(-1);

    expect(address()).toBe(B + MEMBERS);
    expect(screen.getByLabelText("邀請的電子郵件")).toBe(email);
    expect(email).toHaveValue("some");
    expect(email).toHaveFocus();
    expect(headings()).toEqual([OTHER_NAME]);
    expect(tabUrls()).toEqual(tabs);
    expect(entry()).toMatchObject({ usr: null, tabId: activeId() });
    expect(entry().idx).toEqual(expect.any(Number));

    // From here on B's own steps, and Back takes them back.
    await userEvent.click(screen.getByRole("tab", { name: "工時紀錄" }));
    await waitFor(() => {
      expect(address()).toBe(B + WORK_LOG);
    });
    await press(-1);
    expect(address()).toBe(B + MEMBERS);
    expect(await screen.findByLabelText("邀請的電子郵件")).toBeVisible();
    expect(tabUrls()).toEqual(tabs);
  });

  it("下一頁也是同一條規則: back and forth, the tabs and the text stay", async () => {
    await twoTasks();
    const email = await screen.findByLabelText("邀請的電子郵件");
    await userEvent.type(email, "some");
    const tabs = tabUrls();

    for (const step of [-1, 1, -1, -1, 1, 1] as const) {
      await press(step);
      expect(address()).toBe(B + MEMBERS);
      expect(tabUrls()).toEqual(tabs);
    }
    expect(screen.getByLabelText("邀請的電子郵件")).toBe(email);
    expect(email).toHaveValue("some");
  });

  it("同一個任務的兩個頁籤: neither inner tab moves", async () => {
    await twoTasks(A + MEMBERS);
    const second = activeId();
    const email = await screen.findByLabelText("邀請的電子郵件");

    await press(-1);

    expect(address()).toBe(A + MEMBERS);
    expect(screen.getByLabelText("邀請的電子郵件")).toBe(email);
    expect(tabUrls()).toEqual([A + WORK_LOG, DASHBOARD_HREF, A + MEMBERS]);
    expect(activeId()).toBe(second);
  });

  it("已關閉的頁籤不會回來", async () => {
    await twoTasks();
    await userEvent.click(screen.getByRole("button", { name: `關閉 詳情 ${TASK_NAME}` }));
    expect(tabUrls()).toEqual([DASHBOARD_HREF, B + MEMBERS]);

    await press(-1);

    expect(screen.getByRole("heading", { level: 1, name: OTHER_NAME })).toBeVisible();
    expect(address()).toBe(B + MEMBERS);
    expect(tabUrls()).toEqual([DASHBOARD_HREF, B + MEMBERS]);
  });

  it("自己的上一個狀態開在另一個頁籤: stays, without a jump or a notice", async () => {
    openAt(A);
    await titled(TASK_NAME);
    await go(A + WORK_LOG);
    const first = activeId();
    await go(DASHBOARD_HREF);
    await titled("儀表板");
    // A's overview opens as a tab of its own, since the first one has left it.
    await go(A);
    await titled(TASK_NAME);
    await userEvent.click(tabAt(0));
    await waitFor(() => {
      expect(activeId()).toBe(first);
    });

    await press(-1);
    await press(-1);
    await press(-1);

    expect(activeId()).toBe(first);
    expect(address()).toBe(A + WORK_LOG);
    expect(tabUrls()).toEqual([A + WORK_LOG, DASHBOARD_HREF, A]);
    expect(screen.queryByText("已切換至既有頁籤")).toBeNull();
  });

  it("關閉的確認開著時帶回別的頁籤: the question stays, and its answer still closes", async () => {
    await twoTasks(B + SETTINGS);
    await userEvent.click(await screen.findByRole("button", { name: "編輯基本資料" }));
    await userEvent.type(screen.getByLabelText(/任務名稱/), "x");
    await userEvent.click(screen.getByRole("button", { name: `關閉 詳情 ${OTHER_NAME}` }));
    const question = await screen.findByRole("alertdialog", { name: LEAVE });

    await press(-1);

    expect(screen.getByRole("alertdialog", { name: LEAVE })).toBe(question);
    await userEvent.click(screen.getByRole("button", { name: "放棄變更" }));
    await waitFor(() => {
      expect(tabUrls()).toEqual([A + WORK_LOG, DASHBOARD_HREF]);
    });
  });

  it("外殼以外的頁面: a mail link opened while signed in is not gone back to", async () => {
    openAt(TASK_LIST_HREF);
    await titled("任務列表");
    await go("/account/verify-email");
    await waitFor(() => {
      expect(screen.queryByRole("tablist", { name: "工作頁籤" })).toBeNull();
    });
    await go(DASHBOARD_HREF);
    await titled("儀表板");

    await press(-1);

    expect(address()).toBe(DASHBOARD_HREF);
    expect(screen.getByRole("heading", { level: 1, name: "儀表板" })).toBeVisible();
    expect(tabUrls()).toEqual([TASK_LIST_HREF, DASHBOARD_HREF]);
  });

  it("登入前看過的頁面: neither the register page nor the sign-in page comes back", async () => {
    server.use(
      ...signedOutHandlers(),
      http.post(SESSIONS_URL, () => sessionCreatedResponse(SPEC_MEMBER)),
    );
    openAt("/account/login");
    await screen.findByRole("region", { name: "登入" });
    await go("/account/register");
    await go("/account/login");
    await userEvent.type(
      await screen.findByRole("textbox", { name: /電子郵件/ }),
      SPEC_MEMBER.email,
    );
    await userEvent.type(screen.getByLabelText("密碼"), "Passw0rd-1396");
    server.use(http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(SPEC_MEMBER))));
    await userEvent.click(screen.getByRole("button", { name: "登入" }));
    await titled("儀表板");
    const headings = watchHeadings();

    await press(-1);
    await press(-1);

    expect(address()).toBe(DASHBOARD_HREF);
    expect(headings()).toEqual(["儀表板"]);
    expect(tabUrls()).toEqual([DASHBOARD_HREF]);
  });

  it("puts the scroll back to where the shell had it, though the browser has moved it", async () => {
    const scrollTo = vi.fn();
    await twoTasks();
    window.scrollTo = scrollTo;
    setScrollY(600);
    window.dispatchEvent(new Event("scroll"));
    reached.scrollsTo = 40;

    await press(-1);

    expect(scrollTo).toHaveBeenLastCalledWith(0, 600);
  });

  it("leaves the page and the text alone when the browser refuses the write", async () => {
    await twoTasks();
    const email = await screen.findByLabelText("邀請的電子郵件");
    await userEvent.type(email, "some");
    const refused = vi.spyOn(window.history, "replaceState").mockImplementation(() => {
      throw new DOMException("too many calls", "SecurityError");
    });

    await press(-1);

    expect(refused).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("邀請的電子郵件")).toBe(email);
    expect(email).toHaveValue("some");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(OTHER_NAME);
  });
});
