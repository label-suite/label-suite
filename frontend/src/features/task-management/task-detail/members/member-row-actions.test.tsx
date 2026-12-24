/**
 * A row's actions (spec task-members 「操作欄的順序固定」「邀請中的人只能重寄或
 * 移除」「最後一位專案負責人不能停用或移除」; spec task-invitations 「沒有寄信
 * 服務時不能重寄」): 移除 then 停用 or 啟用, an invitation with 移除 and
 * 重寄邀請, and blocked buttons with their reason.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { TaskMemberDataStatus } from "@/api/generated/label-suite.schemas";

import { memberRowAccess } from "./member-row-access";
import { MemberRowActions } from "./member-row-actions";

const LABEL = { name: "林小華", role: "標記員" };

interface Options {
  lastActiveLeader?: boolean;
  busy?: "remove" | "toggle" | null;
  mail?: boolean;
  resending?: boolean;
}

function renderActions(
  status: TaskMemberDataStatus,
  { lastActiveLeader = false, busy = null, mail = true, resending = false }: Options = {},
) {
  const onRemove = vi.fn();
  const onToggle = vi.fn();
  const onResend = vi.fn();
  render(
    <MemberRowActions
      rowId="r1"
      label={LABEL}
      access={memberRowAccess({ status, lastActiveLeader }, true, mail)}
      busy={busy}
      resending={resending}
      onRemove={onRemove}
      onToggle={onToggle}
      onResend={onResend}
    />,
  );
  return { onRemove, onToggle, onResend };
}

describe("MemberRowActions", () => {
  it("puts 移除 before 停用 for an active row, both named after the person and role", () => {
    renderActions("active");

    const buttons = screen.getAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual(["移除", "停用"]);
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
      "移除林小華（標記員）",
      "停用林小華（標記員）",
    ]);
    expect(buttons[0]).toHaveAttribute("data-variant", "error-soft");
    expect(buttons[1]).toHaveAttribute("data-variant", "warning-soft");
  });

  it("offers 啟用 for a disabled row", () => {
    renderActions("disabled");

    expect(screen.getByRole("button", { name: "啟用林小華（標記員）" })).toHaveAttribute(
      "data-variant",
      "success-soft",
    );
  });

  it.each(["invited", "invitation_expired"] as const)(
    "puts 移除 before 重寄邀請 for a row that is %s, both named after the person and role",
    async (status) => {
      const user = userEvent.setup();
      const { onResend, onRemove } = renderActions(status);

      const [remove, resend, ...others] = screen.getAllByRole("button");
      expect(others).toEqual([]);
      expect(remove).toHaveTextContent(/^移除$/);
      expect(remove).toHaveAccessibleName("移除林小華（標記員）");
      expect(remove).toHaveAttribute("data-variant", "error-soft");
      expect(resend).toHaveTextContent(/^重寄邀請$/);
      expect(resend).toHaveAccessibleName("重寄邀請給林小華（標記員）");
      expect(resend).toHaveAttribute("data-variant", "neutral-outline");

      await user.click(screen.getByRole("button", { name: "重寄邀請給林小華（標記員）" }));
      expect(onResend).toHaveBeenCalledOnce();
      expect(onRemove).not.toHaveBeenCalled();
    },
  );

  it("沒有寄信服務時不能重寄: blocks 重寄邀請 with its reason and leaves 移除 alone", async () => {
    const user = userEvent.setup();
    const { onRemove, onResend } = renderActions("invited", { mail: false });

    const reason = screen.getByText("這個平台沒有設定寄信服務，無法重寄邀請。");
    expect(reason).toHaveAttribute("data-testid", "member-resend-no-mail");
    const resend = screen.getByRole("button", { name: "重寄邀請給林小華（標記員）" });
    expect(resend).toHaveAttribute("aria-disabled", "true");
    expect(resend).toHaveAttribute("aria-describedby", reason.id);
    await user.click(resend);
    expect(resend).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onResend).not.toHaveBeenCalled();

    const remove = screen.getByRole("button", { name: "移除林小華（標記員）" });
    expect(remove).not.toHaveAttribute("aria-describedby");
    await user.click(remove);
    expect(onRemove).toHaveBeenCalledOnce();
  });

  it("shows 重寄邀請 loading while the mail is sent, and takes no press on 移除", async () => {
    const user = userEvent.setup();
    const { onRemove, onResend } = renderActions("invited", { resending: true });

    const resend = screen.getByRole("button", { name: "重寄邀請給林小華（標記員）" });
    expect(resend).toHaveAttribute("aria-busy", "true");
    expect(resend).toHaveTextContent(/^重寄邀請$/);
    const remove = screen.getByRole("button", { name: "移除林小華（標記員）" });
    expect(remove).toHaveAttribute("aria-disabled", "true");
    expect(remove).not.toHaveAttribute("aria-busy");
    await user.click(resend);
    await user.click(remove);
    expect(onResend).not.toHaveBeenCalled();
    expect(onRemove).not.toHaveBeenCalled();
  });

  it("blocks the last active leader's two buttons with the reason they point to", async () => {
    const user = userEvent.setup();
    const { onRemove, onToggle } = renderActions("active", { lastActiveLeader: true });

    const reason = screen.getByText("最後一位專案負責人不能停用或移除");
    for (const button of screen.getAllByRole("button")) {
      expect(button).toHaveAttribute("aria-disabled", "true");
      expect(button).toHaveAttribute("aria-describedby", reason.id);
      await user.click(button);
    }
    expect(onRemove).not.toHaveBeenCalled();
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("shows the waiting button as loading", () => {
    renderActions("active", { busy: "toggle" });

    expect(screen.getByRole("button", { name: "停用林小華（標記員）" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
  });
});
