/** The texts to mark up draw what they are given; the caller says what stands for a text left out. */
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { SpanSources } from "./span-sources";

it("draws the caller's words in the place of a text that could not be brought back", () => {
  render(
    <SpanSources
      items={[{ segment: null, name: null, source: { kind: "omitted" } }]}
      marks={[]}
      highlight={null}
      onSelect={vi.fn()}
      omitted={<p>放不下</p>}
      testId="text"
    />,
  );

  expect(screen.getByText("放不下")).toBeInTheDocument();
  expect(screen.queryByTestId("text")).toBeNull();
});
