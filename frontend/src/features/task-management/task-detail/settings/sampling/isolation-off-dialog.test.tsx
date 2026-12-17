/**
 * 「關掉資料隔離？」 (approved screen 9; ui-design W5): an alert dialog with focus
 * on 「取消」, closed by Esc but never by the overlay, focus back on the switch.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { IsolationOffDialog } from "./isolation-off-dialog";

function Harness({ onConfirm }: { onConfirm: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        id="switch"
        type="button"
        onClick={() => {
          setOpen(true);
        }}
      >
        switch
      </button>
      <IsolationOffDialog
        open={open}
        returnFocusId="switch"
        onCancel={() => {
          setOpen(false);
        }}
        onConfirm={() => {
          onConfirm();
          setOpen(false);
        }}
      />
    </>
  );
}

describe("IsolationOffDialog", () => {
  it("asks with the approved copy, focus on 取消 and a red 關掉隔離", async () => {
    const user = userEvent.setup();
    render(<Harness onConfirm={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "switch" }));

    const dialog = screen.getByRole("alertdialog", { name: "關掉資料隔離？" });
    expect(dialog).toHaveTextContent(
      "關掉後，試標與正式標記的資料與結果可能混用，這個影響無法復原。操作者、時間與設定值會寫進異動紀錄。",
    );
    expect(screen.getByRole("button", { name: "取消" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "關掉隔離" })).toHaveAttribute(
      "data-variant",
      "destructive",
    );
  });

  it("stays open on an overlay click and closes on Esc with focus back on the switch", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    await user.click(screen.getByRole("button", { name: "switch" }));

    const overlay = document.querySelector('[data-slot="dialog-overlay"]');
    if (overlay === null) throw new Error("no overlay");
    fireEvent.pointerDown(overlay);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "switch" })).toHaveFocus();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("confirms with 關掉隔離", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    await user.click(screen.getByRole("button", { name: "switch" }));

    await user.click(screen.getByRole("button", { name: "關掉隔離" }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
