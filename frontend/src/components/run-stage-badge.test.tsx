/**
 * The annotation stage badge (annotation-list-shell ui-design §移到共用處的部分;
 * task-list D18, D25): the page passes the stage and its words.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { RunStageBadge } from "./run-stage-badge";

describe("RunStageBadge", () => {
  it.each([
    ["dry_run", "neutral"],
    ["official_run", "official"],
    [null, "neutral"],
  ] as const)("draws stage %s in the %s variant with the words it is given", (stage, variant) => {
    render(<RunStageBadge stage={stage} label="給定的字" />);

    expect(screen.getByText("給定的字")).toHaveAttribute("data-variant", variant);
  });

  it("has the small radius of the task badges, not the pill", () => {
    render(<RunStageBadge stage="dry_run" label="試標" />);

    expect(screen.getByText("試標").className).toContain("rounded-(--radius-sm)");
  });
});
