/**
 * The basics section: view, edit and save (ui-design §元件樹 BasicInfoSection,
 * §影響確認, §儲存的狀態; spec task-settings 「基本資料的編輯只改得到存著的欄位」
 * 「改了任務類型的儲存先在影響確認對話框確認」「儲存的結果在區塊內呈現並以錯誤代碼
 * 選文字」). MSW answers the writes and only drives the screen states.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TaskDetailData, TaskSettingsDetailData } from "@/api/generated/label-suite.schemas";
import { server } from "@/test/msw-server";

import { taskData } from "../../task-detail-fixtures.test-helper";
import { pruneSettingsEdits } from "../settings-edit-store";
import {
  REVISION,
  basicInfoHandler,
  impactHandler,
  settingsData,
  settingsError,
} from "../settings-fixtures.test-helper";
import { classifyFile, jsonFile, renderBasics, roleSelect } from "./basic-info.test-helper";

/** The section in view, its imported files read once 「編輯」 is pressed. */
function renderSection(detail?: TaskSettingsDetailData, task?: TaskDetailData) {
  return renderBasics({ detail, task });
}

function nameField(): HTMLElement {
  return screen.getByLabelText(/任務名稱/);
}

afterEach(() => {
  pruneSettingsEdits([]);
  vi.unstubAllGlobals();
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

  it.each(["input", "evidence"])(
    "原本不使用的欄位可以改回來: a column that was not used is saved as %s",
    async (role) => {
      const write = basicInfoHandler();
      server.use(write.handler, impactHandler().handler);
      const { user, edit } = renderBasics();
      await edit();
      expect(roleSelect("id")).toHaveValue("unused");

      // A single item has one input, so the old one makes room first.
      if (role === "input") await user.selectOptions(roleSelect("message"), "evidence");
      await user.selectOptions(roleSelect("id"), role);
      await user.click(screen.getByRole("button", { name: "儲存" }));

      await waitFor(() => {
        expect(write.requests()[0]?.body).toMatchObject({ fieldRoles: { id: role } });
      });
    },
  );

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
      column: "message",
      text: "utterance",
      speaker: null,
      turnId: null,
      replyTo: null,
    };
    const { user, edit } = renderSection(settingsData({ threadFields: thread }));

    await edit();
    await user.click(screen.getByRole("checkbox", { name: "以對話串呈現此輸入欄位" }));
    await user.click(screen.getByRole("button", { name: "取消" }));
    await user.click(await screen.findByRole("button", { name: "放棄變更" }));
    await edit();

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

/** Two records with the imported columns and one that only the new file has. */
const NEW_RECORDS = [
  { id: "n-1", message: "新的第一則", channel: "app", intent: "", label: "CANARY-1" },
  { id: "n-2", message: "新的第二則", channel: "web", intent: "", label: "CANARY-2" },
];

function remove(name: string): HTMLElement {
  return screen.getByRole("button", { name: `移除「${name}」` });
}

describe("what has to be there before 「儲存」", () => {
  it("[03-03-S95] 資料集至少要留一個: nothing sent, said below the upload area, which has the focus", async () => {
    const write = basicInfoHandler();
    server.use(write.handler);
    const { user, edit } = renderBasics();
    await edit();
    await user.click(remove("complaints.json"));
    await user.click(remove("refunds.json"));

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(screen.getByTestId("dataset-error")).toHaveTextContent("至少要有一個資料集。");
    expect(screen.getByTestId("dataset-drop-zone")).toHaveFocus();
    expect(screen.getByTestId("dataset-drop-zone")).toHaveClass("border-error");
    expect(write.requests()).toHaveLength(0);
  });

  it("[03-03-S367] 換上的檔案要分類與審查才能儲存: the first problem on top and in its cell, which has the focus", async () => {
    const write = basicInfoHandler();
    server.use(write.handler);
    const { user, edit, upload } = renderBasics();
    await edit();
    await user.click(remove("complaints.json"));
    await user.click(remove("refunds.json"));
    await upload(jsonFile("b.json", NEW_RECORDS));
    await user.selectOptions(roleSelect("message"), "input");

    await user.click(screen.getByRole("button", { name: "儲存" }));

    const region = screen.getByRole("region", { name: "欄位分類" });
    expect(within(region).getByTestId("step-one-banner")).toHaveTextContent(
      "b.json 的「id」還沒有分類，請選擇可公開或受保護。",
    );
    const first = within(region).getByRole("combobox", { name: "id 的分類" });
    expect(first).toHaveAccessibleDescription(/還沒有分類，請選擇可公開或受保護。/);
    expect(first).toHaveFocus();
    expect(write.requests()).toHaveLength(0);
  });

  it("goes to the file with the first problem when another one is shown", async () => {
    const { user, edit, upload } = renderBasics();
    await edit();
    await upload(jsonFile("b.json", NEW_RECORDS), jsonFile("c.json", NEW_RECORDS));
    await classifyFile(user, "b.json", NEW_RECORDS, { label: "answer" });

    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(screen.getByRole("table", { name: "欄位分類：c.json" })).toBeInTheDocument();
      expect(screen.getByRole("combobox", { name: "id 的分類" })).toHaveFocus();
    });
  });

  it("已匯入的檔案不用重做: only the new file is listed, with every column of its own", async () => {
    const { edit, upload } = renderBasics();
    await edit();
    expect(screen.queryByRole("region", { name: "欄位分類" })).toBeNull();

    await upload(jsonFile("b.json", NEW_RECORDS));

    const region = screen.getByRole("region", { name: "欄位分類" });
    expect(region).toHaveTextContent("只有這次新增的檔案要分類與審查，已匯入的檔案不用重做。");
    expect(region).not.toHaveTextContent("complaints.json");
    expect(within(region).getByRole("combobox", { name: "label 的分類" })).toBeInTheDocument();
    // The imported files may protect it, so the table of roles does not mention it.
    expect(screen.queryByRole("combobox", { name: "角色：label" })).toBeNull();
  });

  it("用途衝突 tells to change the role above, not to go back a step", async () => {
    const { user, edit, upload } = renderBasics();
    await edit();
    await upload(jsonFile("b.json", NEW_RECORDS));
    await user.selectOptions(screen.getByRole("combobox", { name: "id 的分類" }), "other");

    await user.selectOptions(roleSelect("id"), "evidence");

    expect(
      screen.getAllByText(
        "「id」的用途是背景，不能受保護。請改成可公開，或在上方把用途改成不使用。",
      ).length,
    ).toBeGreaterThan(0);
  });
});

