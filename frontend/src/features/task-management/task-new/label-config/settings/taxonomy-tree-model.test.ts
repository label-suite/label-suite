/**
 * The taxonomy tree's editing model (ui-design §階層標籤樹; spec
 * task-label-config 「階層標籤樹的編輯」「階層標籤的上限與三個入口共用的檢查」).
 */
import { describe, expect, it } from "vitest";

import type { LabelTreeField } from "@/api/generated/label-suite.schemas";
import { readTree, type TreeNode } from "@/components/answer-controls/answer-settings";

import {
  addChild,
  addRoot,
  addSibling,
  countNodes,
  moveNode,
  newLeaf,
  nextNodeId,
  nodeAt,
  removeNode,
  treeMessage,
  treeMessageOf,
  updateNode,
} from "./taxonomy-tree-model";

const leaf = (id: string, color = "#10B981"): TreeNode => newLeaf(id, id, color);
const TREE: TreeNode[] = [
  { id: "emotion", name: "emotion", color: null, children: [leaf("joy"), leaf("anger")] },
  leaf("surprise", "#F59E0B"),
];

const FIELD: LabelTreeField = {
  key: "label_options",
  kind: "label_tree",
  label: "標籤選項",
  hint: null,
  required: true,
  addLabel: "新增根標籤",
  maxDepth: 8,
  maxNodes: 500,
  maxTextLength: 100,
  default: [],
};

describe("taxonomy tree model", () => {
  it("reads a value leniently and walks it in pre-order", () => {
    expect(readTree("x")).toEqual([]);
    expect(countNodes(readTree(TREE))).toBe(4);
  });

  it("gives a new node the first label_{n} not used anywhere", () => {
    expect(nextNodeId([leaf("label_1"), { ...leaf("b"), children: [leaf("label_2")] }])).toBe(
      "label_3",
    );
  });

  it("[03-02-S109] (model half) a leaf getting its first child becomes a branch without a colour", () => {
    const next = addChild(TREE, [1], leaf("label_1"));

    expect(next[1]).toEqual({
      id: "surprise",
      name: "surprise",
      color: null,
      children: [leaf("label_1")],
    });
  });

  it("adds a root at the end and a sibling right after the node", () => {
    expect(addRoot(TREE, leaf("x")).map((node) => node.id)).toEqual(["emotion", "surprise", "x"]);
    expect(addSibling(TREE, [0, 0], leaf("x"))[0]?.children.map((node) => node.id)).toEqual([
      "joy",
      "x",
      "anger",
    ]);
  });

  it("moves a node among its siblings and removes a node with its subtree", () => {
    expect(moveNode(TREE, [1], -1).map((node) => node.id)).toEqual(["surprise", "emotion"]);
    expect(moveNode(TREE, [0], -1)).toEqual(TREE);
    expect(removeNode(TREE, [0]).map((node) => node.id)).toEqual(["surprise"]);
  });

  it("改名不改識別碼: renaming keeps the id", () => {
    const next = updateNode(TREE, [0], (node) => ({ ...node, name: "情緒" }));

    expect(next[0]).toMatchObject({ id: "emotion", name: "情緒" });
  });

  it("does not change its input", () => {
    const before = structuredClone(TREE);

    addChild(TREE, [0], leaf("x"));
    moveNode(TREE, [1], -1);
    removeNode(TREE, [0, 1]);

    expect(TREE).toEqual(before);
  });
});

describe("treeMessage", () => {
  it.each([
    ["an empty tree", [], "empty"],
    ["a repeated id", [leaf("a"), leaf("a")], "duplicateId"],
    ["a blank name", [{ ...leaf("a"), name: " " }], "blank"],
    ["a name over 100 characters", [{ ...leaf("a"), name: "x".repeat(101) }], "tooLong"],
    ["a coloured branch", [{ ...leaf("a"), children: [leaf("b")] }], "branchColor"],
    ["an invalid leaf colour", [{ ...leaf("a"), color: "green" }], "invalidColor"],
    [
      "children that are not a list",
      [{ id: "a", name: "a", color: null, children: "joy" }],
      "children",
    ],
  ])("names %s", (_name, value, message) => {
    expect(treeMessage(FIELD, value)).toBe(message);
  });

  it("names a tree over the limits", () => {
    expect(treeMessage({ ...FIELD, maxNodes: 1 }, [leaf("a"), leaf("b")])).toBe("tooManyNodes");
    expect(
      treeMessage({ ...FIELD, maxDepth: 1 }, [
        { ...leaf("a"), color: null, children: [leaf("b")] },
      ]),
    ).toBe("tooDeep");
  });

  it("has nothing for a valid tree", () => {
    expect(treeMessage(FIELD, TREE)).toBeNull();
  });
});

describe("taxonomy tree model edges", () => {
  it("reads a malformed node as blank fields and an empty branch", () => {
    expect(readTree([null, { id: 1, name: 2, color: 3, children: "x" }])).toEqual([
      { id: "", name: "", color: null, children: [] },
      { id: "", name: "", color: null, children: [] },
    ]);
  });

  it("finds a node by its path and reports a missing one as undefined", () => {
    expect(nodeAt(TREE, [0, 1])?.id).toBe("anger");
    expect(nodeAt(TREE, [0, 5])).toBeUndefined();
    expect(nodeAt(TREE, [])).toBeUndefined();
  });

  it("leaves the tree as it is for an empty path", () => {
    expect(updateNode(TREE, [], (node) => ({ ...node, name: "x" }))).toEqual(TREE);
    expect(removeNode(TREE, []).map((node) => node.id)).toEqual(["surprise"]);
    expect(addSibling(TREE, [], leaf("x")).map((node) => node.id)).toEqual([
      "emotion",
      "x",
      "surprise",
    ]);
    expect(moveNode(TREE, [], -1)).toEqual(TREE);
  });

  it("does not move the last node further down", () => {
    expect(moveNode(TREE, [1], 1)).toEqual(TREE);
  });

  it("words an empty optional tree as no problem", () => {
    expect(treeMessage({ ...FIELD, required: false }, [])).toBeNull();
  });

  it.each([
    ["required", ["label_options"], "empty"],
    ["too_many_nodes", ["label_options"], "tooManyNodes"],
    ["blank_item", ["label_options", 0, "name"], "blank"],
    ["too_long", ["label_options", 0, "name"], "tooLong"],
    ["duplicate_id", ["label_options", 1, "id"], "duplicateId"],
    ["too_deep", ["label_options", 0], "tooDeep"],
    ["branch_color", ["label_options", 0, "color"], "branchColor"],
    ["invalid_color", ["label_options", 0, "color"], "invalidColor"],
    ["wrong_type", ["label_options", 0, "color"], "invalidColor"],
    ["wrong_type", ["label_options", 0, "children"], "children"],
    ["wrong_type", ["label_options", 0, "name"], "blank"],
    ["unknown_key", ["label_options", 0, "x"], null],
  ] as const)("maps the code %s at %j to %s", (code, path, message) => {
    expect(treeMessageOf([...path], code)).toBe(message);
  });
});
