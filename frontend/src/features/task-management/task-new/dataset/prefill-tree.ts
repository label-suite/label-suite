/**
 * The tree a multi-label output column builds, for the dataset prefill
 * (system-design §帶入的種法 `label_list`、`label_paths`). Runs in the Worker.
 * Every path segment is a node id; paths merge on their common prefix in the
 * order they first appear. An id is one node: meeting it again under another
 * parent is a data error, `not_from_root` when the path starts at a node that
 * is not a root and `other_parent` further down (spec §從資料集帶入 第 4 條).
 *
 * The tree is bounded so the summary stays small, never cut silently: it keeps
 * at most `maxNodes + 1` nodes and walks a path to depth `maxDepth + 1`, so a
 * tree over a limit still fails the settings check on the page.
 */

/** One node, listed parent first, in the order it first appears. */
export interface PrefillTreeNode {
  /** The node id, the path segment itself. */
  id: string;
  /** The parent's id; null for a root. */
  parent: string | null;
  /** The row, from 1 within the file, where it first appears. */
  row: number;
}

/** Why a row's paths do not fit the tree. */
export type TreeErrorCode = "other_parent" | "not_from_root";

/** The two limits the tree is kept within. */
export interface TreeLimits {
  /** The deepest level, roots being level 1. */
  maxDepth: number;
  /** The most nodes. */
  maxNodes: number;
}

/** Builds one column's tree row by row. */
export class PrefillTreeBuilder {
  /** The nodes kept, at most `maxNodes + 1`. */
  readonly nodes: PrefillTreeNode[] = [];
  private readonly parents = new Map<string, string | null>();

  constructor(private readonly limits: TreeLimits) {}

  private walk(path: readonly string[], row: number): TreeErrorCode | null {
    const deepest = Math.min(path.length, this.limits.maxDepth + 1);
    for (let i = 0; i < deepest; i += 1) {
      const id = path[i] ?? "";
      const parent = i === 0 ? null : (path[i - 1] ?? null);
      if (this.parents.has(id)) {
        if (this.parents.get(id) !== parent) return i === 0 ? "not_from_root" : "other_parent";
        continue;
      }
      this.parents.set(id, parent);
      if (this.nodes.length <= this.limits.maxNodes) this.nodes.push({ id, parent, row });
    }
    return null;
  }

  /**
   * Adds one row's paths.
   *
   * @returns the row's first error, or how many distinct nodes it selects (a
   *   path selects its last segment)
   */
  addRow(paths: readonly (readonly string[])[], row: number): TreeErrorCode | number {
    for (const path of paths) {
      const error = this.walk(path, row);
      if (error !== null) return error;
    }
    return new Set(paths.map((path) => path.at(-1))).size;
  }
}
