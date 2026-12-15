import { Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { LabelTreeField } from "@/api/generated/label-suite.schemas";
import { FieldError } from "@/components/field-error";
import { Button } from "@/components/ui/button";

import { describedProps, type FieldEditorProps } from "./field-a11y";
import { FieldFrame } from "./field-frame";
import { TaxonomyDeleteDialog } from "./taxonomy-delete-dialog";
import { deleteNow, rowActions } from "./taxonomy-tree-actions";
import { addRoot, walk, type NodePath, type TreeNode } from "./taxonomy-tree-model";
import { keyOf } from "./taxonomy-tree-nav";
import { TaxonomyTreeRow } from "./taxonomy-tree-row";
import { useTaxonomyTree, type TaxonomyTreeState } from "./use-taxonomy-tree";

/** Props of {@link TreeLevel}. */
interface TreeLevelProps {
  /** The editor's state. */
  state: TaxonomyTreeState;
  /** The declared field, for its depth limit. */
  field: LabelTreeField;
  /** The nodes of this level. */
  list: readonly TreeNode[];
  /** The level's parent path; empty for the roots. */
  prefix: NodePath;
  /** 「刪除」 on a node, with the button pressed. */
  onDelete: (path: NodePath, node: TreeNode, button: HTMLButtonElement) => void;
}

/** A branch waiting for the delete confirmation. */
interface DeleteRequest {
  /** Its path. */
  path: NodePath;
  /** Its name, for the announcement. */
  name: string;
  /** How many nodes are under it. */
  count: number;
  /** Its delete button, where focus goes back after a cancel. */
  button: HTMLButtonElement;
}

/** One level of the tree, each expanded branch with its children's group. */
function TreeLevel({ state, field, list, prefix, onDelete }: TreeLevelProps) {
  const { t } = useTranslation("taskNew");
  return list.map((node, index) => {
    const path = [...prefix, index];
    const open = !state.collapsed.has(node.id);
    const actions = rowActions(state, { path, node, siblings: list.length }, t, (button) => {
      onDelete(path, node, button);
    });
    return (
      <TaxonomyTreeRow
        key={keyOf(path)}
        node={node}
        pathKey={keyOf(path)}
        level={path.length}
        expanded={open}
        tabStop={keyOf(path) === state.activeKey}
        descendants={walk(node.children).length}
        first={index === 0}
        last={index === list.length - 1}
        deepest={path.length >= field.maxDepth}
        actions={actions}
      >
        {node.children.length > 0 && open ? (
          <div role="group" className="ml-3 border-l border-border pl-(--space-sm)">
            <TreeLevel
              state={state}
              field={field}
              list={node.children}
              prefix={path}
              onDelete={onDelete}
            />
          </div>
        ) : null}
      </TaxonomyTreeRow>
    );
  });
}

/** Props of {@link TreeFooter}. */
interface TreeFooterProps {
  /** The editor's state. */
  state: TaxonomyTreeState;
  /** The declared field. */
  field: LabelTreeField;
  /** The error line's id, which the tree points at. */
  errorId: string;
}

/** 「新增根標籤」, the tree's error line and its live region. */
function TreeFooter({ state, field, errorId }: TreeFooterProps) {
  const { t } = useTranslation("taskNew");
  return (
    <>
      <Button
        ref={state.addRootRef}
        type="button"
        variant="neutral-outline"
        size="xs"
        className="self-start border-dashed"
        onClick={() => {
          if (state.atLimit()) return;
          const focus = keyOf([state.tree.length]);
          state.commit(
            addRoot(state.tree, state.leaf()),
            focus,
            t("labelConfig.tree.announce.root"),
          );
        }}
      >
        <Plus aria-hidden="true" />
        {field.addLabel}
      </Button>
      <FieldError id={errorId} testId="taxonomy-tree-error" show={state.message !== null}>
        {state.message === null ? "" : state.say(state.message)}
      </FieldError>
      <div aria-live="polite" className="sr-only">
        {state.announcement}
      </div>
    </>
  );
}

/**
 * The multi-label 「標籤選項」 tree editor (ui-design §階層標籤樹; spec
 * task-label-config 「階層標籤樹的編輯」「階層標籤的上限與三個入口共用的檢查」):
 * a `role="tree"` with one Tab stop (roving tabindex) and arrow-key walking,
 * five structure buttons per node, 「新增根標籤」 below, the first problem of
 * the shared rules below the tree, and a polite live region. The limits come
 * from the declaration; at the node limit adding does nothing and says so.
 */
export function TaxonomyTreeField({
  field,
  outputType,
  settings,
  onChange,
  blocker,
}: FieldEditorProps<LabelTreeField>) {
  const { t } = useTranslation("taskNew");
  const state = useTaxonomyTree(field, settings[field.key], onChange);
  const [deleting, setDeleting] = useState<DeleteRequest | null>(null);
  const id = `${outputType}-${field.key}`;
  // A leaf goes at once; a branch asks first (S110, S111).
  const requestDelete = (path: NodePath, node: TreeNode, button: HTMLButtonElement) => {
    const count = walk(node.children).length;
    if (count === 0) deleteNow(state, path, t("labelConfig.tree.announce.deleted"));
    else setDeleting({ path, name: node.name === "" ? node.id : node.name, count, button });
  };
  const describedBy = [
    state.message === null ? null : `${id}-tree-error`,
    describedProps(blocker, [field.key])["aria-describedby"] ?? null,
  ].filter((entry) => entry !== null);
  return (
    <FieldFrame
      htmlFor={null}
      labelId={`${id}-label`}
      label={field.label}
      required={field.required}
      hint={field.hint}
      hintId={`${id}-hint`}
    >
      <div data-testid="taxonomy-tree-editor" className="flex flex-col gap-(--space-sm)">
        <div
          ref={state.treeRef}
          role="tree"
          aria-label={t("labelConfig.tree.name")}
          aria-describedby={describedBy.length === 0 ? undefined : describedBy.join(" ")}
          className="flex flex-col divide-y divide-border rounded-(--radius-lg) border border-border bg-card p-(--space-xs) empty:hidden"
        >
          <TreeLevel
            state={state}
            field={field}
            list={state.tree}
            prefix={[]}
            onDelete={requestDelete}
          />
        </div>
        <TreeFooter state={state} field={field} errorId={`${id}-tree-error`} />
      </div>
      {deleting === null ? null : (
        <TaxonomyDeleteDialog
          count={deleting.count}
          returnFocus={deleting.button}
          onCancel={() => {
            setDeleting(null);
          }}
          onConfirm={() => {
            setDeleting(null);
            deleteNow(
              state,
              deleting.path,
              t("labelConfig.tree.announce.deletedBranch", {
                name: deleting.name,
                count: deleting.count,
              }),
            );
          }}
        />
      )}
    </FieldFrame>
  );
}
