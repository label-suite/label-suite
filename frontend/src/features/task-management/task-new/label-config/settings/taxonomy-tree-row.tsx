import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  CornerDownRight,
  Folder,
  Plus,
  Trash2,
} from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { TaxonomyColorInput } from "./taxonomy-color-input";
import type { TreeNode } from "./taxonomy-tree-model";

/** What a row asks the tree to do. */
export interface TreeRowActions {
  /** Expand or collapse the branch. */
  onToggle: () => void;
  /** The display name was typed. */
  onRename: (name: string) => void;
  /** The id was typed. */
  onSetId: (id: string) => void;
  /** A leaf colour was picked. */
  onColor: (color: string) => void;
  /** 「新增子標籤至」. */
  onAddChild: () => void;
  /** 「在後方新增同層標籤」. */
  onAddSibling: () => void;
  /** 「上移」 (-1) or 「下移」 (+1). */
  onMove: (delta: -1 | 1) => void;
  /** 「刪除」, with the button so focus can come back to it. */
  onDelete: (button: HTMLButtonElement) => void;
  /** The row's tree item got focus. */
  onFocus: () => void;
  /** A key on the tree item itself. */
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
}

/** Props of {@link TaxonomyTreeRow}. */
export interface TaxonomyTreeRowProps {
  /** The node. */
  node: TreeNode;
  /** The node's path, as `data-node-path`, so the tree can focus it. */
  pathKey: string;
  /** Its level, roots being 1. */
  level: number;
  /** Whether a branch shows its children. */
  expanded: boolean;
  /** The tree's one Tab stop is this item (roving tabindex). */
  tabStop: boolean;
  /** How many nodes are under it. */
  descendants: number;
  /** It is first among its siblings: 「上移」 is disabled. */
  first: boolean;
  /** It is last among its siblings: 「下移」 is disabled. */
  last: boolean;
  /** It is on the deepest level: 「新增子標籤至」 is disabled. */
  deepest: boolean;
  /** What the row asks the tree to do. */
  actions: TreeRowActions;
  /** The children's group, when expanded. */
  children?: ReactNode;
}

const ACTIONS_CLASSES =
  "flex shrink-0 items-center gap-1 max-[480px]:col-start-2 max-[480px]:min-w-0 max-[480px]:flex-wrap opacity-0 transition-opacity duration-(--dur-fast) group-hover/row:opacity-100 group-focus-within/row:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none";

/** Props of {@link RowLead}. */
interface RowLeadProps {
  /** The node. */
  node: TreeNode;
  /** The name read out, the display name or else the id. */
  label: string;
  /** Whether a branch shows its children. */
  expanded: boolean;
  /** How many nodes are under it. */
  descendants: number;
  /** What the row asks the tree to do. */
  actions: TreeRowActions;
}

/** The disclosure button (a blank cell for a leaf), then the colour square or the folder. */
function RowLead({ node, label, expanded, descendants, actions }: RowLeadProps) {
  const { t } = useTranslation("taskNew");
  if (node.children.length === 0) {
    return (
      <>
        <span aria-hidden="true" className="size-6 shrink-0" />
        <TaxonomyColorInput
          color={node.color}
          label={t("labelConfig.tree.color", { name: label })}
          onChange={actions.onColor}
        />
      </>
    );
  }
  return (
    <>
      <Button
        type="button"
        variant="neutral-outline"
        size="xs"
        className="size-6 p-0"
        aria-expanded={expanded}
        aria-label={
          expanded
            ? t("labelConfig.tree.collapse", { name: label })
            : t("labelConfig.tree.expand", { name: label, count: descendants })
        }
        onClick={actions.onToggle}
      >
        <ChevronDown aria-hidden="true" className={expanded ? "" : "-rotate-90"} />
      </Button>
      <Folder aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
    </>
  );
}

/** Props of {@link RowButtons}. */
interface RowButtonsProps {
  /** The name read out. */
  label: string;
  /** 「上移」 is disabled. */
  first: boolean;
  /** 「下移」 is disabled. */
  last: boolean;
  /** 「新增子標籤至」 is disabled. */
  deepest: boolean;
  /** What the row asks the tree to do. */
  actions: TreeRowActions;
}

/** The five structure buttons, shown on hover, on focus, and always on touch. */
function RowButtons({ label, first, last, deepest, actions }: RowButtonsProps) {
  const { t } = useTranslation("taskNew");
  return (
    <span className={ACTIONS_CLASSES}>
      <RowButton
        label={t("labelConfig.tree.addChild", { name: label })}
        testId="taxonomy-add-child-btn"
        disabled={deepest}
        onClick={actions.onAddChild}
      >
        <Plus aria-hidden="true" />
      </RowButton>
      <RowButton
        label={t("labelConfig.tree.addSibling", { name: label })}
        onClick={actions.onAddSibling}
      >
        <CornerDownRight aria-hidden="true" />
      </RowButton>
      <RowButton
        label={t("labelConfig.tree.moveUp", { name: label })}
        disabled={first}
        onClick={() => {
          actions.onMove(-1);
        }}
      >
        <ArrowUp aria-hidden="true" />
      </RowButton>
      <RowButton
        label={t("labelConfig.tree.moveDown", { name: label })}
        disabled={last}
        onClick={() => {
          actions.onMove(1);
        }}
      >
        <ArrowDown aria-hidden="true" />
      </RowButton>
      <RowButton label={t("labelConfig.tree.delete", { name: label })} onClick={actions.onDelete}>
        <Trash2 aria-hidden="true" />
      </RowButton>
    </span>
  );
}

