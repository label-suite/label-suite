/**
 * The revision notes of the second round and later (spec task-publication
 * 「修訂紀錄對話框逐欄說明缺什麼」; ui-design §發布的步驟, §測試集答案不外露).
 */
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { TaskRevisionNotes } from "@/api/generated/label-suite.schemas";

import type { NoteError } from "./publication-errors";
import { RevisionNotesDialog, type RevisionNotesDialogProps } from "./revision-notes-dialog";

const FINDINGS = "測試用的前一輪發現";
const CHANGES = "測試用的指引異動";
const NEEDS_FINDINGS = "請填寫前一輪發現摘要。";
const NEEDS_CHANGES = "請填寫指引異動摘要，或勾選「本輪未變更指引」並說明理由。";
const NEEDS_REASON = "勾選「本輪未變更指引」時，請填寫未變更理由。";

function renderDialog(props: Partial<RevisionNotesDialogProps> = {}) {
  const calls = {
    onCancel: vi.fn(),
    onClosed: vi.fn(),
    notify: vi.fn(),
    onSubmit: vi.fn<(notes: TaskRevisionNotes) => Promise<readonly NoteError[]>>(() =>
      Promise.resolve([]),
    ),
  };
  const element = (extra: Partial<RevisionNotesDialogProps>) => (
    <RevisionNotesDialog roundNo={2} submitting={false} {...calls} {...props} {...extra} />
  );
  const view = render(element({}));
  return {
    ...calls,
    user: userEvent.setup({ pointerEventsCheck: 0 }),
    update: (extra: Partial<RevisionNotesDialogProps>) => {
      view.rerender(element(extra));
    },
  };
}

const field = (name: RegExp) => screen.getByRole("textbox", { name });
const button = (name: string) => screen.getByRole("button", { name });
const unchanged = () => screen.getByRole("checkbox", { name: "本輪未變更指引" });

