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
import { expectPreviewTitle, gapAround } from "./answer-controls.test-helper";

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

describe("MarkedSpanList: an item pair", () => {
  const LONG = "n".repeat(100);
  const same = { label: "PER", text: "小明", start: 0, end: 2, color: "var(--data-entity-2)" };
  function renderPair(names = ["前提", "假設"]) {
    const spans = names.map((itemName) => ({ ...same, itemName }));
    render(<MarkedSpanList title="已標記清單" spans={spans} onDelete={vi.fn()} />);
  }

  it("兩段同字同起訖時分得出來: the badge, the text, the name, the position and 刪除 in order", () => {
    renderPair();

    expect(
      screen
        .getAllByRole("listitem")
        .map((row) =>
          Array.from(row.querySelectorAll("*:not(:has(*))"), (node) => node.textContent),
        ),
    ).toEqual([
      ["PER", "小明", "前提", "(0, 2)", "刪除"],
      ["PER", "小明", "假設", "(0, 2)", "刪除"],
    ]);
  });

  it("writes the name once, whole in the DOM, muted in the label size", () => {
    renderPair([LONG]);

    const name = screen.getByText(LONG);
    expect(name).toHaveClass("truncate", "text-(length:--text-label)", "text-muted-foreground");
    expect(plainClasses(name, /^font-/)).toEqual([]);
  });

  it("puts the name and position on a second line below 384px, the name at most 96px above", () => {
    renderPair([LONG]);
    const name = screen.getByText(LONG);

    expect(screen.getByRole("list")).toHaveClass("@container", "max-h-40", "overflow-y-auto");
    expect(firstRow()).toHaveClass("grid", "@sm:flex");
    expect(name.parentElement).toHaveClass("col-span-full", "row-start-2");
    expect(name).toHaveClass("@sm:max-w-24");
    expect(plainClasses(name, /^max-w-/)).toEqual([]);
    expect(screen.getByText("(0, 2)")).toHaveClass("shrink-0", "whitespace-nowrap");
  });

  it("單一項目的列沒有名稱: the row's elements and classes stay as they were", () => {
    render(<MarkedSpanList title="已標記清單" spans={SPANS} onDelete={vi.fn()} />);

    expect(screen.getByRole("list").className).toBe(
      "flex max-h-40 flex-col gap-(--space-xs) overflow-y-auto",
    );
    expect(firstRow().className).toBe(
      "flex items-center gap-(--space-sm) rounded-(--radius-md) bg-surface-subtle px-2.5 py-1 text-(length:--text-caption) leading-(--leading-body-zh)",
    );
    expect(firstRow().children).toHaveLength(4);
  });

  it("titles the list in dark bold caption text, 6px above its rows, which stay 4px apart", () => {
    render(<MarkedSpanList title="已標記清單" spans={SPANS} onDelete={vi.fn()} />);
    const title = screen.getByRole("heading", { level: 5, name: "已標記清單" });

    expectPreviewTitle(title);
    expect(gapAround(title)).toEqual(["gap-1.5"]);
    expect(plainClasses(screen.getByRole("list"), /^gap-/)).toEqual(["gap-(--space-xs)"]);
  });

  it("leaves nothing behind without a mark, so no gap is left either", () => {
    const { container } = render(
      <MarkedSpanList title="已標記清單" spans={[]} onDelete={vi.fn()} />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});

describe("the marks of a dialogue in the list", () => {
  const position = (index: number) => {
    const row = screen.getAllByRole("listitem")[index];
    if (row === undefined) throw new Error("no row");
    return within(row).queryByTestId("span-position")?.textContent ?? null;
  };
  const ENTITY = { label: "ORG", text: "台北", color: "var(--data-entity-1)" };

  it("writes the turn's number before the place, and only what is known of it", () => {
    const onDelete = vi.fn();
    render(
      <MarkedSpanList
        title="已標記實體"
        spans={[
          { ...ENTITY, start: 3, end: 15, turn: "0" },
          { ...ENTITY, turn: "0" },
          { ...ENTITY, turn: null },
        ]}
        onDelete={onDelete}
      />,
    );
    expect([position(0), position(1), position(2)]).toEqual(["(#0: 3, 15)", "(#0)", null]);
    const [, , last] = screen.getAllByRole("listitem");
    expect(last?.textContent).toBe("ORG台北刪除");
    expect(screen.getAllByRole("button", { name: "刪除" })).toHaveLength(3);
  });

  it("shortens a long number at 96px, whole under the pointer, and never the place", () => {
    const long = "u".repeat(40);
    render(
      <MarkedSpanList title="已標記實體" spans={[{ ...ENTITY, start: 3, end: 15, turn: long }]} />,
    );
    const number = screen.getByText(`#${long}`);
    expect(number).toHaveClass("max-w-24", "truncate");
    expect(number).toHaveAttribute("title", `#${long}`);
    expect(screen.getByTestId("span-position")).toHaveClass("shrink-0", "whitespace-nowrap");
    expect(position(0)).toBe(`(#${long}: 3, 15)`);
  });
});
