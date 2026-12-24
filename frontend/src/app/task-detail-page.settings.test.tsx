/**
 * The settings tab through the real router, guards and signed-in shell
 * (task-settings-edit task 3.6; design D12, D15; spec workspace-tabs 「關閉有未
 * 儲存變更的頁籤時沿用該頁的確認對話」, task-settings 「一次只編一個區塊且有未
 * 儲存變更時先在頁內問」 for tabs, the breadcrumb and the sidebar, and
 * frontend-i18n 「設定分頁跟著介面語言切換」). MSW only drives the screen
 * states; whether a write is allowed is the backend's business.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getWorkspaceTabsSnapshot } from "@/features/app-shell";
import {
  TASK_NAME,
  taskData,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import {
  jsonFile,
  stubDatasetWorkers,
} from "@/features/task-management/task-detail/settings/basic-info/basic-info.test-helper";
import {
  basicInfoHandler,
  datasetHandler,
  detailHandler,
  settingsData,
  settingsError,
  settingsOptionsHandler,
} from "@/features/task-management/task-detail/settings/settings-fixtures.test-helper";
import { finishAll } from "@/features/task-management/task-new/dataset/worker-stand-in.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import { signedOutHandlers } from "@/test/session-fixtures";

import {
  DETAIL_URL,
  LIST_PATH,
  answerTask,
  currentUrl,
  openAt,
  tabNames,
} from "./task-detail-page.test-helper";

const SETTINGS_URL = `${DETAIL_URL}&tab=settings`;
const DETAIL_TAB = `詳情 ${TASK_NAME}`;
const LEAVE = "放棄未儲存的變更？";

function detailTab() {
  return getWorkspaceTabsSnapshot().state.tabs.find((tab) => tab.display.kind === "taskDetail");
}

/** Opens the settings tab and puts the basics in edit; returns the name field. */
async function editBasics(user: UserEvent): Promise<HTMLElement> {
  openAt(SETTINGS_URL);
  // The first page of a run also loads the lazy route and its texts; give it time.
  await user.click(await screen.findByRole("button", { name: "編輯基本資料" }, { timeout: 3000 }));
  return screen.getByLabelText(/任務名稱/);
}

async function rename(user: UserEvent, name: string): Promise<HTMLElement> {
  const field = await editBasics(user);
  await user.clear(field);
  await user.type(field, name);
  return field;
}

