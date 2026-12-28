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

import type { TaskDetailData, TaskSettingsDetailData } from "@/api/generated/label-suite.schemas";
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
  labelPreviewHandler,
  settingsData,
  settingsError,
} from "../settings-fixtures.test-helper";
import { SettingsLeaveDialog } from "../settings-leave-dialog";
import { useSettingsLeave } from "../use-settings-leave";
import { labelConfigText, labelValuesOf } from "./label-settings-form";
import { LabelSettingsSection } from "./label-settings-section";

const KEY = settingsEditKey("tab-1", TASK_ID);
const DETAIL = settingsData();
const CATALOG = taskConfigCatalog(OPTIONS_ZH);
const STORED_TEXT = labelConfigText(labelValuesOf(DETAIL, CATALOG), DETAIL, CATALOG, "yaml");

interface HarnessProps {
  notify: () => void;
  detail: TaskSettingsDetailData;
  task: TaskDetailData;
}

function Harness({ notify, detail, task }: HarnessProps) {
  const leave = useSettingsLeave(KEY);
  return (
    <SettingsContext
      value={{
        task,
        detail,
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

type PreviewAnswers = Parameters<typeof labelPreviewHandler>;

function renderSection(
  detail: TaskSettingsDetailData = DETAIL,
  answers: PreviewAnswers = [null],
  task: TaskDetailData = taskData(),
) {
  const preview = labelPreviewHandler(...answers);
  server.use(preview.handler);
  const notify = vi.fn();
  const client = createQueryClient();
  render(
    <QueryClientProvider client={client}>
      <Harness notify={notify} detail={detail} task={task} />
    </QueryClientProvider>,
  );
  return { notify, client, preview, user: userEvent.setup() };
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

  it("a step larger than its range keeps 儲存 disabled until it is repaired", async () => {
    const write = labelConfigHandler();
    server.use(write.handler);
    const { user } = renderSection(
      settingsData({
        outputTypes: ["single_dimension"],
        config: {
          input_type: "single_item",
          outputs: [
            {
              type: "single_dimension",
              config: { dimension_name: "流暢度", min: 1, max: 6, step: 7, allow_bypass: true },
            },
          ],
        },
      }),
    );
    await user.click(screen.getByRole("button", { name: "編輯標記設定" }));
    const save = () => screen.getByRole("button", { name: "儲存" });

    expect(save()).toHaveAttribute("aria-disabled", "true");
    await user.click(save());
    expect(write.requests()).toHaveLength(0);

    const step = screen.getByRole("spinbutton", { name: "間距" });
    await user.clear(step);
    await user.type(step, "5");
    expect(save()).not.toHaveAttribute("aria-disabled");
    await user.click(save());
    await waitFor(() => {
      expect(write.requests()).toHaveLength(1);
    });
  });

  it("a wrong step keeps 儲存 disabled under a text not applied yet; repaired, pressing it says to apply first", async () => {
    const write = labelConfigHandler();
    server.use(write.handler);
    const { notify, user } = renderSection(
      settingsData({
        outputTypes: ["single_dimension"],
        config: {
          input_type: "single_item",
          outputs: [
            {
              type: "single_dimension",
              config: { dimension_name: "流暢度", min: 1, max: 6, step: 1, allow_bypass: true },
            },
          ],
        },
      }),
    );
    await user.click(screen.getByRole("button", { name: "編輯標記設定" }));
    const save = () => screen.getByRole("button", { name: "儲存" });
    const step = screen.getByRole("spinbutton", { name: "間距" });
    await user.type(textBox(), "# typed");

    await user.clear(step);
    await user.type(step, "7");

    expect(save()).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByTestId("step-two-blocker")).toHaveTextContent(
      "1. 單維度：「流暢度」的間距不能大於最大值與最小值的差（5）",
    );
    // The card itself shows that its text is not applied.
    expect(screen.getByText("設定內容改過還沒套用，先按「套用」才能切換寫法。")).toBeVisible();

    await user.clear(step);
    await user.type(step, "5");
    expect(save()).not.toHaveAttribute("aria-disabled");
    await user.click(save());

    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "設定內容改過還沒套用，請先按「套用」再按「儲存」。",
      }),
    );
    expect(write.requests()).toHaveLength(0);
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

describe("the preview's record", () => {
  const RECORD = {
    inputColumns: ["message"],
    evidenceColumns: ["channel"],
    content: JSON.stringify({ message: "第一筆的訊息", channel: "第一筆的管道" }),
  };
  const pressEdit = { name: "編輯標記設定" };

  it("[03-03-S115] 預覽不取 Output 欄位 的畫面: the Input's text, the Evidence only where a type shows it", async () => {
    const single = settingsData({
      categories: ["classification"],
      outputTypes: ["single_label"],
      config: { ...DETAIL.config, outputs: [DETAIL.config.outputs].flat().slice(0, 1) },
    });
    const { user } = renderSection(single, [RECORD]);
    await user.click(screen.getByRole("button", pressEdit));

    expect(await screen.findByText("第一筆的訊息")).toBeInTheDocument();
    expect(screen.queryByText("第一筆的管道")).toBeNull();
    expect(screen.queryByText(/範例文本/)).toBeNull();
    expect(document.body.textContent).not.toContain("intent");
  });

  it("shows the Evidence beside free text", async () => {
    const { user } = renderSection(DETAIL, [RECORD]);
    await user.click(screen.getByRole("button", pressEdit));

    expect(await screen.findByText("第一筆的管道")).toBeInTheDocument();
  });

  it("[03-03-S114] 對話串的標記預覽一則一列: number, speaker and text", async () => {
    const turns = [
      { n: "u1", who: "客戶", say: "還沒收到" },
      { n: "u2", who: "客服", say: "我查一下" },
      { n: "u3", who: "客戶", say: "謝謝" },
    ];
    const detail = settingsData({
      threadFields: { column: "message", text: "say", speaker: "who", turnId: "n", replyTo: null },
    });
    const { user } = renderSection(detail, [
      {
        inputColumns: ["message"],
        evidenceColumns: [],
        content: JSON.stringify({ message: turns }),
      },
    ]);
    await user.click(screen.getByRole("button", pressEdit));

    for (const { n, who, say } of turns) {
      const text = await screen.findByText(say);
      const row = text.closest("li, tr, [data-testid*='turn']") ?? text.parentElement;
      expect(row).toHaveTextContent(n);
      expect(row).toHaveTextContent(who);
    }
    expect(document.body.textContent).not.toMatch(/\[object Object\]|"say"/);
  });

  it("reads it only in edit, and drops it from the cache on leaving", async () => {
    const { user, client, preview } = renderSection(DETAIL, [RECORD]);
    expect(preview.requests()).toHaveLength(0);
    await user.click(screen.getByRole("button", pressEdit));
    await screen.findByText("第一筆的訊息");

    await user.click(screen.getByRole("button", { name: "取消" }));

    const cached = client
      .getQueryCache()
      .getAll()
      .map((query) => query.state.data ?? null);
    expect(JSON.stringify(cached)).not.toContain("第一筆");
  });

  it("沒有檢視的權限: sample text and why, without asking", async () => {
    const task = taskData();
    const viewer = { ...task.viewer, canViewDataset: false };
    const { user, preview } = renderSection(DETAIL, [RECORD], { ...task, viewer });
    await user.click(screen.getByRole("button", pressEdit));

    expect(screen.getByText("你沒有查看資料集的權限。")).toBeInTheDocument();
    expect(preview.requests()).toHaveLength(0);
  });

  it("讀取失敗: sample text, why, and 重試", async () => {
    const { user } = renderSection(DETAIL, [settingsError(500, "INTERNAL_ERROR"), RECORD]);
    await user.click(screen.getByRole("button", pressEdit));
    expect(await screen.findByText(/讀不到資料集的第一筆，先用範例文本預覽。/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "儲存" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "重試" }));

    expect(await screen.findByText("第一筆的訊息")).toBeInTheDocument();
  });
});
