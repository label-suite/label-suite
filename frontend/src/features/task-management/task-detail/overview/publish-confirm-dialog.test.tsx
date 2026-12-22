/**
 * The confirmation without an active arbiter (spec task-publication 「沒有啟用中的
 * 仲裁者時先確認再發布」; ui-design §發布的步驟).
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { PublishConfirmDialog, type PublishConfirmDialogProps } from "./publish-confirm-dialog";

function renderDialog(props: Partial<PublishConfirmDialogProps> = {}) {
  const calls = { onCancel: vi.fn(), onConfirm: vi.fn(), onClosed: vi.fn() };
  const element = (extra: Partial<PublishConfirmDialogProps>) => (
    <PublishConfirmDialog
      publication={{ kind: "dry_run", roundNo: 1 }}
      submitting={false}
      {...calls}
      {...props}
      {...extra}
    />
  );
  const view = render(element({}));
  return {
    ...calls,
    update: (extra: Partial<PublishConfirmDialogProps>) => {
      view.rerender(element(extra));
    },
  };
}

const button = (name: string) => screen.getByRole("button", { name });

describe("PublishConfirmDialog", () => {
  it("仲裁者留空不擋發布但要警示: the round, one sentence, focus on 取消", async () => {
    const { onConfirm } = renderDialog();

    const dialog = screen.getByRole("alertdialog", { name: "發布試標回合 R1？" });
    expect(dialog).toHaveAccessibleDescription(
      "這個任務沒有指定仲裁者，之後的爭議由專案負責人在「標記進度」分頁逐項裁定。",
    );
    expect(dialog).not.toHaveTextContent("任務將無法結案");
    expect(button("取消")).toHaveFocus();
    expect(onConfirm).not.toHaveBeenCalled();

    await userEvent.setup().click(button("發布"));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("names the official run in its title and its button", () => {
    renderDialog({ publication: { kind: "official_run", roundNo: null } });

    expect(screen.getByRole("alertdialog", { name: "開始正式標記？" })).toBeInTheDocument();
    expect(button("開始正式標記")).toHaveAttribute("data-variant", "cta");
  });

  it("取消發布確認: 取消 and Esc close, a click on the mask does not", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const { onCancel, onConfirm } = renderDialog();
    const mask = document.querySelector("[data-slot='dialog-overlay']");
    if (mask === null) throw new Error("no mask");

    await user.click(mask);
    expect(onCancel).not.toHaveBeenCalled();
    await user.click(button("取消"));
    expect(onCancel).toHaveBeenCalledOnce();
    await user.keyboard("{Escape}");
    expect(onCancel.mock.calls.length).toBeGreaterThan(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("while sending, 發布 is busy and neither 取消 nor Esc closes it", async () => {
    const user = userEvent.setup();
    const { onCancel, onConfirm } = renderDialog({ submitting: true });

    expect(button("發布")).toHaveAttribute("aria-busy", "true");
    await user.click(button("發布"));
    await user.click(button("取消"));
    await user.keyboard("{Escape}");

    expect(onCancel).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("tells the caller once it closed, so focus can go where it belongs", async () => {
    const { onClosed, update } = renderDialog();

    update({ publication: null });

    await vi.waitFor(() => {
      expect(onClosed).toHaveBeenCalledOnce();
    });
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
