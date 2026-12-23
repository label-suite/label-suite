/**
 * The config tool card of the label settings editor (ui-design §元件樹
 * ConfigApplyCard, 文案第 10、11 項; spec task-settings 「標記設定的編輯與新增任務
 * 第二步同構且只有一個送出入口」: the text box, apply, templates, upload and lock).
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import type { ConfigValues } from "../../../task-new/label-config/config-document";
import { taskConfigCatalog } from "../../../task-new/label-config/validate-task-config";
import { OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import type { ApplyEditor } from "../settings-edit-store";
import { settingsData } from "../settings-fixtures.test-helper";
import { ConfigApplyCard } from "./config-apply-card";
import {
  checkConfigText,
  labelConfigText,
  labelValuesOf,
  templateConfigText,
} from "./label-settings-form";

const DETAIL = settingsData();
const CATALOG = taskConfigCatalog(OPTIONS_ZH);
const VALUES = labelValuesOf(DETAIL, CATALOG);
const SYNCED = labelConfigText(VALUES, DETAIL, CATALOG, "yaml");
const TYPES = [
  { key: "single_label", name: "單一標籤" },
  { key: "free_text", name: "自由文字" },
];

interface HarnessProps {
  onApply: (values: ConfigValues) => void;
  notify: () => void;
  onUpload?: (text: string, format: string, name: string) => void;
}

/** Keeps the text box the way the label settings editor does. */
function Harness({ onApply, notify, onUpload = vi.fn() }: HarnessProps) {
  const [editor, setEditor] = useState<ApplyEditor>({
    format: "yaml",
    text: SYNCED,
    status: "synced",
    loadedFileName: null,
  });
  return (
    <ConfigApplyCard
      editor={editor}
      check={(text, format) => checkConfigText(text, format, DETAIL, CATALOG)}
      types={TYPES}
      catalog={CATALOG}
      maxFileBytes={OPTIONS_ZH.limits.configFileMaxBytes}
      onEdit={(text) => {
        setEditor({ ...editor, text, status: "unapplied" });
      }}
      onFormat={(format) => {
        setEditor({ ...editor, format, text: labelConfigText(VALUES, DETAIL, CATALOG, format) });
      }}
      onTemplate={(key) => {
        setEditor({
          ...editor,
          status: "unapplied",
          text: templateConfigText(VALUES, DETAIL, CATALOG, key, editor.format),
        });
      }}
      onUpload={(text, format, name) => {
        onUpload(text, format, name);
        setEditor({ format, text, status: "unapplied", loadedFileName: name });
      }}
      onApply={(values) => {
        onApply(values);
        setEditor({ ...editor, status: "synced" });
      }}
      notify={notify}
    />
  );
}

function renderCard(onUpload?: HarnessProps["onUpload"]) {
  const onApply = vi.fn();
  const notify = vi.fn();
  render(<Harness onApply={onApply} notify={notify} onUpload={onUpload} />);
  return { onApply, notify, user: userEvent.setup() };
}

function textBox(): HTMLElement {
  return screen.getByRole("textbox", { name: "YAML / JSON 設定" });
}

async function replaceText(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.clear(textBox());
  await user.click(textBox());
  await user.paste(text);
}

