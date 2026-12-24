/**
 * The action bar's variants (ui-design §控制項變體與底色, M1, M3; spec
 * task-creation 「各步驟的操作列」「送出中不能重複送出」).
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { WizardActionBar, type WizardActionBarProps } from "./wizard-action-bar";

function renderBar(props: Partial<WizardActionBarProps>) {
  const handlers = { onCancel: vi.fn(), onBack: vi.fn(), onNext: vi.fn() };
  render(<WizardActionBar step="startup" canProceed submitting={false} {...handlers} {...props} />);
  return handlers;
}

describe("WizardActionBar", () => {
  it("the startup settings: Next with its right arrow, natively disabled while the count fails", () => {
    renderBar({ step: "startup", canProceed: false });

    const next = screen.getByRole("button", { name: "下一步" });
    expect(next).toBeDisabled();
    expect(next.querySelector("svg")).not.toBeNull();
  });

  it("the guidelines: Create task in Next's place, cta, without an arrow", () => {
    renderBar({ step: "guidelines" });

    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "取消",
      "上一步",
      "建立任務",
    ]);
    const create = screen.getByRole("button", { name: "建立任務" });
    expect(create).toHaveAttribute("data-variant", "cta");
    expect(create.querySelector("svg")).toBeNull();
  });

  it("[03-02-S205] (bar half) while sending: Creating…, busy, and nothing answers a press or a key", async () => {
    const user = userEvent.setup();
    const handlers = renderBar({ step: "guidelines", submitting: true });

    const create = screen.getByRole("button", { name: "建立中…" });
    expect(create).toHaveAttribute("aria-busy", "true");
    expect(create).toHaveAttribute("aria-disabled", "true");
    await user.click(create);
    create.focus();
    await user.keyboard("{Enter}");
    await user.click(screen.getByRole("button", { name: "上一步" }));
    await user.click(screen.getByRole("button", { name: "取消" }));

    expect(screen.getByRole("button", { name: "上一步" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "取消" })).toHaveAttribute("aria-disabled", "true");
    expect(handlers.onNext).not.toHaveBeenCalled();
    expect(handlers.onBack).not.toHaveBeenCalled();
    expect(handlers.onCancel).not.toHaveBeenCalled();
  });
});
