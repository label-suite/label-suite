/**
 * The background reference of an item (annotation-workspace-open ui-design
 * §移到共用處的題目內容): its words and its level come from outside, and two of
 * them on one page do not share an id.
 */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { EvidenceBlock } from "./evidence-block";
import { SampleContent } from "./sample-content";

const BLOCKS = [
  { name: "restaurant", content: <SampleContent content={{ kind: "text", text: "甲" }} /> },
  { name: "menu", content: <SampleContent content={{ kind: "text", text: "乙" }} /> },
];

describe("EvidenceBlock", () => {
  it("shows each field under its name, in the order given, below the title it is given", () => {
    render(<EvidenceBlock title="背景參考" headingLevel={2} testId="evidence" blocks={BLOCKS} />);

    const region = screen.getByRole("region", { name: "背景參考" });
    expect(region).toBe(screen.getByTestId("evidence"));
    expect(within(region).getByRole("heading", { level: 2 })).toHaveTextContent("背景參考");
    expect(region).toHaveTextContent(/背景參考restaurant甲menu乙/);
  });

  it("has a title of its own when two are on the page", () => {
    render(
      <>
        <EvidenceBlock title="一" headingLevel={4} blocks={BLOCKS} />
        <EvidenceBlock title="二" headingLevel={4} blocks={BLOCKS} />
      </>,
    );

    expect(screen.getByRole("region", { name: "一" })).toBeVisible();
    expect(screen.getByRole("region", { name: "二" })).toBeVisible();
  });
});