describe("ConfigApplyCard", () => {
  it("每種已選輸出類型各有一顆範本按鈕, the upload, and no 儲存", () => {
    renderCard();

    expect(screen.getByRole("button", { name: "套用預設範本：單一標籤" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "套用預設範本：自由文字" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "上傳設定檔（YAML / JSON）" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "儲存" })).toBeNull();
    expect(screen.getByRole("button", { name: "套用" })).toBeDisabled();
  });

  it("設定檔內容邊打邊檢查 then 改成合法就恢復", async () => {
    const { onApply, user } = renderCard();

    await replaceText(user, "outputs: [");
    expect(await screen.findByTestId("config-error")).toHaveTextContent(/第 \d+ 行第 \d+ 字/);
    expect(screen.getByRole("button", { name: "套用" })).toBeDisabled();
    expect(textBox()).toHaveAttribute("aria-invalid", "true");

    await replaceText(user, SYNCED.replace("退款", "退貨"));
    await waitFor(() => {
      expect(screen.queryByTestId("config-error")).toBeNull();
    });
    expect(screen.getByRole("button", { name: "套用" })).toBeEnabled();
    expect(onApply).not.toHaveBeenCalled();
  });

  it("套用只回填不送出: hands the values over and says to save", async () => {
    const { onApply, notify, user } = renderCard();

    await replaceText(user, SYNCED.replace("退款", "退貨"));
    await user.click(screen.getByRole("button", { name: "套用" }));

    expect(onApply).toHaveBeenCalledOnce();
    expect(JSON.stringify(onApply.mock.calls[0])).toContain("退貨");
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "success", message: "已套用至 Visual，請按儲存送出" }),
    );
    expect(screen.getByRole("button", { name: "套用" })).toBeDisabled();
  });

  it("設定分頁的其他類型照樣可以關掉, without a word about it", async () => {
    const { onApply, notify, user } = renderCard();
    const off = SYNCED.replaceAll("allow_bypass: true", "allow_bypass: false");

    await replaceText(user, `${off}# off`);
    await user.click(screen.getByRole("button", { name: "套用" }));

    expect(JSON.stringify(onApply.mock.calls[0])).not.toContain('"allow_bypass":true');
    expect(notify).toHaveBeenCalledWith({
      variant: "success",
      message: "已套用至 Visual，請按儲存送出",
      placement: "bottom-end",
    });
  });

  it("設定檔少了某個輸出類型就不通過", async () => {
    const { user } = renderCard();
    const document = labelConfigText(
      { ...VALUES, outputSettings: { single_label: VALUES.outputSettings.single_label ?? {} } },
      { ...DETAIL, outputTypes: ["single_label"] },
      CATALOG,
      "yaml",
    );

    await replaceText(user, document);

    expect(await screen.findByTestId("config-error")).toHaveTextContent(
      "輸入類型與輸出類型要和基本資料一致",
    );
    expect(screen.getByRole("button", { name: "套用" })).toBeDisabled();
  });

  it("文字區有草稿時鎖住格式切換, with the visible line", async () => {
    const { user } = renderCard();

    await user.type(textBox(), " ");
    const json = screen.getByRole("button", { name: "JSON" });
    await user.click(json);

    expect(json).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("設定內容改過還沒套用，先按「套用」才能切換寫法。")).toBeVisible();
    expect(screen.getByRole("button", { name: "YAML" })).toHaveAttribute("aria-pressed", "true");
  });

  it("switches the format while the text mirrors the settings", async () => {
    const { user } = renderCard();

    await user.click(screen.getByRole("button", { name: "JSON" }));

    expect(textBox()).toHaveValue(labelConfigText(VALUES, DETAIL, CATALOG, "json"));
  });

  it("loads a template unapplied and says to apply first", async () => {
    const { notify, user } = renderCard();

    await user.click(screen.getByRole("button", { name: "套用預設範本：自由文字" }));

    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ message: "範本已載入，請先按「套用」，再按「儲存」。" }),
    );
    expect(screen.getByRole("button", { name: "JSON" })).toHaveAttribute("aria-disabled", "true");
  });

  it("上傳設定檔後提示先套用再儲存, keeping the file's name", async () => {
    const onUpload = vi.fn();
    const { notify, user } = renderCard(onUpload);
    const input = document.querySelector<HTMLInputElement>("input[type='file']");
    if (input === null) throw new Error("no file input");

    await user.upload(input, new File([SYNCED], "labels.yaml", { type: "text/yaml" }));

    await waitFor(() => {
      expect(onUpload).toHaveBeenCalledWith(SYNCED, "yaml", "labels.yaml");
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ message: "設定檔已載入，請先按「套用」，再按「儲存」。" }),
    );
    expect(textBox()).toHaveValue(SYNCED);
  });

  it("refuses a file of another format with New Task's sentence", async () => {
    const { notify } = renderCard();
    const input = document.querySelector<HTMLInputElement>("input[type='file']");
    if (input === null) throw new Error("no file input");

    await userEvent.setup({ applyAccept: false }).upload(input, new File(["x"], "labels.txt"));

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "error",
          message: "設定檔格式錯誤，請上傳 YAML / YML / JSON",
        }),
      );
    });
  });
});
