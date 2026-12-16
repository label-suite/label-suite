/**
 * The 「YAML」「JSON」 buttons (spec 03-02 S170; clarification Q22): while the
 * editor holds unsaved text both stay focusable and refuse to switch. New Task
 * names the reason in a hidden description; the settings tab passes a visible
 * note instead (task-settings-edit design D10, ui-design W12).
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ConfigFormatButtons } from "./config-format-buttons";

const NOTE = "設定內容改過還沒套用，先按「套用」才能切換寫法。";

describe("ConfigFormatButtons", () => {
  it("switches while it can", async () => {
    const onFormat = vi.fn();
    render(<ConfigFormatButtons format="yaml" canSwitch onFormat={onFormat} />);

    await userEvent.setup().click(screen.getByRole("button", { name: "JSON" }));

    expect(onFormat).toHaveBeenCalledWith("json");
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it("locks both buttons with the hidden New Task reason when no note is given", async () => {
    const onFormat = vi.fn();
    render(<ConfigFormatButtons format="yaml" canSwitch={false} onFormat={onFormat} />);
    const json = screen.getByRole("button", { name: "JSON" });

    await userEvent.setup().click(json);

    expect(onFormat).not.toHaveBeenCalled();
    expect(json).toHaveAttribute("aria-disabled", "true");
    expect(json).toHaveAccessibleDescription("請先儲存 Code 內容");
    expect(screen.queryByText("請先儲存 Code 內容")).not.toBeVisible();
  });

  it("shows the caller's lockedNote under the buttons while locked", () => {
    render(
      <ConfigFormatButtons format="json" canSwitch={false} onFormat={vi.fn()} lockedNote={NOTE} />,
    );

    expect(screen.getByText(NOTE)).toBeVisible();
    expect(screen.getByRole("button", { name: "YAML" })).toHaveAccessibleDescription(NOTE);
    expect(screen.getByRole("button", { name: "YAML" })).toHaveAttribute("aria-disabled", "true");
  });

  it("hides the note while switching is possible", () => {
    render(<ConfigFormatButtons format="json" canSwitch onFormat={vi.fn()} lockedNote={NOTE} />);

    expect(screen.queryByText(NOTE)).toBeNull();
  });
});
