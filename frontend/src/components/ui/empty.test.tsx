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

describe("Empty, table-cell size", () => {
  it("draws no icon and no dashed box, centred within 520px (empty-state.md .empty-state-cell)", () => {
    const { container } = render(
      <Empty size="cell" title="尚無任務" description="建立第一個任務後，它會出現在這裡。" />,
    );
    const cell = container.firstElementChild;

    expect(cell).toHaveAttribute("data-variant", "cell");
    expect(container.querySelector("svg")).toBeNull();
    expect(cell).not.toHaveClass("border-dashed");
    expect(cell).not.toHaveClass("bg-surface-subtle");
    expect(cell).toHaveClass("mx-auto", "w-full", "max-w-[520px]", "text-center");
  });

  it("sets its title in 20px bold and keeps the description and action", () => {
    render(
      <Empty
        size="cell"
        title="尚無任務"
        description="建立第一個任務後，它會出現在這裡。"
        action={<button type="button">重試</button>}
      />,
    );

    expect(screen.getByText("尚無任務")).toHaveClass("text-[20px]", "font-bold");
    expect(screen.getByText("建立第一個任務後，它會出現在這裡。")).toBeVisible();
    expect(screen.getByRole("button", { name: "重試" })).toBeVisible();
  });

  it("stays the panel size when no size is given", () => {
    const { container } = render(<Empty title="t" description="d" />);

    expect(container.firstElementChild).toHaveAttribute("data-variant", "panel");
    expect(container.firstElementChild).toHaveClass("border-dashed");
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

describe("Empty page size", () => {
  it("draws no frame and no icon, only a centred description with the page padding", () => {
    const { container } = render(<Empty size="page" description="Nothing matches" />);
    const root = container.firstElementChild;

    expect(root).toHaveAttribute("data-variant", "page");
    expect(root).toHaveClass("text-center", "py-(--space-2xl)", "px-(--space-lg)");
    expect(root).not.toHaveClass("border-dashed");
    expect(container.querySelector("svg")).toBeNull();
    expect(screen.getByText("Nothing matches")).toBeVisible();
    expect(container.querySelectorAll("p")).toHaveLength(1);
  });

  it("draws the title at 14px and 600 when one is given, and the action under the description", () => {
    render(
      <Empty
        size="page"
        title="No data yet"
        description="Nothing here"
        action={<button type="button">Back</button>}
      />,
    );

    expect(screen.getByText("No data yet")).toHaveClass(
      "text-(length:--text-caption)",
      "font-semibold",
    );
    expect(screen.getByRole("button", { name: "Back" })).toBeVisible();
  });
});
