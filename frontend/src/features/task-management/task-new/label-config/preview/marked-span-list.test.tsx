/**
 * The marked list under a span preview (spec task-label-config 「預覽的作答
 * chip、已標記清單、原文塊與刪除鈕照原型呈現」). jsdom has no layout, so the look is
 * checked by class; the row's and the button's heights are measured in
 * e2e/task-management/task-new-step-two.spec.ts.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { plainClasses } from "@/test/plain-classes";

import { MarkedSpanList, type MarkedSpan } from "./marked-span-list";

const SPANS: MarkedSpan[] = [
  { label: "ORG", text: "台積電", start: 0, end: 3, color: "var(--data-entity-1)" },
  { label: "PER", text: "張忠謀", start: 6, end: 9, color: "var(--data-entity-2)" },
];

function firstRow(): HTMLElement {
  const [row] = screen.getAllByRole("listitem");
  if (row === undefined) throw new Error("expected a row");
  return row;
}

describe("MarkedSpanList", () => {
  it("已標記清單的列、徽章與位置: a subtle row without a border, 4px 10px inside, caption text", () => {
    render(<MarkedSpanList title="已標記清單" spans={SPANS} onDelete={vi.fn()} />);
    const row = firstRow();

    expect(plainClasses(row, /^bg-/)).toEqual(["bg-surface-subtle"]);
    expect(plainClasses(row, /^border/)).toEqual([]);
    expect(plainClasses(row, /^rounded/)).toEqual(["rounded-(--radius-md)"]);
    expect(plainClasses(row, /^p[xy]?-/)).toEqual(["px-2.5", "py-1"]);
    expect(plainClasses(row, /^gap-/)).toEqual(["gap-(--space-sm)"]);
    expect(plainClasses(row, /^text-\(length:/)).toEqual(["text-(length:--text-caption)"]);
    expect(plainClasses(row, /^leading-/)).toEqual(["leading-(--leading-body-zh)"]);
  });

  it("draws the type badge 4px round, bold, 1px 6px inside, on the type's colour", () => {
    render(<MarkedSpanList title="已標記清單" spans={SPANS} onDelete={vi.fn()} />);
    const badge = within(firstRow()).getByText("ORG");

    expect(plainClasses(badge, /^rounded/)).toEqual(["rounded-(--radius-sm)"]);
    expect(plainClasses(badge, /^font-/)).toEqual(["font-bold"]);
    expect(plainClasses(badge, /^p[xy]?-/)).toEqual(["px-1.5", "py-px"]);
    expect(plainClasses(badge, /^text-\(length:/)).toEqual(["text-(length:--text-label)"]);
    expect(plainClasses(badge, /^bg-/)).toEqual(["bg-(--badge-color)"]);
    expect(badge).toHaveClass("text-primary-foreground");
  });

  it("writes the position in the monospace label text, muted", () => {
    render(<MarkedSpanList title="已標記清單" spans={SPANS} onDelete={vi.fn()} />);
    const position = within(firstRow()).getByText("(0, 3)");

    expect(plainClasses(position, /^font-/)).toEqual(["font-mono"]);
    expect(plainClasses(position, /^text-/)).toEqual([
      "text-(length:--text-label)",
      "text-muted-foreground",
    ]);
  });

  it("清單的「刪除」鈕是透明底紅框: the shared Button's error-outline in 2xs, with nothing overridden", () => {
    render(<MarkedSpanList title="已標記清單" spans={SPANS} onDelete={vi.fn()} />);
    const button = within(firstRow()).getByRole("button", { name: "刪除" });

    expect(button).toHaveAttribute("data-variant", "error-outline");
    expect(button).toHaveAttribute("data-size", "2xs");
    expect(button.className).toBe(cn(buttonVariants({ variant: "error-outline", size: "2xs" })));
  });

  it("樣式修正不改行為: the badge, the text, the position and 刪除 in order; one press deletes that one mark", async () => {
    const onDelete = vi.fn();
    render(<MarkedSpanList title="已標記清單" spans={SPANS} onDelete={onDelete} />);

    expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      "ORG台積電(0, 3)刪除",
      "PER張忠謀(6, 9)刪除",
    ]);
    await userEvent.setup().click(within(firstRow()).getByRole("button", { name: "刪除" }));
    expect(onDelete.mock.calls).toEqual([[0]]);
  });

  it("兩段同起訖有兩列: rows with the same offsets are both listed, with no duplicate key", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const same = { label: "PER", text: "小明", start: 0, end: 2, color: "var(--data-entity-2)" };
    render(<MarkedSpanList title="已標記清單" spans={[same, same]} onDelete={vi.fn()} />);

    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it("draws neither the list nor its title without a mark", () => {
    const { container } = render(
      <MarkedSpanList title="已標記清單" spans={[]} onDelete={vi.fn()} />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it("窄螢幕不破版: keeps a long text on one line with an ellipsis and the list at most 160px high", () => {
    const text = "很長的文字".repeat(28);
    render(
      <MarkedSpanList
        title="已標記清單"
        spans={[{ label: "ORG", text, start: 0, end: 140, color: "var(--data-entity-1)" }]}
        onDelete={vi.fn()}
      />,
    );

    expect(screen.getByText(text)).toHaveClass("truncate", "min-w-0", "flex-1");
    expect(screen.getByRole("list")).toHaveClass("max-h-40", "overflow-y-auto");
  });
});
