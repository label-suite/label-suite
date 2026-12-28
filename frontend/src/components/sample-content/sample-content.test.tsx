/**
 * One field of an item, shown as text (annotation-workspace-open spec
 * annotation-workspace 「題目照設定全文顯示且只能讀」; ui-design §移到共用處的題目內容).
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { plainClasses } from "@/test/plain-classes";

import { SampleContent } from "./sample-content";

describe("SampleContent", () => {
  it("內容只當文字: a tag and an address are shown letter by letter, with no image and no link", () => {
    const hostile = "<img src=x onerror=alert(1)> https://example.com/?a=1&b=2 **bold**";
    for (const kind of ["text", "raw"] as const) {
      const { container, unmount } = render(
        <SampleContent content={{ kind, text: hostile }} testId="content" />,
      );

      expect(screen.getByTestId("content").textContent).toBe(hostile);
      expect(container.querySelector("img, a, strong, script")).toBeNull();
      unmount();
    }
  });

  it("shows the whole text it is given and keeps its line breaks", () => {
    const long = `第一行\n  第二行\n${"長".repeat(5000)}`;
    render(<SampleContent content={{ kind: "text", text: long }} testId="content" />);

    const block = screen.getByTestId("content");
    expect(block.textContent).toBe(long);
    expect(block).toHaveClass("whitespace-pre-wrap");
    expect(block.className).not.toMatch(/truncate|line-clamp/);
  });

  it("不是文字與沒有內容的欄位: a raw value is in the mono font as it came, an empty one says so", () => {
    const raw = '{\n  "city": "臺北",\n  "rating": 4.10\n}';
    const { rerender } = render(
      <SampleContent content={{ kind: "raw", text: raw }} testId="content" />,
    );
    expect(screen.getByTestId("content").textContent).toBe(raw);
    expect(screen.getByTestId("content")).toHaveClass("font-mono");

    rerender(<SampleContent content={{ kind: "empty", note: "沒有內容" }} testId="content" />);
    const empty = screen.getByTestId("content");
    expect(empty).toHaveTextContent("沒有內容");
    expect(empty).toHaveAttribute("data-empty", "true");
    expect(empty).toHaveClass("text-muted-foreground");
    expect(empty).not.toHaveClass("font-mono");
  });

  it("breaks a long line that has no blank inside the block", () => {
    render(
      <SampleContent
        framed={false}
        content={{ kind: "raw", text: `{"a":"${"x".repeat(3000)}"}` }}
        testId="content"
      />,
    );

    expect(screen.getByTestId("content")).toHaveClass(
      "whitespace-pre-wrap",
      "[overflow-wrap:anywhere]",
    );
  });

  it("has its own frame unless it is told that it is inside a card", () => {
    const { rerender } = render(
      <SampleContent content={{ kind: "text", text: "a" }} testId="content" />,
    );
    const framed = screen.getByTestId("content");
    expect(framed).toHaveClass(
      "border",
      "rounded-(--radius-md)",
      "bg-card",
      "px-4",
      "py-3.5",
      "min-h-10",
    );

    rerender(
      <SampleContent framed={false} content={{ kind: "text", text: "a" }} testId="content" />,
    );
    expect(
      plainClasses(screen.getByTestId("content"), /^(border|rounded|bg-|p[xy]?-|min-h-)/),
    ).toEqual([]);
  });

  it("draws an empty value without a note as an empty block, and a left out one with its note", () => {
    const { rerender } = render(<SampleContent content={{ kind: "empty" }} testId="content" />);
    expect(screen.getByTestId("content")).toBeEmptyDOMElement();
    expect(screen.getByTestId("content")).not.toHaveClass("text-muted-foreground");

    rerender(<SampleContent content={{ kind: "omitted", note: "太大" }} testId="content" />);
    expect(screen.getByTestId("content")).toHaveTextContent("太大");
    expect(screen.getByTestId("content")).toHaveAttribute("data-omitted", "true");
  });
});
