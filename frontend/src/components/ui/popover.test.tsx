/**
 * The Popover primitive (shadcn/ui on radix-ui; workspace-tabs design D11):
 * the caller picks the first focused element, and Esc or a click outside
 * closes it and gives focus back to the button that opened it.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { Popover, PopoverContent, PopoverTrigger } from "./popover";

/** Props of {@link Sample}. */
interface SampleProps {
  /** When true, the content moves focus to its filter field on open. */
  focusFilter?: boolean;
}

function Sample({ focusFilter = false }: SampleProps) {
  return (
    <>
      <Popover>
        <PopoverTrigger>Open</PopoverTrigger>
        <PopoverContent
          aria-label="Sample popover"
          onOpenAutoFocus={(event) => {
            if (!focusFilter) return;
            event.preventDefault();
            document.getElementById("sample-filter")?.focus();
          }}
        >
          <button type="button">First</button>
          <input id="sample-filter" aria-label="Filter" />
        </PopoverContent>
      </Popover>
      <p>Outside</p>
    </>
  );
}

describe("Popover", () => {
  it("opens a floating panel from its trigger", async () => {
    const user = userEvent.setup();
    render(<Sample />);
    const trigger = screen.getByRole("button", { name: "Open" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    await user.click(trigger);

    const panel = screen.getByRole("dialog", { name: "Sample popover" });
    expect(panel).toHaveAttribute("data-slot", "popover-content");
    expect(trigger).toHaveAttribute("aria-expanded", "true");
  });

  it("lets the caller choose the first focused element", async () => {
    const user = userEvent.setup();
    render(<Sample focusFilter />);

    await user.click(screen.getByRole("button", { name: "Open" }));

    expect(screen.getByRole("textbox", { name: "Filter" })).toHaveFocus();
  });

  it("closes on Esc and gives focus back to the trigger", async () => {
    const user = userEvent.setup();
    render(<Sample focusFilter />);
    const trigger = screen.getByRole("button", { name: "Open" });

    await user.click(trigger);
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it("closes on a click outside", async () => {
    const user = userEvent.setup();
    render(<Sample />);

    await user.click(screen.getByRole("button", { name: "Open" }));
    await user.click(screen.getByText("Outside"));

    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
