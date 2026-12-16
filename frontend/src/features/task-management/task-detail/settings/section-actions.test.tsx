/**
 * The card's title-row actions (ui-design §元件樹 SectionActions, §「編輯」入口,
 * §儲存的狀態; spec task-settings 「每個區塊的編輯入口依角色與任務狀態呈現」).
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { EditAccess } from "./edit-access";
import { SectionActions, type SectionActionsProps } from "./section-actions";

function renderActions(props: Partial<SectionActionsProps> = {}) {
  const handlers = { onEdit: vi.fn(), onCancel: vi.fn(), onSave: vi.fn() };
  render(
    <SectionActions
      section="basic"
      access={{ kind: "available" }}
      editing={false}
      saving={false}
      canSave
      {...handlers}
      {...props}
    />,
  );
  return { ...handlers, user: userEvent.setup() };
}

describe("SectionActions", () => {
  it("offers 編輯 named with its section", async () => {
    const { onEdit, user } = renderActions();
    const edit = screen.getByRole("button", { name: "編輯基本資料" });

    expect(edit).toHaveTextContent("編輯");
    await user.click(edit);
    expect(onEdit).toHaveBeenCalledOnce();
  });

  it.each<[EditAccess, string]>([
    [{ kind: "disabled", reason: "notDraft" }, "任務已離開草稿狀態"],
    [{ kind: "disabled", reason: "notOpen" }, "這個區塊尚未開放"],
  ])("離開草稿之後編輯不可用但看得到: %j", async (access, reason) => {
    const { onEdit, user } = renderActions({ access });
    const edit = screen.getByRole("button", { name: "編輯基本資料" });

    expect(edit).toHaveAttribute("aria-disabled", "true");
    expect(edit).not.toBeDisabled();
    expect(edit).toHaveAccessibleDescription(reason);
    await user.click(edit);
    expect(onEdit).not.toHaveBeenCalled();
  });

  it.each<[EditAccess, string]>([
    [{ kind: "hidden", reason: "reviewer" }, "只有專案負責人能編輯"],
    [{ kind: "hidden", reason: "noPermission" }, "你沒有編輯任務設定的權限"],
  ])("has no 編輯 for %j, only the reason", (access, reason) => {
    renderActions({ access });

    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(reason)).toBeInTheDocument();
  });

  it("swaps to 取消 and 儲存 while editing, 儲存 last", async () => {
    const { onCancel, onSave, user } = renderActions({ editing: true });

    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "取消",
      "儲存",
    ]);
    await user.click(screen.getByRole("button", { name: "取消" }));
    await user.click(screen.getByRole("button", { name: "儲存" }));
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onSave).toHaveBeenCalledOnce();
  });

  it("shows 儲存中… and takes no second press while saving", async () => {
    const { onSave, onCancel, user } = renderActions({ editing: true, saving: true });
    const save = screen.getByRole("button", { name: "儲存中…" });

    await user.click(save);
    await user.click(screen.getByRole("button", { name: "取消" }));

    expect(save).toHaveAttribute("aria-busy", "true");
    expect(onSave).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("keeps 儲存 unavailable when it cannot save", async () => {
    const { onSave, user } = renderActions({ editing: true, canSave: false });
    const save = screen.getByRole("button", { name: "儲存" });

    await user.click(save);

    expect(save).toHaveAttribute("aria-disabled", "true");
    expect(onSave).not.toHaveBeenCalled();
  });
});
