/** The question before a return to draft (spec task-lifecycle 「退回草稿先確認」, 「原因太長時在視窗裡說明」; ui-design §退回草稿). */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { BackToDraftDialog, type BackToDraftDialogProps } from "./back-to-draft-dialog";
import type { ReasonProblem } from "./lifecycle-errors";

/** Holds what is typed, as the overview does. */
function Harness(props: Omit<BackToDraftDialogProps, "reason" | "onChange">) {
  const [reason, setReason] = useState("");
  return <BackToDraftDialog reason={reason} onChange={setReason} {...props} />;
}

function renderDialog(props: Partial<BackToDraftDialogProps> = {}) {
  const calls = {
    onCancel: vi.fn(),
    onClosed: vi.fn(),
    onSubmit: vi.fn<() => Promise<ReasonProblem | null>>(() => Promise.resolve(null)),
  };
  const element = (extra: Partial<BackToDraftDialogProps>) => (
    <Harness open submitting={false} {...calls} {...props} {...extra} />
  );
  const view = render(element({}));
  return {
    ...calls,
    user: userEvent.setup({ pointerEventsCheck: 0 }),
    update: (extra: Partial<BackToDraftDialogProps>) => {
      view.rerender(element(extra));
    },
  };
}

const field = () => screen.getByRole("textbox", { name: "退回原因（選填）" });
const button = (name: string) => screen.getByRole("button", { name });
const TOO_LONG = "最多 500 字，目前 501 字，請刪減後再退回。";

describe("BackToDraftDialog", () => {
  it("退回草稿要先確認: the title, what happens to the data, and focus on the optional field", () => {
    renderDialog();

    expect(screen.getByRole("dialog", { name: "退回草稿？" })).toHaveAccessibleDescription(
      "這會關閉目前這一輪試標並把任務退回草稿。已經發布的回合、樣本清單、作業指派與排除證據都不會被刪除或改寫；下一次發布試標會開新的一輪，回合從 R1 重新算。",
    );
    expect(field()).toHaveFocus();
    expect(field()).not.toHaveAttribute("aria-required");
    expect(button("退回草稿").dataset.variant).toBe("destructive");
    expect(button("取消").dataset.variant).toBe("outline");
  });

  it("原因留空也能確認", async () => {
    const { user, onSubmit } = renderDialog();

    expect(button("退回草稿")).toBeEnabled();
    await user.click(button("退回草稿"));

    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("取消退回: 取消 and Esc give it up, a click on the mask does not", async () => {
    const { user, onCancel, onSubmit } = renderDialog();

    const mask = document.querySelector("[data-slot='dialog-overlay']");
    expect(mask).not.toBeNull();
    await user.click(mask ?? document.body);
    expect(onCancel).not.toHaveBeenCalled();
    await user.click(button("取消"));
    expect(onCancel).toHaveBeenCalledOnce();
    await user.type(field(), "{Escape}");

    expect(onCancel.mock.calls.length).toBeGreaterThan(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("視窗擋下 501 字, 刪掉一個字後可以退回", async () => {
    const { user, onSubmit } = renderDialog();
    await user.click(field());
    await user.paste("字".repeat(501));
    expect(field()).not.toHaveAccessibleDescription();

    await user.click(button("退回草稿"));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(field()).toHaveValue("字".repeat(501));
    expect(field()).toHaveAccessibleDescription(TOO_LONG);
    expect(field()).toHaveAttribute("aria-invalid", "true");
    expect(field()).toHaveFocus();

    await user.type(field(), "{Backspace}");
    expect(field()).not.toHaveAccessibleDescription();
    await user.click(button("退回草稿"));
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("counts code points: 500 characters outside the basic plane are not too long", async () => {
    const { user, onSubmit } = renderDialog();
    await user.click(field());
    await user.paste("𠮷".repeat(500));

    await user.click(button("退回草稿"));

    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("puts the platform's own refusal at the same place, with focus", async () => {
    const { user } = renderDialog({ onSubmit: () => Promise.resolve("invalidCharacters") });

    await user.click(button("退回草稿"));

    await waitFor(() => {
      expect(field()).toHaveAccessibleDescription("內容有無法儲存的字元，請重新輸入這一欄。");
    });
    expect(field()).toHaveFocus();
  });

  it("while it is sent: read-only, busy, and no way out", async () => {
    const { user, onCancel, onSubmit } = renderDialog({ submitting: true });

    await user.click(button("退回草稿"));
    await user.click(button("取消"));
    await user.type(field(), "字{Escape}");

    expect(field()).toHaveAttribute("readonly");
    expect(button("退回草稿")).toHaveAttribute("aria-busy", "true");
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("says when it closed", async () => {
    const { update, onClosed } = renderDialog();

    update({ open: false });

    await waitFor(() => {
      expect(onClosed).toHaveBeenCalledOnce();
    });
  });
});
