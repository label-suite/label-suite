/**
 * Where focus goes in the taxonomy tree (ui-design §階層標籤樹 鍵盤、刪除):
 * the visible nodes, the focus after a delete and each navigation key.
 */
import { describe, expect, it } from "vitest";

import type { TreeNode } from "@/components/answer-controls/answer-settings";

import { newLeaf } from "./taxonomy-tree-model";
import {
  ADD_ROOT,
  focusAfterDelete,
  keyOf,
  treeKeyAction,
  visiblePaths,
} from "./taxonomy-tree-nav";

const leaf = (id: string): TreeNode => newLeaf(id, id, "#10B981");
const BRANCH: TreeNode = { id: "emotion", name: "emotion", color: null, children: [leaf("joy")] };
const TREE: TreeNode[] = [BRANCH, leaf("surprise")];
const NONE: ReadonlySet<string> = new Set();
const FOLDED: ReadonlySet<string> = new Set(["emotion"]);

describe("visiblePaths", () => {
  it("lists the children of an expanded branch and hides those of a collapsed one", () => {
    expect(visiblePaths(TREE, NONE).map(keyOf)).toEqual(["0", "0.0", "1"]);
    expect(visiblePaths(TREE, FOLDED).map(keyOf)).toEqual(["0", "1"]);
  });
});

describe("focusAfterDelete", () => {
  it("goes to the parent, else the previous sibling, else the next root, else add-root", () => {
    expect(focusAfterDelete(TREE, [0, 0])).toBe("0");
    expect(focusAfterDelete(TREE, [1])).toBe("0");
    expect(focusAfterDelete(TREE, [0])).toBe("0");
    expect(focusAfterDelete([leaf("only")], [0])).toBe(ADD_ROOT);
    expect(focusAfterDelete([leaf("only")], [])).toBe(ADD_ROOT);
  });
});

describe("treeKeyAction", () => {
  const visible = visiblePaths(TREE, NONE);
  const key = (name: string, path: number[], node: TreeNode, folded = NONE) =>
    treeKeyAction(name, path, node, visible, folded);

  it("moves through the visible nodes and stops at the ends", () => {
    expect(key("ArrowDown", [0], BRANCH)).toEqual({ kind: "focus", path: [0, 0] });
    expect(key("ArrowDown", [1], leaf("surprise"))).toBeNull();
    expect(key("ArrowUp", [0, 0], leaf("joy"))).toEqual({ kind: "focus", path: [0] });
    expect(key("ArrowUp", [0], BRANCH)).toBeNull();
    expect(key("Home", [1], leaf("surprise"))).toEqual({ kind: "focus", path: [0] });
    expect(key("End", [0], BRANCH)).toEqual({ kind: "focus", path: [1] });
  });

  it("expands a collapsed branch, enters an open one and ignores a leaf on right", () => {
    expect(key("ArrowRight", [0], BRANCH, FOLDED)).toEqual({ kind: "toggle", open: true });
    expect(key("ArrowRight", [0], BRANCH)).toEqual({ kind: "focus", path: [0, 0] });
    expect(key("ArrowRight", [1], leaf("surprise"))).toBeNull();
  });

  it("collapses an open branch, goes up from a child and ignores a root leaf on left", () => {
    expect(key("ArrowLeft", [0], BRANCH)).toEqual({ kind: "toggle", open: false });
    expect(key("ArrowLeft", [0, 0], leaf("joy"))).toEqual({ kind: "focus", path: [0] });
    expect(key("ArrowLeft", [1], leaf("surprise"))).toBeNull();
  });

  it("ignores any other key", () => {
    expect(key("a", [0], BRANCH)).toBeNull();
  });

  it("finds no target when the list of visible nodes is empty", () => {
    expect(treeKeyAction("Home", [0], BRANCH, [], NONE)).toBeNull();
    expect(treeKeyAction("End", [0], BRANCH, [], NONE)).toBeNull();
  });
});
