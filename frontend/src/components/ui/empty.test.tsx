import { render, screen } from "@testing-library/react";
import { Layers } from "lucide-react";
import { describe, expect, it } from "vitest";

import { Empty, EmptyCompact } from "./empty";

describe("Empty", () => {
  it("shows its title and description", () => {
    render(<Empty title="No data yet" description="Why it is empty, and what to do next" />);

    expect(screen.getByText("No data yet")).toBeVisible();
    expect(screen.getByText("Why it is empty, and what to do next")).toBeVisible();
  });

  it("draws another Lucide icon when one is given", () => {
    const { container } = render(<Empty icon={Layers} title="t" description="d" />);

    expect(container.querySelector("svg")).toHaveClass("lucide-layers");
  });

  it("uses the Lucide Inbox icon, hidden from assistive technology", () => {
    const { container } = render(<Empty title="No data yet" description="Nothing here" />);
    const icon = container.querySelector("svg");

    expect(icon).not.toBeNull();
    expect(icon).toHaveClass("lucide-inbox");
    expect(icon).toHaveAttribute("aria-hidden", "true");
  });

  it("renders an optional action", () => {
    render(
      <Empty
        title="No data yet"
        description="Nothing here"
        action={<button type="button">Create</button>}
      />,
    );

    expect(screen.getByRole("button", { name: "Create" })).toBeVisible();
  });

  it("sits on the subtle surface, not on the disabled-control colour", () => {
    const { container } = render(<Empty title="No data yet" description="Nothing here" />);
    const panel = container.firstElementChild;

    expect(panel).toHaveClass("bg-surface-subtle");
    expect(panel).not.toHaveClass("bg-control-disabled");
  });
});

describe("EmptyCompact", () => {
  it("is a description-only notice in a dashed box, with no icon or title (empty-state.md .empty-state-compact)", () => {
    const { container } = render(<EmptyCompact>尚無異動紀錄</EmptyCompact>);

    const box = screen.getByText("尚無異動紀錄");
    expect(box).toHaveAttribute("data-variant", "compact");
    expect(box).toHaveClass("border-dashed", "text-muted-foreground");
    expect(container.querySelector("svg")).toBeNull();
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("sets its text in the meta type size, not a hardcoded 13px", () => {
    render(<EmptyCompact>尚無異動紀錄</EmptyCompact>);

    const box = screen.getByText("尚無異動紀錄");
    expect(box).toHaveClass("text-(length:--text-meta)");
    expect(box).not.toHaveClass("text-[13px]");
  });
});
