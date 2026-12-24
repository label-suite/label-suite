/**
 * Deleting taxonomy nodes (ui-design §階層標籤樹 規則, §刪除分支確認; spec
 * task-label-config 「刪除階層標籤的節點」; clarification Q9, Q21).
 */
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import type { TreeNode } from "@/components/answer-controls/answer-settings";
import { i18n } from "@/lib/i18n";

import { renderSettings } from "../label-config.test-helper";
import type { OutputSettingsValue } from "../output-config";

const leaf = (id: string): TreeNode => ({ id, name: id, color: "#10B981", children: [] });
const branch = (id: string, children: TreeNode[]): TreeNode => ({
  id,
  name: id,
  color: null,
  children,
});

function setup(tree: TreeNode[]) {
  const user = userEvent.setup();
  const latest: { values: Record<string, OutputSettingsValue> } = { values: {} };
  renderSettings({
    keys: ["multi_label"],
    initial: { multi_label: { label_options: tree, max_selections: 0, allow_bypass: true } },
    onValues: (values) => {
      latest.values = values;
    },
  });
  const ids = () => {
    const value = latest.values.multi_label?.label_options;
    return Array.isArray(value)
      ? (value as TreeNode[]).map((node) => [node.id, node.children.map((child) => child.id)])
      : null;
  };
  return { user, ids };
}

function live(): string {
  return screen.getByTestId("taxonomy-tree-editor").querySelector("[aria-live]")?.textContent ?? "";
}

describe("deleting taxonomy nodes", () => {
  it("[03-02-S110] a branch asks first; the mask does not close it; cancel keeps the tree and returns focus", async () => {
    const { user, ids } = setup([branch("emotion", [leaf("joy"), leaf("anger")])]);
    const remove = screen.getByRole("button", { name: "刪除 emotion" });

    await user.click(remove);

    const dialog = screen.getByRole("alertdialog", { name: "刪除標籤分支？" });
    expect(dialog).toHaveTextContent("將一併刪除此分支與其 2 個子節點，此操作無法復原。");
    expect(screen.getByRole("button", { name: "刪除" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "取消" })).toBeInTheDocument();

    const overlay = document.querySelector("[data-slot='dialog-overlay']");
    if (overlay !== null) await user.click(overlay);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(ids()).toBeNull();
    expect(remove).toHaveFocus();
  });

  it("says label or labels in English by the count", async () => {
    await i18n.changeLanguage("en");
    try {
      const { user } = setup([branch("emotion", [leaf("joy")])]);
      await user.click(screen.getByRole("button", { name: "Delete emotion" }));

      expect(screen.getByRole("alertdialog")).toHaveTextContent(
        "This deletes the branch and its 1 descendant label. This action cannot be undone.",
      );
    } finally {
      await i18n.changeLanguage("zh-TW");
    }
  });

  it("[03-02-S111] a leaf goes at once and is announced", async () => {
    const { user, ids } = setup([leaf("emotion"), leaf("surprise")]);

    await user.click(screen.getByRole("button", { name: "刪除 surprise" }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(ids()).toEqual([["emotion", []]]);
    expect(live()).toBe("已刪除標籤。");
  });

  it("[03-02-S167] (tree half) deleting a branch moves focus to the previous node and says how many went", async () => {
    const { user, ids } = setup([leaf("surprise"), branch("emotion", [leaf("joy")])]);

    await user.click(screen.getByRole("button", { name: "刪除 emotion" }));
    await user.click(screen.getByRole("button", { name: "刪除" }));

    expect(ids()).toEqual([["surprise", []]]);
    expect(screen.getByRole("treeitem", { name: "surprise" })).toHaveFocus();
    expect(live()).toBe("已刪除「emotion」與底下 1 個子標籤。");
  });

  it("刪除第一個根節點後焦點移到後一個: focus goes to the next root", async () => {
    const { user } = setup([leaf("emotion"), leaf("surprise")]);

    await user.click(screen.getByRole("button", { name: "刪除 emotion" }));

    expect(screen.getByRole("treeitem", { name: "surprise" })).toHaveFocus();
  });

  it("a child's deletion moves focus to its parent", async () => {
    const { user } = setup([branch("emotion", [leaf("joy"), leaf("anger")])]);

    await user.click(screen.getByRole("button", { name: "刪除 anger" }));

    expect(screen.getByRole("treeitem", { name: "emotion" })).toHaveFocus();
  });

  it("刪光節點後焦點移到新增根標籤: an empty tree focuses the add button and shows the error", async () => {
    const { user } = setup([leaf("emotion")]);

    await user.click(screen.getByRole("button", { name: "刪除 emotion" }));

    expect(screen.getByRole("button", { name: "新增根標籤" })).toHaveFocus();
    expect(screen.getByTestId("taxonomy-tree-error")).toHaveTextContent("請至少新增一個標籤。");
  });
});
