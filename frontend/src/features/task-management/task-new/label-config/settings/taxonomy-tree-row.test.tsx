/**
 * The tree row's two layouts (task-settings-edit review finding 3): New Task
 * keeps one line with the name free to shrink; a caller that turns on
 * `wrapTreeRows` keeps the name at the prototype's minimum width and lets the
 * id and the buttons wrap together. jsdom has no layout, so the classes that
 * make each one are what is checked.
 */
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { renderSettings } from "../label-config.test-helper";

function firstRow(): { row: HTMLElement; name: HTMLElement; id: HTMLElement } {
  const [name] = screen.getAllByTestId("taxonomy-node-name-input");
  const [id] = screen.getAllByTestId("taxonomy-node-id-input");
  const row = name?.closest("[data-testid='taxonomy-treeitem'] > div");
  if (!(row instanceof HTMLElement) || name === undefined || id === undefined) {
    throw new Error("no tree row");
  }
  return { row, name, id };
}

describe("TaxonomyTreeRow layout", () => {
  it("keeps New Task's one-line row by default", () => {
    renderSettings({ keys: ["multi_label"] });

    const { row, name, id } = firstRow();
    expect(row).not.toHaveClass("flex-wrap");
    expect(name.parentElement).toHaveClass("min-w-0");
    expect(id.parentElement).toBe(row);
  });

  it("draws only the delete button red under the pointer, all five alike at rest", () => {
    renderSettings({ keys: ["multi_label"] });

    const [item] = screen.getAllByTestId("taxonomy-treeitem");
    if (item === undefined) throw new Error("no tree item");
    const buttons = within(item)
      .getAllByRole("button")
      .filter((button) => button.classList.contains("size-7"));
    expect(buttons.map((button) => button.dataset.variant)).toEqual([
      "neutral-outline",
      "neutral-outline",
      "neutral-outline",
      "neutral-outline",
      "neutral-outline-error",
    ]);
    for (const button of buttons) {
      expect(button).toHaveClass("size-7", "p-0", "max-[480px]:size-9", "bg-card", "border-border");
      expect(button).toHaveClass("text-foreground");
    }
    expect(buttons.at(-1)).toHaveAccessibleName(/^刪除 /);
  });
});
