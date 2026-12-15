/**
 * The multi-label taxonomy tree's editing model (ui-design §階層標籤樹; spec
 * task-label-config 「階層標籤樹的編輯」「刪除階層標籤的節點」). Pure functions
 * over the `label_tree` value; a node is addressed by its index path. Ids are
 * stable: renaming never changes one, and a new node gets `label_{n}`, the
 * first one not used anywhere in the tree. Giving a leaf its first child makes
 * it a branch and removes its colour (S109).
 */
import type { LabelTreeField } from "@/api/generated/label-suite.schemas";

import { validateLabelTree } from "../label-tree-rules";
import {
  settingsProblemCodes,
  type SettingsPath,
  type SettingsProblemCode,
} from "../validate-label-config";

/** One node as the editor reads and writes it. */
export interface TreeNode {
  /** The stable id. */
  id: string;
  /** The display name as typed. */
  name: string;
  /** The colour; null for a branch. */
  color: string | null;
  /** The children, in order. */
  children: TreeNode[];
}

/** Where a node is: its index on each level from the roots. */
export type NodePath = readonly number[];

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The tree in `value`; anything that is not a node list is read as empty. */
export function readTree(value: unknown): TreeNode[] {
  if (!Array.isArray(value)) return [];
  return value.map((item: unknown) => {
    const node = isRecord(item) ? item : {};
    return {
      id: typeof node.id === "string" ? node.id : "",
      name: typeof node.name === "string" ? node.name : "",
      color: typeof node.color === "string" ? node.color : null,
      children: readTree(node.children),
    };
  });
}

/** Every node in pre-order, with its path. */
export function walk(tree: readonly TreeNode[], prefix: NodePath = []): [NodePath, TreeNode][] {
  return tree.flatMap((node, index): [NodePath, TreeNode][] => {
    const path = [...prefix, index];
    return [[path, node], ...walk(node.children, path)];
  });
}

/** How many nodes the tree has. */
export function countNodes(tree: readonly TreeNode[]): number {
  return walk(tree).length;
}

/** The node at `path`; undefined when there is none. */
export function nodeAt(tree: readonly TreeNode[], path: NodePath): TreeNode | undefined {
  let list = tree;
  let found: TreeNode | undefined;
  for (const index of path) {
    found = list[index];
    if (found === undefined) return undefined;
    list = found.children;
  }
  return found;
}

/** The first `label_{n}` id not used anywhere in the tree. */
export function nextNodeId(tree: readonly TreeNode[]): string {
  const used = new Set(walk(tree).map(([, node]) => node.id));
  let index = 1;
  while (used.has(`label_${String(index)}`)) index += 1;
  return `label_${String(index)}`;
}

/** The tree with the list holding `path`'s node replaced by `change(list)`. */
function updateList(
  tree: readonly TreeNode[],
  parent: NodePath,
  change: (list: TreeNode[]) => TreeNode[],
): TreeNode[] {
  const [head, ...rest] = parent;
  if (head === undefined) return change([...tree]);
  return tree.map((node, index) =>
    index === head ? { ...node, children: updateList(node.children, rest, change) } : node,
  );
}

/** The tree with the node at `path` replaced by `change(node)`. */
export function updateNode(
  tree: readonly TreeNode[],
  path: NodePath,
  change: (node: TreeNode) => TreeNode,
): TreeNode[] {
  const index = path.at(-1);
  if (index === undefined) return [...tree];
  return updateList(tree, path.slice(0, -1), (list) =>
    list.map((node, i) => (i === index ? change(node) : node)),
  );
}

/** A new leaf. */
export function newLeaf(id: string, name: string, color: string): TreeNode {
  return { id, name, color, children: [] };
}

/** Appends a root. */
export function addRoot(tree: readonly TreeNode[], leaf: TreeNode): TreeNode[] {
  return [...tree, leaf];
}

/** Appends a child; a leaf getting its first child becomes a branch without a colour. */
export function addChild(tree: readonly TreeNode[], path: NodePath, leaf: TreeNode): TreeNode[] {
  return updateNode(tree, path, (node) => ({
    ...node,
    color: null,
    children: [...node.children, leaf],
  }));
}

/** Inserts a sibling right after the node. */
export function addSibling(tree: readonly TreeNode[], path: NodePath, leaf: TreeNode): TreeNode[] {
  const index = path.at(-1) ?? 0;
  return updateList(tree, path.slice(0, -1), (list) => [
    ...list.slice(0, index + 1),
    leaf,
    ...list.slice(index + 1),
  ]);
}

/** Moves the node one place up (-1) or down (+1) among its siblings. */
export function moveNode(tree: readonly TreeNode[], path: NodePath, delta: -1 | 1): TreeNode[] {
  const index = path.at(-1) ?? 0;
  return updateList(tree, path.slice(0, -1), (list) => {
    const target = index + delta;
    const moving = list[index];
    const other = list[target];
    if (moving === undefined || other === undefined) return list;
    const next = [...list];
    next[target] = moving;
    next[index] = other;
    return next;
  });
}

/** Removes the node and everything under it. */
export function removeNode(tree: readonly TreeNode[], path: NodePath): TreeNode[] {
  const index = path.at(-1) ?? 0;
  return updateList(tree, path.slice(0, -1), (list) => list.filter((_, i) => i !== index));
}

/** What the tree's error line says, by the first problem of the field. */
export type TreeMessage =
  | "empty"
  | "tooManyNodes"
  | "blank"
  | "tooLong"
  | "duplicateId"
  | "tooDeep"
  | "branchColor"
  | "invalidColor"
  | "children";

const RANK = new Map<SettingsProblemCode, number>(settingsProblemCodes.map((code, i) => [code, i]));

/**
 * The tree error line a problem of a `label_tree` field reads as; null for a
 * code the tree has no sentence for. The settings editor words its tree
 * problems with the same sentences (clarification Q28).
 */
export function treeMessageOf(path: SettingsPath, code: SettingsProblemCode): TreeMessage | null {
  switch (code) {
    case "required":
      return "empty";
    case "too_many_nodes":
      return "tooManyNodes";
    case "blank_item":
      return "blank";
    case "too_long":
      return "tooLong";
    case "duplicate_id":
      return "duplicateId";
    case "too_deep":
      return "tooDeep";
    case "branch_color":
      return "branchColor";
    case "invalid_color":
      return "invalidColor";
    case "wrong_type":
      if (path.at(-1) === "color") return "invalidColor";
      return path.at(-1) === "children" ? "children" : "blank";
    default:
      return null;
  }
}

/**
 * The tree's first problem as its error line, from the same rules the whole
 * config is checked with (spec 「階層標籤的上限與三個入口共用的檢查」); null
 * when the tree passes. An empty tree counts as a problem only when required.
 */
export function treeMessage(field: LabelTreeField, value: unknown): TreeMessage | null {
  if (Array.isArray(value) && value.length === 0) return field.required ? "empty" : null;
  const [first] = validateLabelTree(field, [field.key], value).sort(
    (a, b) => (RANK.get(a[1]) ?? 0) - (RANK.get(b[1]) ?? 0),
  );
  return first === undefined ? null : treeMessageOf(first[0], first[1]);
}
