/**
 * What each row of the taxonomy tree asks the editor to do (ui-design
 * §階層標籤樹 規則): add, move, rename, re-id, recolour and delete, each
 * written back as a whole new tree with its focus and announcement.
 */
import type { TFunction } from "i18next";

import type { NodePath, TreeNode } from "@/components/answer-controls/answer-settings";

import { addChild, addSibling, moveNode, removeNode, updateNode } from "./taxonomy-tree-model";
import { focusAfterDelete, keyOf, treeKeyAction } from "./taxonomy-tree-nav";
import type { TreeRowActions } from "./taxonomy-tree-row";
import type { TaxonomyTreeState } from "./use-taxonomy-tree";

/** Where a row is. */
export interface RowPlace {
  /** The node's path. */
  path: NodePath;
  /** The node. */
  node: TreeNode;
  /** How many siblings it has, itself included. */
  siblings: number;
}

/** The actions of the row at `place`; `onDelete` is the editor's own. */
export function rowActions(
  state: TaxonomyTreeState,
  place: RowPlace,
  t: TFunction<"taskNew">,
  onDelete: TreeRowActions["onDelete"],
): TreeRowActions {
  const { path, node, siblings } = place;
  const { tree } = state;
  const edit = (change: (item: TreeNode) => TreeNode) => {
    state.commit(updateNode(tree, path, change), null, null);
  };
  return {
    onToggle: () => {
      state.toggle(node.id, state.collapsed.has(node.id));
    },
    onRename: (name) => {
      edit((item) => ({ ...item, name }));
    },
    onSetId: (id) => {
      edit((item) => ({ ...item, id }));
    },
    onColor: (color) => {
      edit((item) => ({ ...item, color }));
    },
    onAddChild: () => {
      if (state.atLimit()) return;
      state.toggle(node.id, true);
      const focus = keyOf([...path, node.children.length]);
      state.commit(addChild(tree, path, state.leaf()), focus, t("labelConfig.tree.announce.child"));
    },
    onAddSibling: () => {
      if (state.atLimit()) return;
      const focus = keyOf([...path.slice(0, -1), (path.at(-1) ?? 0) + 1]);
      state.commit(
        addSibling(tree, path, state.leaf()),
        focus,
        t("labelConfig.tree.announce.sibling"),
      );
    },
    onMove: (delta) => {
      const index = (path.at(-1) ?? 0) + delta;
      if (index < 0 || index >= siblings) return;
      state.commit(moveNode(tree, path, delta), keyOf([...path.slice(0, -1), index]), null);
    },
    onDelete,
    onFocus: () => {
      state.setActive(keyOf(path));
    },
    onKeyDown: (event) => {
      const action = treeKeyAction(event.key, path, node, state.visible, state.collapsed);
      if (action === null) return;
      event.preventDefault();
      if (action.kind === "focus") state.focusOn(keyOf(action.path));
      else {
        state.focusOn(keyOf(path));
        state.toggle(node.id, action.open);
      }
    },
  };
}

/** Deletes the node at `path` at once, moving focus by the delete rule. */
export function deleteNow(state: TaxonomyTreeState, path: NodePath, said: string): void {
  state.commit(removeNode(state.tree, path), focusAfterDelete(state.tree, path), said);
}
