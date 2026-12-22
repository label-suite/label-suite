/**
 * The basics section: view, edit and save (ui-design §元件樹 BasicInfoSection,
 * §影響確認, §儲存的狀態; spec task-settings 「基本資料的編輯只改得到存著的欄位」
 * 「改了任務類型的儲存先在影響確認對話框確認」「儲存的結果在區塊內呈現並以錯誤代碼
 * 選文字」). MSW answers the writes and only drives the screen states.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TaskDetailData, TaskSettingsDetailData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { server } from "@/test/msw-server";

import { OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import { TASK_ID, taskData } from "../../task-detail-fixtures.test-helper";
import { SettingsContext } from "../settings-context";
import { pruneSettingsEdits, settingsEditKey } from "../settings-edit-store";
import {
  REVISION,
  basicInfoHandler,
  impactHandler,
  settingsData,
  settingsError,
} from "../settings-fixtures.test-helper";
import { SettingsLeaveDialog } from "../settings-leave-dialog";
import { useSettingsLeave } from "../use-settings-leave";
import { BasicInfoSection } from "./basic-info-section";

const KEY = settingsEditKey("tab-1", TASK_ID);

interface HarnessProps {
  task: TaskDetailData;
  detail: TaskSettingsDetailData;
  notify: () => void;
  onAccessLoss: () => void;
}

function Harness({ task, detail, notify, onAccessLoss }: HarnessProps) {
  const leave = useSettingsLeave(KEY);
  return (
    <SettingsContext
      value={{
        task,
        detail,
        options: OPTIONS_ZH,
        editKey: KEY,
        guardLeave: leave.guardLeave,
        onAccessLoss,
        notify,
      }}
    >
      <BasicInfoSection />
      <SettingsLeaveDialog {...leave.dialog} />
    </SettingsContext>
  );
}

function renderSection(
  detail: TaskSettingsDetailData = settingsData(),
  task: TaskDetailData = taskData(),
) {
  const notify = vi.fn();
  const onAccessLoss = vi.fn();
  render(
    <QueryClientProvider client={createQueryClient()}>
      <Harness task={task} detail={detail} notify={notify} onAccessLoss={onAccessLoss} />
    </QueryClientProvider>,
  );
  return { notify, onAccessLoss, user: userEvent.setup() };
}

function nameField(): HTMLElement {
  return screen.getByLabelText(/任務名稱/);
}

afterEach(() => {
  pruneSettingsEdits([]);
});

describe("BasicInfoSection", () => {
  it("draws the view in the basics card with 編輯", () => {
    renderSection();

    const card = screen.getByRole("tabpanel");
    expect(within(card).getByRole("heading", { level: 2, name: "基本資料" })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "編輯基本資料" })).toBeInTheDocument();
    expect(within(card).getAllByTestId("settings-row")).toHaveLength(6);
  });

  it("disables 編輯 once the task left its draft, and pressing it does nothing", async () => {
    const { user } = renderSection(
      settingsData(),
      taskData({ status: "official_run_in_progress" }),
    );
    const edit = screen.getByRole("button", { name: "編輯基本資料" });

    expect(edit).toHaveAccessibleDescription("任務已離開草稿狀態");
    await user.click(edit);
    expect(screen.queryByRole("button", { name: "儲存" })).toBeNull();
  });

  it("沒改過就按取消不問: back to the view, focus on 編輯", async () => {
    const { user } = renderSection();

    await user.click(screen.getByRole("button", { name: "編輯基本資料" }));
    await user.click(screen.getByRole("button", { name: "取消" }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("button", { name: "編輯基本資料" })).toHaveFocus();
  });

  it("名稱空白按儲存被擋: nothing sent, the message, focus and aria-invalid; typing clears it", async () => {
    const write = basicInfoHandler();
    server.use(write.handler);
    const { user } = renderSection();

    await user.click(screen.getByRole("button", { name: "編輯基本資料" }));
    await user.clear(nameField());
    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(screen.getByText("請輸入任務名稱")).toBeInTheDocument();
    expect(nameField()).toHaveFocus();
    expect(nameField()).toHaveAttribute("aria-invalid", "true");
    expect(write.requests()).toHaveLength(0);

    await user.type(nameField(), "新");
    expect(screen.queryByText("請輸入任務名稱")).toBeNull();
  });

  it("清單標題那一欄的角色不能改成輸出: stopped with a line under the table", async () => {
    const write = basicInfoHandler();
    server.use(write.handler);
    const { user } = renderSection(settingsData({ listTitle: "channel" }));

    await user.click(screen.getByRole("button", { name: "編輯基本資料" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "角色：channel" }), "output");
    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(
      screen.getByText("清單標題使用的欄位「channel」不能改成 Output 或不使用"),
    ).toBeInTheDocument();
    expect(write.requests()).toHaveLength(0);
  });

  it("只改名稱不問 and 儲存成功回到檢視並通知", async () => {
    const saved = settingsData({ name: "新名稱", revision: "r2" });
    const write = basicInfoHandler(saved);
    const impact = impactHandler();
    server.use(write.handler, impact.handler);
    const { notify, user } = renderSection();

    await user.click(screen.getByRole("button", { name: "編輯基本資料" }));
    await user.clear(nameField());
    await user.type(nameField(), "新名稱");
    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "編輯基本資料" })).toHaveFocus();
    });
    expect(impact.requests()).toHaveLength(0);
    expect(write.requests()[0]?.body).toMatchObject({
      revision: REVISION,
      name: "新名稱",
      acknowledgeResets: false,
      threadFields: null,
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "success", message: "基本資料已更新" }),
    );
  });

  it("改任務類型後儲存要先確認影響, 影響確認選取消回到編輯, then saves after 儲存並重設", async () => {
    const write = basicInfoHandler();
    const impact = impactHandler([{ setting: "samplingValue", current: 30, after: 18 }]);
    server.use(write.handler, impact.handler);
    const { user } = renderSection();

    await user.click(screen.getByRole("button", { name: "編輯基本資料" }));
    await user.click(screen.getByRole("checkbox", { name: "生成" }));
    await user.click(screen.getByRole("button", { name: "儲存" }));

    const dialog = await screen.findByRole("alertdialog", { name: "儲存會重設抽樣設定" });
    expect(within(dialog).getAllByRole("row")[1]).toHaveTextContent(
      "每回合抽樣筆數每回合 30 筆每回合 18 筆",
    );
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    expect(write.requests()).toHaveLength(0);
    expect(screen.getByRole("button", { name: "儲存" })).toHaveFocus();
    expect(screen.getByRole("checkbox", { name: "生成" })).not.toBeChecked();

    await user.click(screen.getByRole("button", { name: "儲存" }));
    await user.click(await screen.findByRole("button", { name: "儲存並重設" }));

    await waitFor(() => {
      expect(write.requests()).toHaveLength(1);
    });
    expect(write.requests()[0]?.body).toMatchObject({
      categories: ["classification"],
      outputTypes: ["single_label"],
      acknowledgeResets: true,
    });
  });

  it("names the thresholds from the settings options, a type just chosen included", async () => {
    server.use(
      impactHandler([
        { setting: "agreementThreshold", outputType: "multi_label", current: 0.9, after: 0.8 },
      ]).handler,
    );
    const { user } = renderSection();

    await user.click(screen.getByRole("button", { name: "編輯基本資料" }));
    await user.click(screen.getByRole("radio", { name: "多標籤" }));
    await user.click(screen.getByRole("button", { name: "儲存" }));

    const dialog = await screen.findByRole("alertdialog", { name: "儲存會重設抽樣設定" });
    expect(within(dialog).getAllByRole("row")[1]).toHaveTextContent("多標籤 目標門檻0.900.80");
  });

  it("試算之後設定又變了就再問一次", async () => {
    const write = basicInfoHandler(
      settingsError(409, "TASK_SETTINGS_RESET_UNCONFIRMED"),
      settingsData(),
    );
    const impact = impactHandler(
      [{ setting: "samplingValue", current: 30, after: 18 }],
      [{ setting: "samplingValue", current: 30, after: 12 }],
    );
    server.use(write.handler, impact.handler);
    const { user } = renderSection();

    await user.click(screen.getByRole("button", { name: "編輯基本資料" }));
    await user.click(screen.getByRole("checkbox", { name: "生成" }));
    await user.click(screen.getByRole("button", { name: "儲存" }));
    await user.click(await screen.findByRole("button", { name: "儲存並重設" }));

    const again = await screen.findByRole("alertdialog", { name: "儲存會重設抽樣設定" });
    expect(within(again).getAllByRole("row")[1]).toHaveTextContent("每回合 12 筆");
    expect(impact.requests()).toHaveLength(2);
  });

  it("沒有值會被重設時照樣問", async () => {
    server.use(basicInfoHandler().handler, impactHandler([]).handler);
    const { user } = renderSection();

    await user.click(screen.getByRole("button", { name: "編輯基本資料" }));
    await user.click(screen.getByRole("radio", { name: "多標籤" }));
    await user.click(screen.getByRole("button", { name: "儲存" }));

    const dialog = await screen.findByRole("alertdialog", { name: "儲存會改變標記預覽" });
    expect(within(dialog).queryByRole("table")).toBeNull();
  });

  it("平台擋下的驗證錯誤顯示在欄位下", async () => {
    server.use(
      basicInfoHandler(
        settingsError(400, "TASK_SETTINGS_INVALID", "CANARY", [
          { location: "body", field: "name", code: "blank", message: "CANARY" },
        ]),
      ).handler,
    );
    const { user } = renderSection();

    await user.click(screen.getByRole("button", { name: "編輯基本資料" }));
    await user.type(nameField(), "x");
    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await screen.findByText("請輸入任務名稱")).toBeInTheDocument();
    expect(nameField()).toHaveAttribute("aria-invalid", "true");
    expect(document.body.textContent).not.toContain("CANARY");
  });

  it("內容過時時停用儲存直到放棄", async () => {
    server.use(basicInfoHandler(settingsError(409, "TASK_SETTINGS_CONFLICT")).handler);
    const { user } = renderSection();

    await user.click(screen.getByRole("button", { name: "編輯基本資料" }));
    await user.type(nameField(), "x");
    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("這個區塊在你編輯時已經被更新");
    expect(screen.getByRole("button", { name: "儲存" })).toHaveAttribute("aria-disabled", "true");
    expect(nameField()).toHaveValue(`${settingsData().name}x`);
  });

  it("途中任務離開草稿: back to the view with an error notice", async () => {
    server.use(basicInfoHandler(settingsError(409, "TASK_NOT_DRAFT")).handler);
    const { notify, user } = renderSection();

    await user.click(screen.getByRole("button", { name: "編輯基本資料" }));
    await user.type(nameField(), "x");
    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "error",
          message: "任務已經不是草稿，這個區塊不能再改，這次的變更沒有儲存。",
        }),
      );
    });
    expect(screen.queryByRole("button", { name: "儲存" })).toBeNull();
  });

  it("儲存時失去權限: the page takes over", async () => {
    server.use(basicInfoHandler(settingsError(403, "PERMISSION_DENIED")).handler);
    const { onAccessLoss, user } = renderSection();

    await user.click(screen.getByRole("button", { name: "編輯基本資料" }));
    await user.type(nameField(), "x");
    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(onAccessLoss).toHaveBeenCalledOnce();
    });
  });

  it("取消編輯會還原對話串設定: discard, then the stored mapping comes back", async () => {
    const thread = {
      column: "turns",
      text: "utterance",
      speaker: null,
      turnId: null,
      replyTo: null,
    };
    const { user } = renderSection(settingsData({ threadFields: thread }));

    await user.click(screen.getByRole("button", { name: "編輯基本資料" }));
    await user.click(screen.getByRole("checkbox", { name: "以對話串呈現此輸入欄位" }));
    await user.click(screen.getByRole("button", { name: "取消" }));
    await user.click(await screen.findByRole("button", { name: "放棄變更" }));
    await user.click(screen.getByRole("button", { name: "編輯基本資料" }));

    expect(screen.getByRole("checkbox", { name: "以對話串呈現此輸入欄位" })).toBeChecked();
  });

  it("停留很久之後按取消一樣先問: after 10 minutes, 取消 still asks and 放棄變更 returns to the view", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderSection();

      await user.click(screen.getByRole("button", { name: "編輯基本資料" }));
      await user.type(nameField(), "改");
      vi.advanceTimersByTime(10 * 60 * 1000);
      await user.click(screen.getByRole("button", { name: "取消" }));

      const dialog = await screen.findByRole("alertdialog", { name: "放棄未儲存的變更？" });
      await user.click(within(dialog).getByRole("button", { name: "放棄變更" }));

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "編輯基本資料" })).toHaveFocus();
      });
      expect(screen.queryByLabelText(/任務名稱/)).toBeNull();
      expect(screen.getAllByTestId("settings-row")).toHaveLength(6);
    } finally {
      vi.useRealTimers();
    }
  });
});
