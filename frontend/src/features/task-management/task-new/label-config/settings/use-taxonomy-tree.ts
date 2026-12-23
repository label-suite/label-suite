import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { LabelTreeField } from "@/api/generated/label-suite.schemas";
import { readTree, type TreeNode } from "@/components/answer-controls/answer-settings";
import { paletteColor } from "@/components/answer-controls/entity-palette";

import {
  countNodes,
  newLeaf,
  nextNodeId,
  treeMessage,
  type TreeMessage,
} from "./taxonomy-tree-model";
import { ADD_ROOT, keyOf, visiblePaths } from "./taxonomy-tree-nav";

/**
 * The taxonomy tree editor's state (ui-design §狀態管理 純 UI 狀態): which
 * branches are collapsed, the one Tab stop, the live region's text, and where
 * focus goes after a change. The tree itself is the settings value.
 */
export function useTaxonomyTree(
  field: LabelTreeField,
  raw: unknown,
  onChange: (key: string, value: unknown) => void,
) {
  const { t } = useTranslation("taskNew");
  const tree = readTree(raw);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [active, setActive] = useState("0");
  const [announcement, setAnnouncement] = useState("");
  const pendingFocus = useRef<string | null>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const addRootRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const target = pendingFocus.current;
    if (target === null) return;
    pendingFocus.current = null;
    if (target === ADD_ROOT) addRootRef.current?.focus();
    else treeRef.current?.querySelector<HTMLElement>(`[data-node-path="${target}"]`)?.focus();
  });

  const say = (message: TreeMessage): string => {
    const max: Partial<Record<TreeMessage, number>> = {
      tooManyNodes: field.maxNodes,
      tooDeep: field.maxDepth,
      tooLong: field.maxTextLength,
    };
    return t(`labelConfig.tree.errors.${message}`, { max: max[message] ?? 0 });
  };
  const focusOn = (key: string | null) => {
    pendingFocus.current = key;
    if (key !== null && key !== ADD_ROOT) setActive(key);
  };
  const visible = visiblePaths(tree, collapsed);
  return {
    tree,
    collapsed,
    visible,
    treeRef,
    addRootRef,
    announcement,
    activeKey: visible.some((path) => keyOf(path) === active) ? active : keyOf(visible[0] ?? [0]),
    message: treeMessage(field, raw),
    say,
    focusOn,
    setActive,
    toggle: (id: string, open: boolean) => {
      setCollapsed((current) => {
        const next = new Set(current);
        if (open) next.delete(id);
        else next.add(id);
        return next;
      });
    },
    /** Writes a new tree, moves focus and announces `said`, or the first problem. */
    commit: (next: TreeNode[], focus: string | null, said: string | null) => {
      focusOn(focus);
      onChange(field.key, next);
      const error = treeMessage(field, next);
      setAnnouncement(error === null ? (said ?? "") : say(error));
    },
    /** True, and announced, when the tree already has `maxNodes` nodes. */
    atLimit: (): boolean => {
      if (countNodes(tree) < field.maxNodes) return false;
      setAnnouncement(t("labelConfig.tree.announce.limit"));
      return true;
    },
    announce: setAnnouncement,
    /** A new leaf: 「新標籤」, a fresh id and the next palette colour. */
    leaf: () =>
      newLeaf(nextNodeId(tree), t("labelConfig.tree.newLabel"), paletteColor(countNodes(tree))),
  };
}

/** The editor state `useTaxonomyTree` returns. */
export type TaxonomyTreeState = ReturnType<typeof useTaxonomyTree>;