describe("RevisionNotesDialog", () => {
  it("opens on the first field, with two required fields and the unticked box", () => {
    renderDialog();

    expect(
      screen.getByRole("dialog", { name: "新增試標回合 R2：本輪修訂紀錄" }),
    ).toHaveAccessibleDescription(/^建立下一個試標回合前，請記錄前一輪的發現/);
    expect(field(/前一輪發現摘要/)).toHaveFocus();
    expect(field(/前一輪發現摘要/)).toHaveAttribute("aria-required", "true");
    expect(field(/指引異動摘要/)).toHaveAttribute("aria-required", "true");
    expect(unchanged()).not.toBeChecked();
    expect(screen.queryByRole("textbox", { name: /未變更理由/ })).toBeNull();
  });

  it("缺項時在畫面上擋下: every missing field says so, the first gets focus, a notice lists them", async () => {
    const { user, onSubmit, notify } = renderDialog();

    await user.click(button("建立 R2"));

    expect(field(/前一輪發現摘要/)).toHaveAccessibleDescription(NEEDS_FINDINGS);
    expect(field(/前一輪發現摘要/)).toHaveAttribute("aria-invalid", "true");
    expect(field(/指引異動摘要/)).toHaveAccessibleDescription(NEEDS_CHANGES);
    expect(field(/前一輪發現摘要/)).toHaveFocus();
    expect(notify).toHaveBeenLastCalledWith({
      variant: "error",
      message: "修訂紀錄未完成，無法新增試標回合 R2：前一輪發現摘要、指引異動摘要",
      placement: "bottom-end",
    });

    await user.click(unchanged());
    await user.type(field(/前一輪發現摘要/), FINDINGS);
    await user.click(button("建立 R2"));

    expect(field(/前一輪發現摘要/)).not.toHaveAccessibleDescription();
    expect(field(/未變更理由/)).toHaveAccessibleDescription(NEEDS_REASON);
    expect(field(/未變更理由/)).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("counts blanks as missing", async () => {
    const { user, onSubmit } = renderDialog();
    await user.type(field(/前一輪發現摘要/), "   ");
    await user.type(field(/指引異動摘要/), CHANGES);

    await user.click(button("建立 R2"));

    expect(field(/前一輪發現摘要/)).toHaveAccessibleDescription(NEEDS_FINDINGS);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("切換勾選時文字留著, and only the field on screen is sent", async () => {
    const { user, onSubmit } = renderDialog();
    await user.type(field(/前一輪發現摘要/), FINDINGS);
    await user.type(field(/指引異動摘要/), CHANGES);
    await user.click(unchanged());
    expect(unchanged()).toHaveFocus();
    await user.type(field(/未變更理由/), "測試用的理由");
    await user.click(button("建立 R2"));
    await user.click(unchanged());

    expect(field(/指引異動摘要/)).toHaveValue(CHANGES);
    await user.click(button("建立 R2"));

    expect(onSubmit.mock.calls.map(([notes]) => notes)).toEqual([
      {
        priorRoundFindings: FINDINGS,
        guidelineChangeSummary: null,
        noChangeReason: "測試用的理由",
      },
      { priorRoundFindings: FINDINGS, guidelineChangeSummary: CHANGES, noChangeReason: null },
    ]);
  });

  it("改動某一欄就清掉它的錯誤, and no other field's", async () => {
    const { user } = renderDialog();
    await user.click(button("建立 R2"));

    await user.type(field(/前一輪發現摘要/), "測");

    expect(field(/前一輪發現摘要/)).not.toHaveAttribute("aria-invalid");
    expect(field(/指引異動摘要/)).toHaveAccessibleDescription(NEEDS_CHANGES);
  });

  it("修訂欄位太長: counted in code points, kept whole and not sent", async () => {
    const { user, onSubmit, notify } = renderDialog();
    await user.type(field(/指引異動摘要/), CHANGES);
    await user.click(field(/前一輪發現摘要/));
    await user.paste("😀".repeat(10_001));
    await user.click(button("建立 R2"));

    expect(field(/前一輪發現摘要/)).toHaveAccessibleDescription(
      "最多 10,000 字，目前 10,001 字，請刪減後再建立。",
    );
    expect(field(/前一輪發現摘要/)).toHaveValue("😀".repeat(10_001));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();

    await user.clear(field(/前一輪發現摘要/));
    await user.paste("😀".repeat(10_000));
    await user.click(button("建立 R2"));
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("puts the backend's field errors under their fields and focuses the first", async () => {
    const { user } = renderDialog({
      onSubmit: () =>
        Promise.resolve([{ field: "guidelineChangeSummary", problem: "invalidCharacters" }]),
    });
    await user.type(field(/前一輪發現摘要/), FINDINGS);
    await user.type(field(/指引異動摘要/), CHANGES);

    await user.click(button("建立 R2"));

    await waitFor(() => {
      expect(field(/指引異動摘要/)).toHaveFocus();
    });
    expect(field(/指引異動摘要/)).toHaveAccessibleDescription(
      "內容有無法儲存的字元，請重新輸入這一欄。",
    );
  });

  it("while sending, the fields are read-only and nothing closes it", async () => {
    const { user, onCancel, onSubmit } = renderDialog({ submitting: true });

    expect(field(/前一輪發現摘要/)).toHaveAttribute("readonly");
    expect(unchanged()).toBeDisabled();
    expect(button("建立 R2")).toHaveAttribute("aria-busy", "true");
    await user.click(button("建立 R2"));
    await user.click(button("取消"));
    await user.keyboard("{Escape}");

    expect(onSubmit).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("點遮罩不關, 取消 and Esc do", async () => {
    const { user, onCancel } = renderDialog();
    const mask = document.querySelector("[data-slot='dialog-overlay']");
    if (mask === null) throw new Error("no mask");

    await user.click(mask);
    expect(onCancel).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalled();
  });

  it("關掉對話框就清空, and nothing typed reaches the address or the browser's storage", async () => {
    const { user, update } = renderDialog();
    await user.type(field(/前一輪發現摘要/), FINDINGS);

    act(() => {
      update({ roundNo: null });
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => {
      update({ roundNo: 2 });
    });

    expect(field(/前一輪發現摘要/)).toHaveValue("");
    const stored = JSON.stringify([window.localStorage, window.sessionStorage]);
    expect(window.location.href + stored).not.toContain(FINDINGS);
  });
});
