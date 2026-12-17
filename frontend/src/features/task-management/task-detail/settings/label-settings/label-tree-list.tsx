import type { SummaryTreeNode } from "./settings-summary";

/** Props of {@link LabelTreeList}. */
export interface LabelTreeListProps {
  /** The field's label, which names the list. */
  label: string;
  /** The top nodes. */
  nodes: readonly SummaryTreeNode[];
}

/** Props of {@link TreeLevel}. */
interface TreeLevelProps {
  /** The nodes of this level. */
  nodes: readonly SummaryTreeNode[];
  /** The names from the top down to this level's parent. */
  path: readonly string[];
}

const PATH_SEPARATOR = " › ";

/** One level: each node a row, its children one step further in. */
function TreeLevel({ nodes, path }: TreeLevelProps) {
  return (
    <ul className="flex flex-col gap-(--space-xs)">
      {nodes.map((node, index) => {
        const full = [...path, node.name];
        return (
          // Names may repeat under one parent; the place keeps each row apart.
          <li key={`${String(index)}-${node.name}`} aria-label={full.join(PATH_SEPARATOR)}>
            <span className="text-(length:--text-caption) text-foreground">{node.name}</span>
            {node.children.length === 0 ? null : (
              <div className="mt-(--space-xs) pl-(--space-md)">
                <TreeLevel nodes={node.children} path={full} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * A label tree in the label settings view (ui-design §元件樹 LabelTreeList;
 * spec 03-03 §標記設定 第 9 條, S105, S106): nested lists, one row per node,
 * middle levels included, each step further in; each node is named by its
 * whole path joined with 「›」. Read-only: no button, tick or expander.
 */
export function LabelTreeList({ label, nodes }: LabelTreeListProps) {
  return (
    <div role="group" aria-label={label} className="mt-(--space-xs)">
      <TreeLevel nodes={nodes} path={[]} />
    </div>
  );
}
