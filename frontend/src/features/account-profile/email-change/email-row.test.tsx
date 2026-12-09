/**
 * The Email row (spec account-email-change 「點「變更」進入輸入新 Email 的狀態」
 * 「沒有設定寄信服務時不開放自行換 Email」; ui-design.md §版面與控制項對照 區塊三,
 * §響應式與無障礙). The row only reports the click; switching to the input
 * state belongs to the page.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { EmailRow } from "./email-row";

const NO_MAIL_HINT =
  "這個 Label Suite 還沒有設定寄信服務，無法寄出驗證信，所以暫時不能自行變更 Email。需要變更的話，請聯絡系統管理員。";

function renderRow(available: boolean, onOpen = vi.fn()) {
  render(<EmailRow maskedEmail="ms.***@gmail.com" available={available} onOpen={onOpen} />);
  return onOpen;
}

describe("EmailRow", () => {
  it("shows the masked Email read-only with 變更 on the same row", () => {
    renderRow(true);

    const email = screen.getByRole("textbox", { name: "電子郵件（已遮蔽）" });
    expect(email).toHaveValue("ms.***@gmail.com");
    expect(email).toHaveAttribute("readonly");
    const change = screen.getByRole("button", { name: "變更電子郵件" });
    expect(change).toHaveTextContent("變更");
    expect(screen.getByRole("group", { name: "電子郵件" })).toContainElement(change);
    expect(screen.queryByText(NO_MAIL_HINT)).not.toBeInTheDocument();
  });

  it("[01-04-S17] 進入換 Email 的狀態: 變更 asks the page for the input state", async () => {
    const user = userEvent.setup();
    const onOpen = renderRow(true);

    await user.click(screen.getByRole("button", { name: "變更電子郵件" }));

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("[01-04-S26] 沒有設定寄信服務時變更不可點: aria-disabled, still in the Tab order, the hint under the row", async () => {
    const user = userEvent.setup();
    const onOpen = renderRow(false);

    const change = screen.getByRole("button", { name: "變更電子郵件" });
    expect(change).toHaveAttribute("aria-disabled", "true");
    expect(change).not.toBeDisabled();
    await user.click(change);
    change.focus();
    await user.keyboard("{Enter}");
    expect(onOpen).not.toHaveBeenCalled();

    const hint = screen.getByTestId("email-no-mail-hint");
    expect(hint).toHaveTextContent(NO_MAIL_HINT);
    expect(change).toHaveAccessibleDescription(NO_MAIL_HINT);
  });

  it("[01-04-S26] keeps 變更 reachable with Tab when it cannot be used", async () => {
    const user = userEvent.setup();
    renderRow(false);

    await user.tab();
    await user.tab();

    expect(screen.getByRole("button", { name: "變更電子郵件" })).toHaveFocus();
  });
});

describe("EmailRow locked", () => {
  it("[01-04-S203] shows the masked Email as text with no input, no change button and no hint", () => {
    render(<EmailRow maskedEmail="ms.***@gmail.com" available={false} onOpen={vi.fn()} locked />);

    expect(screen.getByText("ms.***@gmail.com")).toBeInTheDocument();
    expect(screen.getByRole("definition", { name: "電子郵件（已遮蔽）" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText(NO_MAIL_HINT)).not.toBeInTheDocument();
  });
});
