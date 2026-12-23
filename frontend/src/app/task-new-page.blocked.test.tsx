/**
 * New Task when the create cell is closed (spec task-creation 「沒有建立任務權限的人
 * 被帶回任務列表」「已開著的新增任務頁籤失權時在頁籤內顯示無權限」「建立選項讀取失敗時
 * 顯示可重試的面板」; spec task-list 「邊界：被權限矩陣帶回的那一頁也擋下他」;
 * task-new-basics design 決策 5). MSW only drives the screen states.
 */
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http } from "msw";
import { describe, expect, it } from "vitest";

import {
  OPTIONS_URL,
  optionsErrorResponse,
} from "@/features/task-management/task-new/task-new-fixtures.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import { SAMPLE_ADMIN, signedInHandler } from "@/test/session-fixtures";

import {
  BLOCKED_DESCRIPTION,
  BLOCKED_TITLE,
  CREATE_NOTICE,
  DASHBOARD_PATH,
  LIST_PATH,
  NEW_PATH,
  VIEW_NOTICE,
  createClosed,
  currentPath,
  currentUrl,
  openAt,
  stepOne,
  tabNames,
  viewClosed,
} from "./task-new-page.test-helper";

/** Opens New Task, types a name, then switches to the dashboard tab. */
async function fillThenLeave(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  openAt(NEW_PATH);
  await user.type(await stepOne(), "情感分類");
  await user.click(screen.getByRole("link", { name: "儀表板" }));
  await screen.findByRole("heading", { level: 1, name: "儀表板" });
}

describe("a new tab without the create cell", () => {
  it("沒有權限的人進不來: back on the task list with the notice once, no New Task tab", async () => {
    createClosed();
    const router = openAt(NEW_PATH);

    expect(await screen.findByText(CREATE_NOTICE)).toBeInTheDocument();
    expect(currentUrl()).toBe(LIST_PATH);
    expect(router.state.historyAction).toBe("REPLACE");
    expect(tabNames()).toEqual(["任務列表"]);
    expect(screen.queryByRole("list", { name: "建立步驟" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "任務名稱" })).toBeNull();
  });

  it("角色設定關掉建立新任務那一格的系統管理員也進不來", async () => {
    server.use(signedInHandler(SAMPLE_ADMIN));
    createClosed();
    const router = openAt(DASHBOARD_PATH);
    await screen.findByRole("heading", { level: 1, name: "儀表板" });

    await act(async () => {
      await router.navigate(NEW_PATH);
    });

    expect(await screen.findByText(CREATE_NOTICE)).toBeInTheDocument();
    expect(currentPath()).toBe(LIST_PATH);
  });

  it("英文介面被帶回任務列表的說明", async () => {
    await changeInterfaceLanguage("en");
    createClosed();
    openAt(NEW_PATH);

    expect(
      await screen.findByText("You don't have permission to create tasks."),
    ).toBeInTheDocument();
  });

  it("重新整理後說明不再出現", async () => {
    createClosed();
    const first = openAt(NEW_PATH);
    await screen.findByText(CREATE_NOTICE);
    first.dispose();
    document.body.innerHTML = "";

    openAt(currentUrlOf(first));

    await screen.findByRole("heading", { level: 1, name: "任務列表" });
    expect(screen.queryByText(CREATE_NOTICE)).toBeNull();
    expect(window.location.search).toBe("");
  });

  it("邊界：被權限矩陣帶回的那一頁也擋下他: lands on the dashboard with only the list notice", async () => {
    createClosed();
    viewClosed();
    openAt(NEW_PATH);

    expect(await screen.findByText(VIEW_NOTICE)).toBeInTheDocument();
    await waitFor(() => {
      expect(currentPath()).toBe(DASHBOARD_PATH);
    });
    expect(screen.queryByText(CREATE_NOTICE)).toBeNull();
  });
});

describe("an open tab without the create cell", () => {
  it("切回時沒有權限: the tab stays and shows the blocked screen", async () => {
    const user = userEvent.setup();
    await fillThenLeave(user);
    createClosed();

    await user.click(screen.getByRole("tab", { name: "新增任務" }));

    expect(await screen.findByRole("heading", { level: 1, name: BLOCKED_TITLE })).toBeVisible();
    expect(screen.getByText(BLOCKED_DESCRIPTION)).toBeVisible();
    expect(screen.getByRole("link", { name: "回任務列表" })).toBeVisible();
    expect(screen.queryByRole("list", { name: "建立步驟" })).toBeNull();
    expect(screen.queryByRole("button", { name: "下一步" })).toBeNull();
    expect(tabNames()).toEqual(["新增任務", "儀表板"]);
    expect(currentPath()).toBe(NEW_PATH);
  });

  it("切回已載入過的頁籤時發現失去權限: the kept step one first, then the blocked screen", async () => {
    const user = userEvent.setup();
    await fillThenLeave(user);
    server.use(
      http.get(OPTIONS_URL, async () => {
        await delay(50);
        return optionsErrorResponse("PERMISSION_DENIED", 403);
      }),
    );

    await user.click(screen.getByRole("tab", { name: "新增任務" }));

    expect(await stepOne()).toHaveValue("情感分類");
    expect(await screen.findByRole("heading", { level: 1, name: BLOCKED_TITLE })).toBeVisible();
    expect(tabNames()).toEqual(["新增任務", "儀表板"]);
  });

  it("還沒讀完就切走再切回: a tab left before its first result stays on the blocked screen", async () => {
    const user = userEvent.setup();
    let answer: () => void = () => undefined;
    const reading = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      http.get(OPTIONS_URL, async () => {
        await reading;
        return optionsErrorResponse("PERMISSION_DENIED", 403);
      }),
    );
    const router = openAt(DASHBOARD_PATH);
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    await act(async () => {
      await router.navigate(NEW_PATH);
    });
    await screen.findByRole("tab", { name: "新增任務", selected: true });
    await user.click(screen.getByRole("tab", { name: "儀表板" }));
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    createClosed();
    answer();

    await user.click(screen.getByRole("tab", { name: "新增任務" }));

    expect(await screen.findByRole("heading", { level: 1, name: BLOCKED_TITLE })).toBeVisible();
    expect(currentPath()).toBe(NEW_PATH);
    expect(tabNames()).toEqual(["儀表板", "新增任務"]);
    expect(screen.queryByText(CREATE_NOTICE)).toBeNull();
  });

  it("點回任務列表", async () => {
    const user = userEvent.setup();
    await fillThenLeave(user);
    createClosed();
    await user.click(screen.getByRole("tab", { name: "新增任務" }));

    await user.click(await screen.findByRole("link", { name: "回任務列表" }));

    await waitFor(() => {
      expect(currentPath()).toBe(LIST_PATH);
    });
  });

  it("切回時讀取失敗仍保留內容", async () => {
    const user = userEvent.setup();
    await fillThenLeave(user);
    server.use(http.get(OPTIONS_URL, () => optionsErrorResponse("DATABASE_UNAVAILABLE", 503)));

    await user.click(screen.getByRole("tab", { name: "新增任務" }));

    expect(await stepOne()).toHaveValue("情感分類");
    await act(async () => {
      await delay(20);
    });
    expect(screen.queryByText("新增任務載入失敗")).toBeNull();
    expect(screen.getByRole("textbox", { name: "任務名稱" })).toHaveValue("情感分類");
  });
});

/** The URL the router was on. */
function currentUrlOf(router: ReturnType<typeof openAt>): string {
  return `${router.state.location.pathname}${router.state.location.search}`;
}
