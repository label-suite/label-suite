/**
 * The switch row of steps three and four (ui-design §元件樹 IsolationToggleRow,
 * ForceDisplayToggleRow; the prototype's `.toggle-row` and `--plain`).
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ToggleRow } from "./toggle-row";

describe("ToggleRow", () => {
  it("names the switch by its title and describes it by its description", () => {
    render(
      <ToggleRow
        id="iso"
        title="資料隔離"
        description="預設啟用"
        checked
        onCheckedChange={vi.fn()}
      />,
    );

    const toggle = screen.getByRole("switch", { name: "資料隔離" });
    expect(toggle).toBeChecked();
    expect(toggle).toHaveAccessibleDescription("預設啟用");
  });

  it("toggles with Space and reports the new state", async () => {
    const change = vi.fn();
    render(
      <ToggleRow id="iso" title="資料隔離" description="說明" checked onCheckedChange={change} />,
    );

    screen.getByRole("switch").focus();
    await userEvent.keyboard(" ");

    expect(change).toHaveBeenCalledWith(false);
  });

  it("has a frame unless it is plain", () => {
    const { rerender } = render(
      <ToggleRow id="a" title="T" description="D" checked={false} onCheckedChange={vi.fn()} />,
    );
    expect(screen.getByTestId("toggle-row")).toHaveClass("border");

    rerender(
      <ToggleRow
        id="a"
        title="T"
        description="D"
        checked={false}
        plain
        onCheckedChange={vi.fn()}
      />,
    );
    expect(screen.getByTestId("toggle-row")).not.toHaveClass("border");
  });
});
