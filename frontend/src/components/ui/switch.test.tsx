import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { Label } from "./label";
import { Switch } from "./switch";

/** Props of {@link Controlled}. */
interface ControlledProps {
  /** Whether the switch starts on. */
  initial?: boolean;
}

/** A controlled switch, the way the notification matrix uses it. */
function Controlled({ initial = false }: ControlledProps) {
  const [checked, setChecked] = useState(initial);
  return <Switch aria-label="試標完成 — 電子郵件" checked={checked} onCheckedChange={setChecked} />;
}

describe("Switch", () => {
  it("is a switch whose aria-checked follows its state", () => {
    render(
      <>
        <Switch aria-label="off sample" checked={false} />
        <Switch aria-label="on sample" checked />
      </>,
    );

    expect(screen.getByRole("switch", { name: "off sample" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    expect(screen.getByRole("switch", { name: "on sample" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("toggles on click", async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    const toggle = screen.getByRole("switch", { name: "試標完成 — 電子郵件" });

    await user.click(toggle);
    expect(toggle).toBeChecked();

    await user.click(toggle);
    expect(toggle).not.toBeChecked();
  });

  it("toggles with Space once focused by Tab", async () => {
    const user = userEvent.setup();
    render(<Controlled initial />);
    const toggle = screen.getByRole("switch", { name: "試標完成 — 電子郵件" });

    await user.tab();
    expect(toggle).toHaveFocus();
    await user.keyboard(" ");

    expect(toggle).not.toBeChecked();
  });

  it("does not toggle and is skipped by Tab when disabled", async () => {
    const user = userEvent.setup();
    render(
      <>
        <Switch aria-label="停用" checked disabled />
        <button type="button">next</button>
      </>,
    );
    const toggle = screen.getByRole("switch", { name: "停用" });

    expect(toggle).toBeDisabled();
    await user.click(toggle);
    expect(toggle).toBeChecked();
    await user.tab();
    expect(screen.getByRole("button", { name: "next" })).toHaveFocus();
  });

  it("takes its accessible name from a Label pointing at it", () => {
    render(
      <>
        <Label htmlFor="notify">站內通知</Label>
        <Switch id="notify" />
      </>,
    );

    expect(screen.getByRole("switch", { name: "站內通知" })).toBeInTheDocument();
  });

  it("draws a visible focus outline and stops sliding under reduced motion", () => {
    render(<Switch aria-label="focus" />);
    const toggle = screen.getByRole("switch", { name: "focus" });
    const thumb = toggle.querySelector('[data-slot="switch-thumb"]');

    expect(toggle.className).toMatch(/focus-visible:outline-ring/);
    // `outline-none` sets the style to none, so the outline has to name its own to be drawn.
    expect(toggle).toHaveClass("focus-visible:outline-solid");
    expect(toggle.className).toMatch(/motion-reduce:transition-none/);
    expect(thumb?.className).toMatch(/motion-reduce:transition-none/);
  });
});
