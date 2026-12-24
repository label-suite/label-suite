/**
 * What each row of the taxonomy tree asks the editor to do (ui-design §階層標籤樹
 * 規則): every action writes a whole new tree through the editor state.
 */
import type { TFunction } from "i18next";
import type { KeyboardEvent } from "react";
import { describe, expect, it, vi } from "vitest";

import type { TreeNode } from "@/components/answer-controls/answer-settings";

import { deleteNow, rowActions } from "./taxonomy-tree-actions";
import { newLeaf } from "./taxonomy-tree-model";
import { visiblePaths } from "./taxonomy-tree-nav";
import type { TaxonomyTreeState } from "./use-taxonomy-tree";

const leaf = (id: string): TreeNode => newLeaf(id, id, "#10B981");
const TREE: TreeNode[] = [
  { id: "emotion", name: "emotion", color: null, children: [leaf("joy"), leaf("anger")] },
  leaf("surprise"),
];
const t = ((key: string) => key) as unknown as TFunction<"taskNew">;

function fakeState(limit = false) {
  const spies = {
    commit: vi.fn<TaxonomyTreeState["commit"]>(),
    toggle: vi.fn<TaxonomyTreeState["toggle"]>(),
    focusOn: vi.fn<TaxonomyTreeState["focusOn"]>(),
    setActive: vi.fn<TaxonomyTreeState["setActive"]>(),
  };
  const state = {
    ...spies,
    tree: TREE,
    collapsed: new Set<string>(),
    visible: visiblePaths(TREE, new Set()),
    atLimit: () => limit,
    leaf: () => leaf("label_1"),
  } as unknown as TaxonomyTreeState;
  return { state, ...spies };
}

function actionsOf(state: TaxonomyTreeState, path: number[], node: TreeNode, siblings: number) {
  return rowActions(state, { path, node, siblings }, t, vi.fn());
}

function keyEvent(key: string) {
  const preventDefault = vi.fn();
  return {
    event: { key, preventDefault } as unknown as KeyboardEvent<HTMLDivElement>,
    preventDefault,
  };
}

describe("rowActions", () => {
  it("writes a rename, an id and a colour as a whole new tree without moving focus", () => {
    const { state, commit } = fakeState();
    const actions = actionsOf(state, [1], leaf("surprise"), 2);

    actions.onRename("Wow");
    actions.onSetId("wow");
    actions.onColor("#F59E0B");

    expect(commit).toHaveBeenCalledTimes(3);
    expect(commit.mock.calls[0]?.[0][1]).toMatchObject({ name: "Wow" });
    expect(commit.mock.calls[1]?.[0][1]).toMatchObject({ id: "wow" });
    expect(commit.mock.calls[2]?.[0][1]).toMatchObject({ color: "#F59E0B" });
    expect(commit.mock.calls[0]?.slice(1)).toEqual([null, null]);
  });

  it("adds a child, expanding the branch, and focuses it", () => {
    const { state, commit, toggle } = fakeState();

    actionsOf(state, [0], TREE[0] as TreeNode, 2).onAddChild();

    expect(toggle).toHaveBeenCalledWith("emotion", true);
    expect(commit.mock.calls[0]?.[1]).toBe("0.2");
  });

  it("adds a sibling right after the node and focuses it", () => {
    const { state, commit } = fakeState();

    actionsOf(state, [0, 0], leaf("joy"), 2).onAddSibling();

    expect(commit.mock.calls[0]?.[1]).toBe("0.1");
  });

  it("adds nothing once the tree is at its limit", () => {
    const { state, commit, toggle } = fakeState(true);
    const actions = actionsOf(state, [0], TREE[0] as TreeNode, 2);

    actions.onAddChild();
    actions.onAddSibling();

    expect(commit).not.toHaveBeenCalled();
    expect(toggle).not.toHaveBeenCalled();
  });

  it("moves a node among its siblings and stops at both ends", () => {
    const { state, commit } = fakeState();
    const first = actionsOf(state, [0], TREE[0] as TreeNode, 2);
    const last = actionsOf(state, [1], leaf("surprise"), 2);

    first.onMove(-1);
    last.onMove(1);
    expect(commit).not.toHaveBeenCalled();

    first.onMove(1);
    expect(commit.mock.calls[0]?.[1]).toBe("1");
  });

  it("toggles a branch by its current state and remembers the focused row", () => {
    const { state, toggle, setActive } = fakeState();
    const actions = actionsOf(state, [0], TREE[0] as TreeNode, 2);

    actions.onToggle();
    actions.onFocus();

    expect(toggle).toHaveBeenCalledWith("emotion", false);
    expect(setActive).toHaveBeenCalledWith("0");
  });

  it("moves focus on an arrow key, toggles on a collapse key and ignores other keys", () => {
    const { state, focusOn, toggle } = fakeState();
    const actions = actionsOf(state, [0], TREE[0] as TreeNode, 2);

    const down = keyEvent("ArrowDown");
    actions.onKeyDown(down.event);
    expect(focusOn).toHaveBeenCalledWith("0.0");
    expect(down.preventDefault).toHaveBeenCalled();

    actions.onKeyDown(keyEvent("ArrowLeft").event);
    expect(toggle).toHaveBeenCalledWith("emotion", false);

    const other = keyEvent("x");
    actions.onKeyDown(other.event);
    expect(other.preventDefault).not.toHaveBeenCalled();
  });
});

describe("deleteNow", () => {
  it("removes the node at once and moves focus by the delete rule", () => {
    const { state, commit } = fakeState();

    deleteNow(state, [1], "removed");

    expect(commit.mock.calls[0]?.[0].map((node: TreeNode) => node.id)).toEqual(["emotion"]);
    expect(commit.mock.calls[0]?.slice(1)).toEqual(["0", "removed"]);
  });
});
