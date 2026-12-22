/**
 * The Tooltip primitive (shadcn/ui on radix-ui; design/system tooltip.md,
 * task-new-output-settings ui-design §共用層異動): the bubble shows while its
 * trigger is focused or hovered, describes the trigger, and Esc hides it
 * without moving focus (the canon's missing Esc).
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { Tooltip, TooltipAnchor, TooltipContent, TooltipTrigger } from "./tooltip";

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

/** An ordinary button described by a bubble through the unstyled anchor. */
function AnchoredSample() {
  return (
    <>
      <button type="button">Before</button>
      <Tooltip>
        <TooltipAnchor>
          <button type="button" className="sample-own-class">
            Annotation
          </button>
        </TooltipAnchor>
        <TooltipContent>Join a task first.</TooltipContent>
      </Tooltip>
    </>
  );
}

describe("TooltipAnchor", () => {
  it("adds no style of its own to the element it wraps", () => {
    render(<AnchoredSample />);

    const anchored = screen.getByRole("button", { name: "Annotation" });
    expect(anchored).toHaveAttribute("class", "sample-own-class");
    expect(anchored).toHaveAttribute("type", "button");
  });

  it("shows the bubble when the wrapped element is hovered", async () => {
    const user = userEvent.setup();
    render(<AnchoredSample />);

    await user.hover(screen.getByRole("button", { name: "Annotation" }));

    expect(await screen.findByRole("tooltip")).toHaveTextContent("Join a task first.");
  });

  it("shows the bubble when the wrapped element is focused, and Esc hides it", async () => {
    const user = userEvent.setup();
    render(<AnchoredSample />);

    await user.tab();
    await user.tab();
    const anchored = screen.getByRole("button", { name: "Annotation" });
    expect(anchored).toHaveFocus();
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Join a task first.");
    expect(anchored).toHaveAccessibleDescription("Join a task first.");

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(anchored).toHaveFocus();
  });
});

/**
 * A navigation item described by its own visually hidden sentence, with the
 * nav-hint bubble showing the same sentence (ui-design §元件樹 NavHintBubble).
 */
function NavHintSample() {
  return (
    <Tooltip>
      <TooltipAnchor describedByBubble={false}>
        <span role="link" aria-disabled="true" tabIndex={0} aria-describedby="sample-hint">
          Dataset analysis
          <span id="sample-hint" hidden>
            Only for project leads.
          </span>
        </span>
      </TooltipAnchor>
      <TooltipContent variant="navHint" side="right">
        Only for project leads.
      </TooltipContent>
    </Tooltip>
  );
}

describe("TooltipContent navHint variant", () => {
  it("is hidden from assistive technology, so the item's own description is read once", async () => {
    const user = userEvent.setup();
    render(<NavHintSample />);

    await user.tab();
    const item = screen.getByRole("link", { name: "Dataset analysis" });
    expect(item).toHaveFocus();
    await screen.findByRole("tooltip", { hidden: true });

    const content = document.querySelector('[data-slot="tooltip-content"]');
    expect(content).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(item).toHaveAttribute("aria-describedby", "sample-hint");
    expect(item).toHaveAccessibleDescription("Only for project leads.");
  });

  it("uses the ink fill, the on-ink text, line height 1.6 and the 280px cap", async () => {
    const user = userEvent.setup();
    render(<NavHintSample />);

    await user.hover(screen.getByRole("link", { name: "Dataset analysis" }));
    await screen.findByRole("tooltip", { hidden: true });

    const content = document.querySelector('[data-slot="tooltip-content"]');
    expect(content).toHaveAttribute("data-side", "right");
    expect(content).toHaveAttribute("data-variant", "navHint");
    const classes = content?.className.split(/\s+/) ?? [];
    expect(classes).toContain("bg-foreground");
    expect(classes).toContain("text-on-ink");
    expect(classes).toContain("leading-(--leading-body)");
    expect(classes).toContain("max-w-[min(280px,calc(100vw-32px))]");
    expect(classes).not.toContain("text-card");
    expect(classes).not.toContain("max-w-80");
    expect(classes).not.toContain("leading-relaxed");
  });

  it("leaves the help variant as it was: readable, card-coloured text", async () => {
    const user = userEvent.setup();
    render(<Sample />);

    await user.hover(screen.getByRole("button", { name: "Help" }));
    await screen.findByRole("tooltip");

    const content = document.querySelector('[data-slot="tooltip-content"]');
    expect(content).not.toHaveAttribute("aria-hidden");
    expect(content).toHaveAttribute("data-variant", "help");
  });
});
