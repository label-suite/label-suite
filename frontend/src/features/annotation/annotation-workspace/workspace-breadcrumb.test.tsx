/** The bar at the top of the workspace; what an annotator sees in it is tested on the page. */
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";

import { WorkspaceBreadcrumb } from "./workspace-breadcrumb";

it.each([
  ["審核作業", "審核作業"],
  [undefined, "標記作業"],
])("names its first level %s as %s", (root, expected) => {
  render(
    <MemoryRouter>
      <WorkspaceBreadcrumb
        root={root}
        trail={{ kind: "task", task: "任務", listHref: "/list", place: "審核單位 s-1 · 王小明" }}
      />
    </MemoryRouter>,
  );

  expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
    expected,
    "任務",
    "審核單位 s-1 · 王小明",
  ]);
});
