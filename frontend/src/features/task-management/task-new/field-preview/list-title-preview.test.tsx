/**
 * The labeling list preview (spec 03-02 §清單標題 第 6–7 條): auto titles show
 * in full, as the labeling list shows them, wrapping rather than cut by CSS;
 * a chosen field's 40-character cut and 「…」 come from the data.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ListTitlePreview } from "./list-title-preview";

function items(): HTMLElement[] {
  return screen.getAllByTestId("list-title-preview-item");
}

describe("ListTitlePreview", () => {
  it("shows a long auto title in full, wrapping, with no CSS truncation", () => {
    const long = `${"長".repeat(300)}${"x".repeat(500)}`;

    render(<ListTitlePreview lines={[{ kind: "text", text: long }]} />);

    const [item] = items();
    expect(item).toHaveTextContent(long);
    expect(item?.className).not.toMatch(/\btruncate\b|text-ellipsis|overflow-hidden|line-clamp/);
    expect(item?.className).toMatch(/break-words|\[overflow-wrap:anywhere\]/);
  });

  it("keeps a chosen field's cut title with its 「…」 from the data, and the blank and row lines", () => {
    render(
      <ListTitlePreview
        lines={[
          { kind: "text", text: `${"字".repeat(40)}…` },
          { kind: "blank" },
          { kind: "row", row: 3 },
        ]}
      />,
    );

    expect(items().map((item) => item.textContent)).toEqual([
      `${"字".repeat(40)}…`,
      "（空白）",
      "3",
    ]);
  });
});
