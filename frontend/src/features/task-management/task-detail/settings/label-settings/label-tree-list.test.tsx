/** The read-only label tree (spec task-settings 「階層標籤用縮排清單」「階層清單是純唯讀」). */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { LabelTreeList } from "./label-tree-list";

const TREE = [
  {
    name: "情緒",
    children: [{ name: "負向", children: [{ name: "悲傷", children: [] }] }],
  },
];

describe("LabelTreeList", () => {
  it("階層標籤用縮排清單: one row per level, each further in, named by its path", () => {
    render(<LabelTreeList label="標籤選項" nodes={TREE} />);

    const group = screen.getByRole("group", { name: "標籤選項" });
    const items = within(group).getAllByRole("listitem");
    expect(items.map((item) => item.getAttribute("aria-label"))).toEqual([
      "情緒",
      "情緒 › 負向",
      "情緒 › 負向 › 悲傷",
    ]);
    expect(within(group).getAllByRole("list")).toHaveLength(3);
    expect(items[2]?.closest("ul")?.parentElement).toHaveClass("pl-(--space-md)");
  });

  it("階層清單是純唯讀: nothing to press, and a click changes nothing", async () => {
    const { container } = render(<LabelTreeList label="標籤選項" nodes={TREE} />);
    const before = container.innerHTML;

    await userEvent.setup().click(screen.getByText("悲傷"));

    expect(container.querySelector("button, input, [role='checkbox'], [aria-expanded]")).toBeNull();
    expect(container.innerHTML).toBe(before);
  });
});
