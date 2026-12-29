/**
 * The in-page leave question (ui-design §元件樹 SettingsLeaveDialog, §響應式與
 * a11y; spec task-settings 「一次只編一個區塊且有未儲存變更時先在頁內問」).
 */
import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { storedDataset } from "./basic-info/basic-dataset";
import { settingsData } from "./settings-fixtures.test-helper";
import { SETTINGS_CANCEL_ID } from "./settings-focus";
import {
  getSettingsEdit,
  pruneSettingsEdits,
  settingsEditKey,
  startSettingsEdit,
  type BasicInfoValues,
} from "./settings-edit-store";
import { SettingsLeaveDialog } from "./settings-leave-dialog";
import { useSettingsLeave } from "./use-settings-leave";

const KEY = settingsEditKey("tab-1", "T");
const VALUES: BasicInfoValues = {
  name: "任務",
  categoryKeys: [],
  inputTypeKey: null,
  outputTypeKeys: [],
  data: storedDataset(settingsData()),
};

function edit(name: string) {
  startSettingsEdit(KEY, {
    section: "basic",
    revision: "r1",
    base: VALUES,
    draft: { ...VALUES, name },
    outcome: null,
  });
}

afterEach(() => {
  pruneSettingsEdits([]);
});

describe("SettingsLeaveDialog", () => {
  it("asks with an alertdialog, focus on 取消", () => {
    render(<SettingsLeaveDialog open onKeepEditing={vi.fn()} onDiscard={vi.fn()} />);

    const dialog = screen.getByRole("alertdialog", { name: "放棄未儲存的變更？" });
    expect(dialog).toHaveAccessibleDescription(
      "這個區塊有尚未儲存的變更，離開後這些變更將會遺失。",
    );
    expect(screen.getByRole("button", { name: "取消" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "放棄變更" })).toBeInTheDocument();
  });

  it("繼續編輯會保住改過的內容: Esc keeps editing and focus goes to the card's 取消", async () => {
    const onKeepEditing = vi.fn();
    render(
      <>
        <button type="button" id={SETTINGS_CANCEL_ID}>
          卡片取消
        </button>
        <SettingsLeaveDialog open onKeepEditing={onKeepEditing} onDiscard={vi.fn()} />
      </>,
    );

    await userEvent.setup().keyboard("{Escape}");

    expect(onKeepEditing).toHaveBeenCalledOnce();
  });

  it("discards on 放棄變更", async () => {
    const onDiscard = vi.fn();
    render(<SettingsLeaveDialog open onKeepEditing={vi.fn()} onDiscard={onDiscard} />);

    await userEvent.setup().click(screen.getByRole("button", { name: "放棄變更" }));

    expect(onDiscard).toHaveBeenCalledOnce();
  });
});

describe("useSettingsLeave", () => {
  it("沒改過就按取消不問: proceeds at once and drops an unchanged edit", () => {
    edit("任務");
    const { result } = renderHook(() => useSettingsLeave(KEY));
    const proceed = vi.fn();

    act(() => {
      result.current.guardLeave(proceed);
    });

    expect(proceed).toHaveBeenCalledOnce();
    expect(result.current.dialog.open).toBe(false);
    expect(getSettingsEdit(KEY)).toBeNull();
  });

  it("asks first when changed; keeping goes nowhere", () => {
    edit("改過");
    const { result } = renderHook(() => useSettingsLeave(KEY));
    const proceed = vi.fn();

    act(() => {
      result.current.guardLeave(proceed);
    });
    expect(result.current.dialog.open).toBe(true);

    act(() => {
      result.current.dialog.onKeepEditing();
    });
    expect(result.current.dialog.open).toBe(false);
    expect(proceed).not.toHaveBeenCalled();
    expect(getSettingsEdit(KEY)).not.toBeNull();
  });

  it("discarding drops the edit, then proceeds", () => {
    edit("改過");
    const { result } = renderHook(() => useSettingsLeave(KEY));
    const proceed = vi.fn(() => {
      expect(getSettingsEdit(KEY)).toBeNull();
    });

    act(() => {
      result.current.guardLeave(proceed);
    });
    act(() => {
      result.current.dialog.onDiscard();
    });

    expect(proceed).toHaveBeenCalledOnce();
  });

  it("answers the shell's close question through the same dialog", async () => {
    edit("改過");
    const { result } = renderHook(() => useSettingsLeave(KEY));

    let answer: Promise<boolean> | undefined;
    act(() => {
      answer = result.current.ask();
    });
    expect(result.current.dialog.open).toBe(true);
    act(() => {
      result.current.dialog.onDiscard();
    });

    await expect(answer).resolves.toBe(true);
    expect(getSettingsEdit(KEY)).toBeNull();
  });
});
