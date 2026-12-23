/**
 * The output type tags, read-only and named by the page that uses them
 * (annotation-list-shell ui-design §移到共用處的部分; spec 03-01 S37, S39, S40).
 * The component reads no locale file and no catalog: names arrive as props.
 */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { OutputTypeTags } from "./output-type-tags";

describe("OutputTypeTags", () => {
  it("[03-01-S37] draws one read-only tag per type, in the given order", () => {
    render(
      <OutputTypeTags
        label="Output types: B, A"
        tags={[
          { key: "b", name: "B", group: "single" },
          { key: "a", name: "A", group: "relation" },
        ]}
      />,
    );

    const tags = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(tags.map((tag) => tag.textContent)).toEqual(["B", "A"]);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("[03-01-S40] names the whole group with the label it is given", () => {
    render(
      <OutputTypeTags
        label="輸出類型：甲、乙"
        tags={[{ key: "a", name: "甲", group: "single" }]}
      />,
    );

    expect(screen.getByRole("list", { name: "輸出類型：甲、乙" })).toBeInTheDocument();
  });

  it("colours a tag by its group and keeps the neutral default for a group the palette lacks", () => {
    render(
      <OutputTypeTags
        label="x"
        tags={[
          { key: "a", name: "有色", group: "scoring" },
          { key: "b", name: "未知", group: "no_such_group" },
          { key: "c", name: "沒有組", group: undefined },
        ]}
      />,
    );

    expect(screen.getByText("有色").className).toContain("--data-task-type-scoring-bg");
    expect(screen.getByText("未知").className).toContain("bg-surface-subtle");
    expect(screen.getByText("沒有組").className).toContain("bg-surface-subtle");
  });

  it("[03-01-S39] shows the key as it is for a type the platform's list lacks (probe_output)", () => {
    render(<OutputTypeTags label="x" tags={[{ key: "probe_output" }]} />);

    expect(screen.getByText("probe_output")).toBeVisible();
    expect(screen.getByText("probe_output").className).toContain("bg-surface-subtle");
  });
});