/**
 * One node of the taxonomy tree (ui-design §階層標籤樹 節點列): the lead
 * (disclosure and colour or folder), the name with the child count while
 * collapsed, the id, and the five structure buttons. The name keeps the
 * prototype's minimum width (`task-config.css` `.taxonomy-node-row`, 110px);
 * where a deep row has no room, the id and the buttons wrap together to the
 * next line at the right.
 * The tree item is the roving Tab stop; its own keys go to the tree.
 */
export function TaxonomyTreeRow({
  node,
  pathKey,
  level,
  expanded,
  tabStop,
  descendants,
  first,
  last,
  deepest,
  actions,
  children,
}: TaxonomyTreeRowProps) {
  const { t } = useTranslation("taskNew");
  const branch = node.children.length > 0;
  const label = node.name === "" ? node.id : node.name;
  return (
    <div
      role="treeitem"
      tabIndex={tabStop ? 0 : -1}
      aria-level={level}
      aria-label={label}
      aria-expanded={branch ? expanded : undefined}
      data-testid="taxonomy-treeitem"
      data-node-id={node.id}
      data-node-path={pathKey}
      className="outline-none focus-visible:[&>div:first-child]:outline-2 focus-visible:[&>div:first-child]:outline-primary"
      onFocus={(event) => {
        if (event.target === event.currentTarget) actions.onFocus();
      }}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget) actions.onKeyDown(event);
      }}
    >
      <div className="group/row flex flex-wrap items-center gap-(--space-xs) rounded-(--radius-sm) px-1 py-1 hover:bg-muted max-[480px]:grid max-[480px]:grid-cols-[auto_minmax(0,1fr)]">
        <span className="flex items-center gap-(--space-xs)">
          <RowLead
            node={node}
            label={label}
            expanded={expanded}
            descendants={descendants}
            actions={actions}
          />
        </span>
        <span className="flex min-w-28 flex-1 items-center gap-(--space-xs) max-[480px]:min-w-0 max-[480px]:basis-auto">
          <Input
            value={node.name}
            placeholder={t("labelConfig.tree.namePlaceholder")}
            aria-label={t("labelConfig.tree.nameLabel", { id: node.id })}
            data-testid="taxonomy-node-name-input"
            className="h-8 min-w-0 flex-1 text-(length:--text-label)"
            onChange={(event) => {
              actions.onRename(event.target.value);
            }}
          />
          {branch && !expanded ? (
            <Badge aria-hidden="true" data-testid="taxonomy-child-count" className="rounded-full">
              {descendants}
            </Badge>
          ) : null}
        </span>
        <span className="ml-auto flex items-center gap-(--space-xs) max-[480px]:col-start-2 max-[480px]:ml-0 max-[480px]:flex-col max-[480px]:items-stretch">
          <Input
            value={node.id}
            placeholder={t("labelConfig.tree.idPlaceholder")}
            aria-label={t("labelConfig.tree.idLabel", { name: node.name })}
            data-testid="taxonomy-node-id-input"
            className="h-8 w-32 max-[480px]:col-start-2 max-[480px]:w-full border-transparent font-mono text-(length:--text-label) text-muted-foreground hover:border-input"
            onChange={(event) => {
              actions.onSetId(event.target.value);
            }}
          />
          <RowButtons label={label} first={first} last={last} deepest={deepest} actions={actions} />
        </span>
      </div>
      {children}
    </div>
  );
}

/** Props of {@link RowButton}. */
interface RowButtonProps {
  /** The accessible name and title. */
  label: string;
  /** The prototype's test id, when it has one. */
  testId?: string;
  /** Disabled. */
  disabled?: boolean;
  /** Pressed, with the button itself. */
  onClick: (button: HTMLButtonElement) => void;
  /** The icon. */
  children: ReactNode;
}

/** One of the five structure buttons. */
function RowButton({ label, testId, disabled = false, onClick, children }: RowButtonProps) {
  return (
    <Button
      type="button"
      variant="neutral-outline"
      size="xs"
      className="size-7 p-0 max-[480px]:size-9"
      aria-label={label}
      title={label}
      data-testid={testId}
      disabled={disabled}
      onClick={(event) => {
        onClick(event.currentTarget);
      }}
    >
      {children}
    </Button>
  );
}
