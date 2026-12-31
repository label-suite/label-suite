/**
 * Which tabs have their content, and which clicks the browser keeps
 * (next-step-links design D5, D7).
 */
import { fireEvent, render } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it } from "vitest";

import type { TaskViewerDataRolesItem } from "@/api/generated/label-suite.schemas";

import { TASK_DETAIL_TABS } from "./use-task-detail-params";
import { isTabOpen, opensElsewhere } from "./visible-tabs";

describe("isTabOpen", () => {
  // Until #1258 a reviewer still reads that annotation progress is not open.
  it.each<[TaskViewerDataRolesItem[], string[]]>([
    [["project_leader"], ["annotation-results", "work-log"]],
    [
      ["project_leader", "reviewer"],
      ["annotation-results", "work-log"],
    ],
    [["reviewer"], ["annotation-progress", "annotation-results", "work-log"]],
  ])("%s: the tabs still to come say so instead of their content", (roles, closed) => {
    expect(TASK_DETAIL_TABS.filter((tab) => !isTabOpen(tab, roles))).toEqual(closed);
  });
});

describe("opensElsewhere", () => {
  it.each([
    ["a plain click", {}, false],
    ["Ctrl", { ctrlKey: true }, true],
    ["Command", { metaKey: true }, true],
    ["Shift", { shiftKey: true }, true],
    ["Alt", { altKey: true }, true],
    ["the middle button", { button: 1 }, true],
  ])("%s", (_name, how, elsewhere) => {
    let answer: boolean | null = null;
    const { container } = render(
      createElement("p", {
        onClick: (event) => {
          answer = opensElsewhere(event);
        },
      }),
    );
    const target = container.querySelector("p");
    if (target === null) throw new Error("not drawn");

    fireEvent.click(target, how);

    expect(answer).toBe(elsewhere);
  });
});
