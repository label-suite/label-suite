/**
 * The Accordion primitive (shadcn/ui on radix-ui; task-new-output-settings
 * ui-design §共用層異動, design/system accordion.md): several panels open at
 * once, native button triggers tied to their regions, and a collapsed panel's
 * fields out of the Tab order.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "./accordion";

/** Props of {@link Sample}. */
interface SampleProps {
  /** The panels open on first render. */
  defaultValue?: string[];
}

function Sample({ defaultValue = [] }: SampleProps) {
  return (
    <>
      <Accordion defaultValue={defaultValue}>
        <AccordionItem value="first">
          <AccordionTrigger>First panel</AccordionTrigger>
          <AccordionContent>
            <input aria-label="First field" />
          </AccordionContent>
        </AccordionItem>
        <AccordionItem value="second">
          <AccordionTrigger>Second panel</AccordionTrigger>
          <AccordionContent>
            <input aria-label="Second field" />
          </AccordionContent>
        </AccordionItem>
      </Accordion>
      <button type="button">After</button>
    </>
  );
}

describe("Accordion", () => {
  it("keeps several panels open at once, and closing one leaves the other", async () => {
    const user = userEvent.setup();
    render(<Sample />);
    const first = screen.getByRole("button", { name: "First panel" });
    const second = screen.getByRole("button", { name: "Second panel" });

    await user.click(first);
    await user.click(second);

    expect(first).toHaveAttribute("aria-expanded", "true");
    expect(second).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("textbox", { name: "First field" })).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Second field" })).toBeVisible();

    await user.click(first);

    expect(first).toHaveAttribute("aria-expanded", "false");
    expect(second).toHaveAttribute("aria-expanded", "true");
    expect(screen.queryByRole("textbox", { name: "First field" })).toBeNull();
  });

  it("uses native buttons that Enter and Space toggle", async () => {
    const user = userEvent.setup();
    render(<Sample />);
    const first = screen.getByRole("button", { name: "First panel" });
    expect(first.tagName).toBe("BUTTON");
    expect(first).toHaveAttribute("type", "button");

    first.focus();
    await user.keyboard("{Enter}");
    expect(first).toHaveAttribute("aria-expanded", "true");
    await user.keyboard(" ");
    expect(first).toHaveAttribute("aria-expanded", "false");
  });

  it("ties each trigger to its region, which the panel title names", () => {
    render(<Sample defaultValue={["first"]} />);
    const first = screen.getByRole("button", { name: "First panel" });

    const region = screen.getByRole("region", { name: "First panel" });
    expect(first).toHaveAttribute("aria-controls", region.id);
    expect(region).toContainElement(screen.getByRole("textbox", { name: "First field" }));
  });

  it("leaves a collapsed panel's fields out of the Tab order", async () => {
    const user = userEvent.setup();
    render(<Sample defaultValue={["first"]} />);

    await user.tab();
    expect(screen.getByRole("button", { name: "First panel" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("textbox", { name: "First field" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Second panel" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "After" })).toHaveFocus();
  });

  it("draws a focus outline and drops the motion when reduced motion is asked for", () => {
    render(<Sample />);
    const trigger = screen.getByRole("button", { name: "First panel" });

    expect(trigger.className).toMatch(/(?:^|\s)focus-visible:outline-ring(?:\s|$)/);
    expect(trigger.className).toMatch(/(?:^|\s)motion-reduce:transition-none(?:\s|$)/);
    const chevron = trigger.querySelector("svg");
    expect(chevron).not.toBeNull();
    expect(chevron).toHaveAttribute("aria-hidden", "true");
    expect(chevron?.getAttribute("class")).toMatch(/(?:^|\s)motion-reduce:transition-none(?:\s|$)/);
  });
});
