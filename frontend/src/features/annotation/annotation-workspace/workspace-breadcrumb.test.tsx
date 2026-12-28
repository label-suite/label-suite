/** The bar at the top of the workspace; what an annotator sees in it is tested on the page. */
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";

import { WorkspaceBreadcrumb } from "./workspace-breadcrumb";

afterEach(() => {
  vi.restoreAllMocks();
});

it.each([
  ["fits", 300, null],
  ["is longer than the bar", 500, "0"],
])("a place that %s: the keyboard can scroll it only when there is more", (_what, width, stop) => {
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(300);
  vi.spyOn(Element.prototype, "scrollWidth", "get").mockReturnValue(width);
  render(
    <MemoryRouter>
      <WorkspaceBreadcrumb
        trail={{
          kind: "task",
          task: "任務",
          listHref: "/list",
          place: "審核單位 s-1 · 很長的名字",
        }}
      />
    </MemoryRouter>,
  );

  expect(screen.getByRole("navigation").getAttribute("tabindex")).toBe(stop);
});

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
