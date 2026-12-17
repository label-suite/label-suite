/**
 * The disable and remove confirmation (spec task-members 「確認視窗點遮罩不關」;
 * ui-design W3, W5): focus on 取消, a red confirm, no close on the overlay,
 * Esc as 取消, and nothing pressable while the action is out.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { memberActionCopy } from "./member-action-copy";
import { MemberActionDialog } from "./member-action-dialog";

const COPY = memberActionCopy({
  action: "disable",
  role: "annotator",
  name: "林小華",
  roleName: "標記員",
  impact: {
    openAnnotations: 0,
    pendingReviews: 0,
    annotatorShortfall: true,
    reviewerShortfall: false,
  },
  minAnnotators: 3,
});

function renderDialog(confirming = false) {
  const onCancel = vi.fn();
  const onConfirm = vi.fn();
  render(
    <MemberActionDialog
      copy={COPY}
      confirming={confirming}
      onCancel={onCancel}
      onConfirm={onConfirm}
      onClosed={vi.fn()}
    />,
  );
  return { onCancel, onConfirm };
}

describe("MemberActionDialog", () => {
  it("asks with the title, the body and the warning, focus on 取消", () => {
    renderDialog();

    const dialog = screen.getByRole("alertdialog", { name: "停用林小華（標記員）？" });
    expect(dialog).toHaveTextContent("已送出的標記會保留並計入統計。重新啟用後不會自動取回。");
    expect(dialog).toHaveTextContent("停用後啟用中的標記員少於 3 位，之後發布會被擋下。");
    expect(screen.getByRole("button", { name: "取消" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "停用" })).toHaveAttribute(
      "data-variant",
      "destructive",
    );
  });

  it("stays open on the overlay and treats Esc as 取消", async () => {
    const user = userEvent.setup();
    const { onCancel } = renderDialog();
    const overlay = document.querySelector('[data-slot="dialog-overlay"]');
    if (overlay === null) throw new Error("no overlay");

    fireEvent.pointerDown(overlay);
    expect(onCancel).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("takes no press while the action is out", async () => {
    const user = userEvent.setup();
    const { onCancel, onConfirm } = renderDialog(true);

    await user.click(screen.getByRole("button", { name: "取消" }));
    await user.click(screen.getByRole("button", { name: "停用" }));
    await user.keyboard("{Escape}");

    expect(onCancel).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
