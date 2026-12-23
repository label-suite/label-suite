/**
 * One text of an item pair under its name (ui-design §兩塊原文; spec
 * task-label-config 「項目對的原文分成上下兩塊」).
 */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { plainClasses } from "@/test/plain-classes";

import { SegmentBlock } from "./segment-block";

describe("SegmentBlock", () => {
  it("is a group named by the item name above its content, 8px apart", () => {
    render(
      <SegmentBlock name="premise">
        <p>王小明睡著了</p>
      </SegmentBlock>,
    );
    const group = screen.getByRole("group", { name: "premise" });

    expect(group).toBe(screen.getByTestId("preview-segment"));
    expect(group.firstElementChild).toBe(screen.getByTestId("preview-item-name"));
    expect(within(group).getByText("王小明睡著了")).toBeInTheDocument();
    expect(plainClasses(group, /^gap-/)).toEqual(["gap-(--space-sm)"]);
  });

  it("shows a long name whole and wraps it, in the label style as typed", () => {
    const long = "n".repeat(100);
    render(<SegmentBlock name={long}>內容</SegmentBlock>);
    const name = screen.getByTestId("preview-item-name");

    expect(name).toHaveTextContent(long);
    expect(name).toHaveClass(
      "text-(length:--text-label)",
      "font-semibold",
      "text-muted-foreground",
      "[overflow-wrap:anywhere]",
    );
    expect(name.className).not.toMatch(/truncate|uppercase|line-clamp/);
  });

  it("is only the content for a single item", () => {
    const { container } = render(
      <SegmentBlock name={null}>
        <p>原文</p>
      </SegmentBlock>,
    );

    expect(screen.queryByRole("group")).toBeNull();
    expect(container.innerHTML).toBe("<p>原文</p>");
  });
});
