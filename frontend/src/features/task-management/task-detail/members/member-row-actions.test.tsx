/**
 * A row's actions (spec task-members 「操作欄的順序固定」「邀請中的人只能移除」
 * 「最後一位專案負責人不能停用或移除」): 移除 then 停用 or 啟用, an invitation
 * with 移除 only, and the last leader's buttons blocked with their reason.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { memberRowAccess } from "./member-row-access";
import { MemberRowActions } from "./member-row-actions";

const LABEL = { name: "林小華", role: "標記員" };

function renderActions(
  status: "active" | "disabled" | "invited",
  lastActiveLeader = false,
  busy: "remove" | "toggle" | null = null,
) {
  const onRemove = vi.fn();
  const onToggle = vi.fn();
  render(
    <MemberRowActions
      rowId="r1"
      label={LABEL}
      access={memberRowAccess({ status, lastActiveLeader }, true)}
      busy={busy}
      onRemove={onRemove}
      onToggle={onToggle}
    />,
  );
  return { onRemove, onToggle };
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

  it("offers only 移除 for an invitation", () => {
    renderActions("invited");

    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["移除"]);
  });

  it("blocks the last active leader's two buttons with the reason they point to", async () => {
    const user = userEvent.setup();
    const { onRemove, onToggle } = renderActions("active", true);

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
    renderActions("active", false, "toggle");

    expect(screen.getByRole("button", { name: "停用林小華（標記員）" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
  });
});
