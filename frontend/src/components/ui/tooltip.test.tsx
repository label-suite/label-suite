/**
 * The Tooltip primitive (shadcn/ui on radix-ui; design/system tooltip.md,
 * task-new-output-settings ui-design §共用層異動): the bubble shows while its
 * trigger is focused or hovered, describes the trigger, and Esc hides it
 * without moving focus (the canon's missing Esc).
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

function Sample() {
  return (
    <>
      <button type="button">Before</button>
      <Tooltip>
        <TooltipTrigger aria-label="Help">?</TooltipTrigger>
        <TooltipContent>Shown to annotators above the text.</TooltipContent>
      </Tooltip>
    </>
  );
}

describe("Tooltip", () => {
  it("shows nothing until the trigger is focused", () => {
    render(<Sample />);

    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(screen.getByRole("button", { name: "Help" })).not.toHaveAttribute("aria-describedby");
  });

  it("shows a role=tooltip bubble on focus, which describes the trigger", async () => {
    const user = userEvent.setup();
    render(<Sample />);

    await user.tab();
    await user.tab();

    const trigger = screen.getByRole("button", { name: "Help" });
    expect(trigger).toHaveFocus();
    const bubble = await screen.findByRole("tooltip");
    expect(bubble).toHaveTextContent("Shown to annotators above the text.");
    expect(trigger).toHaveAttribute("aria-describedby", bubble.id);
    expect(trigger).toHaveAccessibleDescription("Shown to annotators above the text.");
  });

  it("shows the bubble on hover", async () => {
    const user = userEvent.setup();
    render(<Sample />);

    await user.hover(screen.getByRole("button", { name: "Help" }));

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Shown to annotators above the text.",
    );
  });

  it("hides the bubble on Esc and leaves focus on the trigger", async () => {
    const user = userEvent.setup();
    render(<Sample />);
    await user.tab();
    await user.tab();
    await screen.findByRole("tooltip");

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(screen.getByRole("button", { name: "Help" })).toHaveFocus();
  });

  it("is a native button, placed above its trigger in the ink colour", async () => {
    const user = userEvent.setup();
    render(<Sample />);
    const trigger = screen.getByRole("button", { name: "Help" });
    expect(trigger.tagName).toBe("BUTTON");
    expect(trigger).toHaveAttribute("type", "button");

    await user.tab();
    await user.tab();
    await screen.findByRole("tooltip");

    const content = document.querySelector('[data-slot="tooltip-content"]');
    expect(content).toHaveAttribute("data-side", "top");
    expect(content?.className).toMatch(/(?:^|\s)bg-foreground(?:\s|$)/);
    expect(content?.className).toMatch(/(?:^|\s)text-card(?:\s|$)/);
  });
});
