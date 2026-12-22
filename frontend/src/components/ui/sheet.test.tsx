/**
 * Sheet (design/system sheet.md): the side panel on Radix Dialog. It slides in
 * from the right (desktop) or rises from the bottom (phone); focus moves inside
 * and stays there, Esc and a click on the mask close it, and focus returns to
 * the button that opened it.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  sheetSideValues,
  type SheetSide,
} from "./sheet";

function Sample({ side }: { side?: SheetSide }) {
  return (
    <Sheet>
      <SheetTrigger>查看異動紀錄</SheetTrigger>
      <SheetContent side={side} closeLabel="關閉">
        <SheetHeader>
          <SheetTitle>異動紀錄</SheetTitle>
          <SheetDescription>目標帳號：Mei Lin</SheetDescription>
        </SheetHeader>
        <SheetBody>
          <button type="button">紀錄裡的按鈕</button>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

describe("Sheet", () => {
  it("declares the right and bottom sides", () => {
    expect([...sheetSideValues]).toEqual(["right", "bottom"]);
  });

  it("opens a modal dialog named by its title and described by its subtitle", async () => {
    const user = userEvent.setup();
    render(<Sample />);

    await user.click(screen.getByRole("button", { name: "查看異動紀錄" }));

    const panel = screen.getByRole("dialog", { name: "異動紀錄" });
    expect(panel).toHaveAccessibleDescription("目標帳號：Mei Lin");
    expect(panel).toHaveAttribute("data-side", "right");
  });

  it("sets its subtitle in the meta type size, not a hardcoded 13px", async () => {
    const user = userEvent.setup();
    render(<Sample />);

    await user.click(screen.getByRole("button", { name: "查看異動紀錄" }));

    const subtitle = screen.getByText("目標帳號：Mei Lin");
    expect(subtitle).toHaveClass("text-(length:--text-meta)");
    expect(subtitle).not.toHaveClass("text-[13px]");
  });

  it("moves focus to the close button first and keeps Tab inside", async () => {
    const user = userEvent.setup();
    render(<Sample />);

    await user.click(screen.getByRole("button", { name: "查看異動紀錄" }));
    const close = screen.getByRole("button", { name: "關閉" });
    expect(close).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "紀錄裡的按鈕" })).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
  });

  it("closes on Esc and gives focus back to the button that opened it", async () => {
    const user = userEvent.setup();
    render(<Sample />);
    const trigger = screen.getByRole("button", { name: "查看異動紀錄" });

    await user.click(trigger);
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it("closes from its close button", async () => {
    const user = userEvent.setup();
    render(<Sample />);

    await user.click(screen.getByRole("button", { name: "查看異動紀錄" }));
    await user.click(screen.getByRole("button", { name: "關閉" }));

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes on a click on the mask, 60% of the one overlay token and not blurred", async () => {
    const user = userEvent.setup();
    render(<Sample />);

    await user.click(screen.getByRole("button", { name: "查看異動紀錄" }));
    const overlay = document.querySelector<HTMLElement>('[data-slot="sheet-overlay"]');
    expect(overlay).not.toBeNull();
    expect(overlay).toHaveClass("bg-overlay/60");
    expect(overlay?.className).not.toMatch(/blur/);
    if (overlay !== null) await user.click(overlay);

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("draws its title and close button as the prototype's drawer does", async () => {
    const user = userEvent.setup();
    render(<Sample />);

    await user.click(screen.getByRole("button", { name: "查看異動紀錄" }));

    expect(screen.getByRole("heading", { name: "異動紀錄" })).toHaveClass(
      "font-heading",
      "text-xl",
      "leading-(--leading-normal)",
      "font-bold",
    );
    const close = screen.getByRole("button", { name: "關閉" });
    expect(close).toHaveClass(
      "size-8",
      "top-(--space-lg)",
      "right-(--space-lg)",
      "bg-transparent",
      "hover:bg-surface-subtle",
      "hover:text-foreground",
    );
    expect(close).not.toHaveClass("hover:border-ring");
  });

  it("rises from the bottom, full width and 72% high, when asked", async () => {
    const user = userEvent.setup();
    render(<Sample side="bottom" />);

    await user.click(screen.getByRole("button", { name: "查看異動紀錄" }));

    const panel = screen.getByRole("dialog");
    expect(panel).toHaveAttribute("data-side", "bottom");
    expect(panel).toHaveClass("inset-x-0", "bottom-0", "h-[72vh]");
  });

  it("slides in only when the user has not asked for less motion", async () => {
    const user = userEvent.setup();
    render(<Sample />);

    await user.click(screen.getByRole("button", { name: "查看異動紀錄" }));

    expect(screen.getByRole("dialog").className).toMatch(
      /(?:^|\s)motion-safe:animate-sheet-in-right(?:\s|$)/,
    );
  });
});