describe("a draft without a dataset", () => {
  const stored = settingsData({
    fieldRoles: { message: "input", source: "evidence" },
    fieldOrder: ["message", "source"],
  });

  it("[03-03-S368] 沒有資料集的草稿可以補上: the note, the files, their classification, and nothing left to do", async () => {
    const { user, edit, upload } = renderBasics({ detail: stored, dataset: [null] });
    await edit();
    expect(
      screen.getByText("這個任務還沒有資料集。上傳檔案，再完成欄位分類與個資審查，就能補上。"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "欄位分類" })).toBeNull();

    await upload(jsonFile("b.json", NEW_RECORDS));
    await classifyFile(user, "b.json", NEW_RECORDS, { label: "answer" });

    expect(screen.getByTestId("step-one-banner")).toBeEmptyDOMElement();
  });

  it("存過的用途保留新檔案有的, and says which one went", async () => {
    const { edit, upload } = renderBasics({ detail: stored, dataset: [null] });
    await edit();

    await upload(jsonFile("b.json", NEW_RECORDS));

    expect(roleSelect("message")).toHaveValue("input");
    expect(
      screen.getByText("新檔案沒有「source」，原本的用途已拿掉。其他欄位的用途都保留。"),
    ).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "id 的分類" })).toHaveValue("");
  });
});

describe("沒有匯入或檢視的權限時說明原因", () => {
  const task = (cells: { canViewDataset: boolean }) => {
    const data = taskData();
    return { ...data, viewer: { ...data.viewer, ...cells, canReplaceDataset: false } };
  };

  it("不能匯入的負責人: sees the files, changes the name and saves", async () => {
    const write = basicInfoHandler();
    server.use(write.handler);
    const { user, edit, notify } = renderBasics({ task: task({ canViewDataset: true }) });
    await edit();
    expect(screen.getAllByTestId("imported-file-row")).toHaveLength(2);
    expect(screen.queryByTestId("dataset-drop-zone")).toBeNull();
    expect(screen.getByText("你沒有匯入資料集的權限，不能追加或移除檔案。")).toBeInTheDocument();

    await user.type(nameField(), "改");
    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ variant: "success" }));
    });
  });

  it("也不能檢視的負責人: the total and the stored columns; the dataset is never asked for", async () => {
    const detail = settingsData({ totalItemCount: 1698, listTitle: "channel" });
    const write = basicInfoHandler();
    server.use(write.handler);
    const { user, dataset } = renderBasics({ detail, task: task({ canViewDataset: false }) });
    await user.click(screen.getByRole("button", { name: "編輯基本資料" }));

    expect(screen.getByText("你沒有查看資料集的權限。")).toBeInTheDocument();
    expect(screen.getByText("1,698 筆")).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "欄位預覽・指定欄位角色" });
    expect(within(table).getAllByRole("combobox")).toHaveLength(3);
    expect(dataset.requests()).toHaveLength(0);

    await user.selectOptions(roleSelect("channel"), "output");
    expect(screen.getByText("原本選定的欄位已不可用，清單標題已改回自動。")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "儲存" }));
    await waitFor(() => {
      expect(write.requests()[0]?.body).toMatchObject({
        listTitle: null,
        fieldRoles: { message: "input", channel: "output", intent: "output" },
      });
    });
  });

  it("舊草稿又沒有匯入權限: 儲存 cannot be pressed, and why", async () => {
    const { edit } = renderBasics({ dataset: [null], task: task({ canViewDataset: true }) });
    await edit();

    expect(screen.getByRole("button", { name: "儲存" })).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByText("這個任務要先有資料集才能儲存基本資料，請洽系統管理員。"),
    ).toBeInTheDocument();
  });
});
