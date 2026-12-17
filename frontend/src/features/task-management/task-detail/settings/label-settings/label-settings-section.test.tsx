/**
 * The label settings section: view, edit and save (ui-design §元件樹
 * LabelSettingsSection; spec task-settings 「標記設定的編輯與新增任務第二步同構
 * 且只有一個送出入口」「儲存的結果在區塊內呈現並以錯誤代碼選文字」). MSW answers
 * the save and only drives the screen states.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { server } from "@/test/msw-server";

import { taskConfigCatalog } from "../../../task-new/label-config/validate-task-config";
import { OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import { TASK_ID, taskData } from "../../task-detail-fixtures.test-helper";
import { SettingsContext } from "../settings-context";
import { pruneSettingsEdits, settingsEditKey } from "../settings-edit-store";
import {
  REVISION,
  impactHandler,
  labelConfigHandler,
  settingsData,
} from "../settings-fixtures.test-helper";
import { SettingsLeaveDialog } from "../settings-leave-dialog";
import { useSettingsLeave } from "../use-settings-leave";
import { labelConfigText, labelValuesOf } from "./label-settings-form";
import { LabelSettingsSection } from "./label-settings-section";

const KEY = settingsEditKey("tab-1", TASK_ID);
const DETAIL = settingsData();
const CATALOG = taskConfigCatalog(OPTIONS_ZH);
const STORED_TEXT = labelConfigText(labelValuesOf(DETAIL, CATALOG), DETAIL, CATALOG, "yaml");

function Harness({ notify }: { notify: () => void }) {
  const leave = useSettingsLeave(KEY);
  return (
    <SettingsContext
      value={{
        task: taskData(),
        detail: DETAIL,
        options: OPTIONS_ZH,
        editKey: KEY,
        guardLeave: leave.guardLeave,
        onAccessLoss: vi.fn(),
        notify,
      }}
    >
      <LabelSettingsSection />
      <SettingsLeaveDialog {...leave.dialog} />
    </SettingsContext>
  );
}

function renderSection() {
  const notify = vi.fn();
  render(
    <QueryClientProvider client={createQueryClient()}>
      <Harness notify={notify} />
    </QueryClientProvider>,
  );
  return { notify, user: userEvent.setup() };
}

function textBox(): HTMLElement {
  return screen.getByRole("textbox", { name: "YAML / JSON 設定" });
}

async function replaceText(user: UserEvent, text: string) {
  await user.clear(textBox());
  await user.click(textBox());
  await user.paste(text);
}

afterEach(() => {
  pruneSettingsEdits([]);
});

describe("LabelSettingsSection", () => {
  it("draws the view in the label settings card with 編輯", () => {
    renderSection();

    const card = screen.getByRole("tabpanel");
    expect(within(card).getByRole("heading", { level: 2, name: "標記設定" })).toBeInTheDocument();
    expect(within(card).getAllByTestId("settings-row")).toHaveLength(4);
  });

  it("沒套用就儲存會被擋: nothing sent, the notice says to apply first", async () => {
    const write = labelConfigHandler();
    server.use(write.handler);
    const { notify, user } = renderSection();

    await user.click(screen.getByRole("button", { name: "編輯標記設定" }));
    await replaceText(user, STORED_TEXT.replace("退款", "退貨"));
    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(write.requests()).toHaveLength(0);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "設定內容改過還沒套用，請先按「套用」再按「儲存」。",
      }),
    );
    expect(textBox()).toBeInTheDocument();
  });

  it("[03-03-S339] applies then saves the whole config with no impact check, keeping the stored file name", async () => {
    const write = labelConfigHandler(settingsData({ revision: "r2" }));
    const impact = impactHandler();
    server.use(write.handler, impact.handler);
    const { notify, user } = renderSection();

    await user.click(screen.getByRole("button", { name: "編輯標記設定" }));
    await replaceText(user, STORED_TEXT.replace("退款", "退貨"));
    await user.click(await screen.findByRole("button", { name: "套用" }));
    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "編輯標記設定" })).toHaveFocus();
    });
    const body = write.requests()[0]?.body;
    expect(body).toMatchObject({ revision: REVISION, configFileName: null });
    expect(JSON.stringify(body)).toContain("退貨");
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "success", message: "標記設定已更新" }),
    );
    expect(impact.requests()).toHaveLength(0);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("sends an applied upload's file name", async () => {
    const write = labelConfigHandler();
    server.use(write.handler);
    const { user } = renderSection();

    await user.click(screen.getByRole("button", { name: "編輯標記設定" }));
    const input = document.querySelector<HTMLInputElement>("input[type='file']");
    if (input === null) throw new Error("no file input");
    await user.upload(input, new File([STORED_TEXT.replace("物流", "配送")], "labels.yaml"));
    await waitFor(() => {
      expect(
        screen.getByRole<HTMLTextAreaElement>("textbox", { name: "YAML / JSON 設定" }).value,
      ).toContain("配送");
    });
    await user.click(await screen.findByRole("button", { name: "套用" }));
    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(write.requests()[0]?.body).toMatchObject({ configFileName: "labels.yaml" });
    });
  });

  it("放棄變更回到檢視狀態: a loaded template counts as a change", async () => {
    const { user } = renderSection();

    await user.click(screen.getByRole("button", { name: "編輯標記設定" }));
    await user.click(screen.getByRole("button", { name: "套用預設範本：自由文字" }));
    await user.click(screen.getByRole("button", { name: "取消" }));
    await user.click(await screen.findByRole("button", { name: "放棄變更" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "編輯標記設定" })).toHaveFocus();
    });
    expect(screen.queryByRole("textbox", { name: "YAML / JSON 設定" })).toBeNull();
  });
});