beforeEach(() => {
  answerTask(taskData());
  server.use(detailHandler(settingsData()).handler, settingsOptionsHandler().handler);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the settings tab in the shell", () => {
  it("關閉有未儲存變更的頁籤: the same dialog; 取消 keeps it, 放棄變更 closes it", async () => {
    const user = userEvent.setup();
    await rename(user, "改過的名稱");
    expect(detailTab()?.unsaved).toBe(true);

    await user.click(screen.getByRole("button", { name: `關閉 ${DETAIL_TAB}` }));
    const dialog = await screen.findByRole("alertdialog", { name: LEAVE });
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    expect(tabNames()).toContain(DETAIL_TAB);
    expect(screen.getByLabelText(/任務名稱/)).toHaveValue("改過的名稱");

    await user.click(screen.getByRole("button", { name: `關閉 ${DETAIL_TAB}` }));
    await user.click(await screen.findByRole("button", { name: "放棄變更" }));
    await waitFor(() => {
      expect(detailTab()).toBeUndefined();
    });
  });

  it("closes without a question after 編輯 with nothing changed", async () => {
    const user = userEvent.setup();
    await editBasics(user);
    expect(detailTab()?.unsaved).toBe(false);

    await user.click(screen.getByRole("button", { name: `關閉 ${DETAIL_TAB}` }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() => {
      expect(detailTab()).toBeUndefined();
    });
  });

  it("點側欄不問且切回時內容還在", async () => {
    const user = userEvent.setup();
    await rename(user, "改到一半");

    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    expect(screen.queryByRole("alertdialog")).toBeNull();

    await user.click(screen.getByRole("tab", { name: DETAIL_TAB }));
    expect(await screen.findByLabelText(/任務名稱/)).toHaveValue("改到一半");
  });

  it("切到別的頁籤再回來: the new file, its half-done classification, the review and its document are all there", async () => {
    const workers = stubDatasetWorkers();
    server.use(datasetHandler().handler);
    const user = userEvent.setup();
    await editBasics(user);
    await screen.findByText("complaints.json");
    const records = [
      { id: "n-1", message: "一", channel: "app", intent: "" },
      { id: "n-2", message: "二", channel: "web", intent: "" },
    ];
    const [files] = document.querySelectorAll<HTMLInputElement>("input[type='file']");
    if (files === undefined) throw new Error("no file input");
    await user.upload(files, jsonFile("b.json", records));
    await act(async () => {
      await finishAll(workers);
    });
    const kind = (column: string) => screen.getByRole("combobox", { name: `${column} 的分類` });
    await user.selectOptions(kind("id"), "other");
    await user.selectOptions(kind("message"), "public");
    await user.click(screen.getByRole("radio", { name: "有，相關欄位都已標成受保護" }));
    await user.type(screen.getByRole("textbox", { name: "審查依據" }), "逐筆看過");
    await user.upload(
      screen.getByTestId("review-evidence-input"),
      new File(["%PDF-1.4"], "review.pdf", { type: "application/pdf" }),
    );

    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.queryByText("review.pdf")).toBeNull();
    await user.click(screen.getByRole("tab", { name: DETAIL_TAB }));

    expect(await screen.findByTestId("dataset-file-row")).toHaveTextContent("b.json");
    expect(screen.getAllByTestId("imported-file-row")).toHaveLength(2);
    expect(kind("id")).toHaveValue("other");
    expect(kind("message")).toHaveValue("public");
    expect(kind("channel")).toHaveValue("");
    expect(screen.getByRole("radio", { name: "有，相關欄位都已標成受保護" })).toBeChecked();
    expect(screen.getByRole("textbox", { name: "審查依據" })).toHaveValue("逐筆看過");
    expect(screen.getByText("review.pdf")).toBeInTheDocument();
  });

  it("點麵包屑離開也用頁內對話框: 取消 stays, 放棄變更 goes to the task list", async () => {
    const user = userEvent.setup();
    await rename(user, "改過");
    const crumbs = screen.getByRole("navigation", { name: "頁面路徑" });

    await user.click(within(crumbs).getByRole("link", { name: "任務管理" }));
    await user.click(await screen.findByRole("button", { name: "取消" }));
    expect(currentUrl()).toBe(SETTINGS_URL);

    await user.click(within(crumbs).getByRole("link", { name: "任務管理" }));
    await user.click(await screen.findByRole("button", { name: "放棄變更" }));
    await waitFor(() => {
      expect(currentUrl()).toBe(LIST_PATH);
    });
  });

  it("有未儲存變更時切分頁先問且焦點落在目的分頁", async () => {
    const user = userEvent.setup();
    await rename(user, "改過");

    await user.click(screen.getByRole("tab", { name: "工時紀錄" }));
    await user.click(await screen.findByRole("button", { name: "放棄變更" }));

    await waitFor(() => {
      expect(currentUrl()).toBe(`${DETAIL_URL}&tab=work-log`);
    });
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "工時紀錄" })).toHaveFocus();
    });
  });

  it("讀取 403 時換成無權限面板，草稿被清掉", async () => {
    const user = userEvent.setup();
    await rename(user, "改過");
    answerTask("PERMISSION_DENIED");
    server.use(detailHandler(settingsError(403, "PERMISSION_DENIED")).handler);

    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    await user.click(screen.getByRole("tab", { name: DETAIL_TAB }));

    expect(
      await screen.findByRole("heading", { level: 2, name: "無權限檢視此任務" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "重試" })).toBeNull();
    await waitFor(() => {
      expect(detailTab()?.unsaved).toBe(false);
    });
  });

  it("goes to sign-in when the session is over at a save, instead of saying it failed", async () => {
    // Signed in, the browser has the session's cookie; the HTTP boundary goes by it.
    vi.spyOn(document, "cookie", "get").mockReturnValue("__Host-ls_csrf=session-1");
    const user = userEvent.setup();
    server.use(datasetHandler().handler);
    await rename(user, "改過的名稱");
    // Without its dataset the basics are refused on the page and nothing is sent.
    await screen.findByText("complaints.json");
    server.use(
      ...signedOutHandlers(),
      basicInfoHandler(settingsError(401, "AUTH_REQUIRED")).handler,
    );

    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(currentUrl()).toBe("/account/login");
    });
    expect(getWorkspaceTabsSnapshot().state.tabs).toEqual([]);
    vi.restoreAllMocks();
  });

  it("設定分頁跟著介面語言切換: the navigation, the card and the dialog in English", async () => {
    const user = userEvent.setup();
    await rename(user, "改過");

    await act(async () => {
      await changeInterfaceLanguage("en");
    });
    expect(
      await screen.findByRole("heading", { level: 2, name: "Task basics" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tablist", { name: "Settings sections" })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Label settings" }));

    const dialog = await screen.findByRole("alertdialog", { name: "Discard unsaved changes?" });
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Discard changes" })).toBeInTheDocument();
  });
});
