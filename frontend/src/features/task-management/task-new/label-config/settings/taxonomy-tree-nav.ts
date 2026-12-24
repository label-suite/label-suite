/**
 * Where focus goes in the taxonomy tree (ui-design §階層標籤樹 鍵盤、刪除;
 * spec task-label-config 「用鍵盤走訪標籤樹」; clarification Q9). Pure.
 */
import type { NodePath, TreeNode } from "@/components/answer-controls/answer-settings";

/** The focus key of 「新增根標籤」. */
export const ADD_ROOT = "add-root";

/** A node's focus key, its path joined with dots. */
export function keyOf(path: NodePath): string {
  return path.join(".");
}

/** The nodes a reader can reach: every root, and the children of expanded branches. */
export function visiblePaths(
  tree: readonly TreeNode[],
  collapsed: ReadonlySet<string>,
): NodePath[] {
  const paths: NodePath[] = [];
  const visit = (list: readonly TreeNode[], prefix: NodePath) => {
    list.forEach((node, index) => {
      const path = [...prefix, index];
      paths.push(path);
      if (!collapsed.has(node.id)) visit(node.children, path);
    });
  };
  visit(tree, []);
  return paths;
}

/**
 * Where focus goes after the node at `path` is deleted: its parent; else the
 * previous sibling; else, for the first root, the next one (now at its path);
 * else 「新增根標籤」.
 */
export function focusAfterDelete(tree: readonly TreeNode[], path: NodePath): string {
  const index = path.at(-1) ?? 0;
  const parent = path.slice(0, -1);
  if (parent.length > 0) return keyOf(parent);
  if (index > 0) return keyOf([index - 1]);
  return tree.length > 1 ? keyOf([0]) : ADD_ROOT;
}

/** What a key on a tree item does. */
export type TreeKeyAction =
  { kind: "focus"; path: NodePath } | { kind: "toggle"; open: boolean } | null;

/**
 * A key on the tree item at `path`: up and down move through the visible
 * nodes, Home and End to the first and last; right expands a collapsed branch
 * or enters its first child; left collapses an open branch or goes up a level.
 */
export function treeKeyAction(
  key: string,
  path: NodePath,
  node: TreeNode,
  visible: readonly NodePath[],
  collapsed: ReadonlySet<string>,
): TreeKeyAction {
  const at = visible.findIndex((entry) => keyOf(entry) === keyOf(path));
  const focus = (target: NodePath | undefined): TreeKeyAction =>
    target === undefined ? null : { kind: "focus", path: target };
  const branch = node.children.length > 0;
  const open = branch && !collapsed.has(node.id);
  switch (key) {
    case "ArrowDown":
      return focus(visible[at + 1]);
    case "ArrowUp":
      return focus(visible[at - 1]);
    case "Home":
      return focus(visible[0]);
    case "End":
      return focus(visible.at(-1));
    case "ArrowRight":
      if (branch && !open) return { kind: "toggle", open: true };
      return open ? focus([...path, 0]) : null;
    case "ArrowLeft":
      if (open) return { kind: "toggle", open: false };
      return path.length > 1 ? focus(path.slice(0, -1)) : null;
    default:
      return null;
  }
}
