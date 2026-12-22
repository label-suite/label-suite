/**
 * The impact question before a basics save (ui-design §影響確認, approved
 * screen 4, W11; spec task-settings 「改了任務類型的儲存先在影響確認對話框確認」).
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { SaveImpactDialog } from "./save-impact-dialog";

function renderDialog(dialog: Parameters<typeof SaveImpactDialog>[0]["dialog"]) {
  const onCancel = vi.fn();
  const onConfirm = vi.fn();
  render(
    <SaveImpactDialog
      dialog={dialog}
      outputTypeName={(key) => `類型 ${key}`}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />,
  );
  return { onCancel, onConfirm, user: userEvent.setup() };
}

describe("SaveImpactDialog", () => {
  it("改任務類型後儲存要先確認影響: the table lists only the resets", async () => {
    const { onConfirm, user } = renderDialog({
      kind: "reset",
      resets: [{ setting: "samplingValue", current: 30, after: 18 }],
    });

    const dialog = screen.getByRole("alertdialog", { name: "儲存會重設抽樣設定" });
    expect(dialog).toHaveAccessibleDescription(
      "你改了任務類型或資料集。儲存後，以下設定會改回依新資料集換算的預設值，標記預覽也會跟著改變：",
    );
    const rows = within(dialog).getAllByRole("row");
    expect(rows.map((row) => row.textContent)).toEqual([
      "設定目前儲存後",
      "每回合抽樣筆數每回合 30 筆每回合 18 筆",
    ]);
    expect(screen.getByRole("button", { name: "取消" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "儲存並重設" }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("影響確認列出會重設的目標門檻: one row per output type after the sample count", () => {
    const warn = vi.spyOn(console, "error").mockImplementation(() => undefined);
    renderDialog({
      kind: "reset",
      resets: [
        { setting: "samplingValue", current: 15, after: 18 },
        { setting: "agreementThreshold", outputType: "a", current: 0.798, after: 0.8 },
        { setting: "agreementThreshold", outputType: "b", current: 0.9, after: 0.75 },
      ],
    });

    const cells = screen
      .getAllByRole("row")
      .slice(1)
      .map((row) =>
        within(row)
          .getAllByRole("cell")
          .map((cell) => cell.textContent),
      );
    expect(cells).toEqual([
      ["每回合抽樣筆數", "每回合 15 筆", "每回合 18 筆"],
      ["類型 a 目標門檻", "0.798", "0.80"],
      ["類型 b 目標門檻", "0.90", "0.75"],
    ]);
    expect(screen.getByRole("button", { name: "取消" })).toHaveFocus();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("沒有值會被重設時照樣問: another wording, no table", async () => {
    const { onCancel, user } = renderDialog({ kind: "noReset" });

    const dialog = screen.getByRole("alertdialog", { name: "儲存會改變標記預覽" });
    expect(dialog).toHaveAccessibleDescription(
      "你改了任務類型或資料集。這次沒有抽樣設定需要重設，但標記預覽會跟著改變。",
    );
    expect(within(dialog).queryByRole("table")).toBeNull();
    expect(within(dialog).getByRole("button", { name: "儲存" })).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("is closed without a dialog", () => {
    renderDialog(null);

    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
