/**
 * The Dialog primitive (shadcn/ui on radix-ui; sidebar-nav design D9): focus
 * goes inside and is trapped, Esc and the close button close it, and focus
 * returns to the element that opened it.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  dialogSizeValues,
  type DialogSize,
} from "./dialog";

/** Props of {@link Sample}. */
interface SampleProps {
  /** Passed through to DialogContent. */
  closeLabel?: string;
}

function Sample({ closeLabel }: SampleProps) {
  return (
    <Dialog>
      <DialogTrigger>Open</DialogTrigger>
      <DialogContent closeLabel={closeLabel}>
        <DialogTitle>Title</DialogTitle>
        <DialogDescription>Description</DialogDescription>
        <button type="button">Inside</button>
      </DialogContent>
    </Dialog>
  );
}

/** Props of {@link Look}. */
interface LookProps {
  /** Passed through to DialogContent. */
  size?: DialogSize;
  /** Passed through to DialogContent. */
  closeLabel?: string;
  /** Passed through to DialogFooter. */
  divided?: boolean;
}

/** An open dialog with all its shared parts, for its look. */
function Look({ size, closeLabel, divided }: LookProps) {
  return (
    <Dialog open>
      <DialogContent size={size} closeLabel={closeLabel}>
        <DialogHeader data-testid="header">
          <DialogTitle>Title</DialogTitle>
          <DialogDescription>Description</DialogDescription>
        </DialogHeader>
        <DialogFooter data-testid="footer" divided={divided}>
          <button type="button">Cancel</button>
          <button type="button">Confirm</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

describe("Dialog", () => {
  it("opens a modal dialog named by its title", async () => {
    const user = userEvent.setup();
    render(<Sample />);
    expect(screen.queryByRole("dialog")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Open" }));

    const dialog = screen.getByRole("dialog", { name: "Title" });
    expect(dialog).toHaveAccessibleDescription("Description");
    expect(dialog).toHaveAttribute("data-slot", "dialog-content");
  });

  it("closes on Esc and gives focus back to the opening button", async () => {
    const user = userEvent.setup();
    render(<Sample />);
    const trigger = screen.getByRole("button", { name: "Open" });

    await user.click(trigger);
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it("puts a named close button first, so focus starts on it, and closes with it", async () => {
    const user = userEvent.setup();
    render(<Sample closeLabel="Close it" />);

    await user.click(screen.getByRole("button", { name: "Open" }));
    const close = screen.getByRole("button", { name: "Close it" });
    expect(close).toHaveFocus();

    await user.click(close);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps Tab inside the dialog", async () => {
    const user = userEvent.setup();
    render(<Sample closeLabel="Close it" />);
    await user.click(screen.getByRole("button", { name: "Open" }));

    await user.tab();
    expect(screen.getByRole("button", { name: "Inside" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Close it" })).toHaveFocus();
  });

  it("has no close button without a close label", async () => {
    const user = userEvent.setup();
    render(<Sample />);

    await user.click(screen.getByRole("button", { name: "Open" }));

    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Inside"]);
  });
});

/** The shared look (prototype `shared/modal.css`; prototype-headings-dialog D3). */
describe("Dialog look", () => {
  it("declares four sizes, in order", () => {
    expect([...dialogSizeValues]).toEqual(["sm", "default", "lg", "xl"]);
  });

  it.each([
    ["sm", "max-w-100", "w-[calc(100%-var(--space-xl))]"],
    ["default", "max-w-130", "w-[calc(100%-var(--space-xl))]"],
    ["lg", "max-w-190", "w-[calc(100%-var(--space-xl))]"],
    ["xl", "max-w-320", "w-[92vw]"],
  ] as const)("limits the %s size to %s", (size, limit, width) => {
    render(<Look size={size} />);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("data-size", size);
    expect(dialog).toHaveClass(limit, width);
  });

  it("is the default size when none is given", () => {
    render(<Look />);

    expect(screen.getByRole("dialog")).toHaveAttribute("data-size", "default");
    expect(screen.getByRole("dialog")).toHaveClass("max-w-130");
  });

  it("darkens and blurs the page behind it", () => {
    render(<Look />);

    const overlay = document.querySelector('[data-slot="dialog-overlay"]');
    expect(overlay).toHaveClass("bg-overlay", "backdrop-blur-xs");
  });

  it("draws the panel, the title and the description as the prototype does", () => {
    render(<Look />);

    expect(screen.getByRole("dialog")).toHaveClass(
      "rounded-(--radius-xl)",
      "p-(--space-xl)",
      "shadow-(--shadow-xl)",
    );
    expect(screen.getByTestId("header")).toHaveClass("gap-(--space-sm)");
    expect(screen.getByText("Title")).toHaveClass(
      "font-heading",
      "text-xl",
      "leading-(--leading-snug)",
      "font-bold",
    );
    expect(screen.getByText("Description")).toHaveClass("leading-(--leading-body-zh)");
  });

  it("keeps room beside the title only when there is a close button", () => {
    const { unmount } = render(<Look closeLabel="Close it" />);
    expect(screen.getByRole("dialog")).toHaveAttribute("data-closable");
    expect(screen.getByTestId("header")).toHaveClass("group-data-closable/dialog:pr-(--space-2xl)");
    expect(screen.getByTestId("header")).not.toHaveClass("pr-(--space-2xl)");
    unmount();

    render(<Look />);
    expect(screen.getByRole("dialog")).not.toHaveAttribute("data-closable");
  });

  it("draws the close button at 32px, clear, on the panel's padding", () => {
    render(<Look closeLabel="Close it" />);

    const close = screen.getByRole("button", { name: "Close it" });
    expect(close).toHaveClass(
      "size-8",
      "top-(--space-xl)",
      "right-(--space-xl)",
      "bg-transparent",
      "hover:bg-surface-subtle",
      "hover:text-foreground",
    );
    expect(close).not.toHaveClass("hover:border-ring");
  });

  it("lays the actions side by side on the right at every width, never reversed", () => {
    render(<Look />);

    const footer = screen.getByTestId("footer");
    expect(footer).toHaveClass("flex", "flex-wrap", "justify-end", "gap-(--space-sm)");
    expect(footer.className).not.toMatch(/reverse|flex-col/);
    expect(footer).not.toHaveClass("border-t");
  });

  it("draws the line above the actions only when divided", () => {
    render(<Look divided />);

    expect(screen.getByTestId("footer")).toHaveClass(
      "mt-(--space-sm)",
      "border-t",
      "border-border",
      "pt-(--space-lg)",
    );
  });
});
