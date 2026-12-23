/** The question before a classification replaces the other files' (ui-design N4). */
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { i18n } from "@/lib/i18n";

import { ApplyClassificationDialog } from "./apply-classification-dialog";

function Host({ onConfirm, others = 1 }: { onConfirm: () => void; others?: number }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={opener}
        type="button"
        onClick={() => {
          setOpen(true);
        }}
      >
        開
      </button>
      <ApplyClassificationDialog
        open={open}
        fileName="a.json"
        otherCount={others}
        onCancel={() => {
          setOpen(false);
        }}
        onConfirm={() => {
          setOpen(false);
          onConfirm();
        }}
        returnFocus={() => opener.current}
      />
    </>
  );
}

describe("ApplyClassificationDialog", () => {
  it("[03-02-S258] 蓋掉既有分類前先確認: says what is replaced, starts on 「取消」, which changes nothing", async () => {
    const onConfirm = vi.fn();
    render(<Host onConfirm={onConfirm} />);
    await userEvent.click(screen.getByRole("button", { name: "開" }));

    expect(
      screen.getByRole("alertdialog", { name: "套用到其他檔案？" }),
    ).toHaveAccessibleDescription(
      "「a.json」的分類會蓋掉其他 1 個檔案已經選的分類。個資審查不會複製。",
    );
    expect(screen.getByRole("button", { name: "取消" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");

    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("button", { name: "開" })).toHaveFocus();
  });

  it("applies after 「套用」, with the focus back on the button", async () => {
    const onConfirm = vi.fn();
    render(<Host onConfirm={onConfirm} />);
    await userEvent.click(screen.getByRole("button", { name: "開" }));
    await userEvent.click(screen.getByRole("button", { name: "套用" }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "開" })).toHaveFocus();
  });

  it("writes English", async () => {
    await act(() => i18n.changeLanguage("en"));
    try {
      render(<Host onConfirm={vi.fn()} others={2} />);
      await userEvent.click(screen.getByRole("button", { name: "開" }));
      expect(
        screen.getByRole("alertdialog", { name: "Apply to the other files?" }),
      ).toHaveAccessibleDescription(
        'The classification of "a.json" will replace what you chose for the other 2 files. The personal data review isn\'t copied.',
      );
    } finally {
      await act(() => i18n.changeLanguage("zh-TW"));
    }
  });
});
