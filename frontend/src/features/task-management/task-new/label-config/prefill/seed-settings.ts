/**
 * What a matched column seeds into its type's `prefill.seeds` field, by the
 * column's shape and the field's kind only (system-design §帶入的種法; Hard
 * Rule 5). A pure function on the main thread.
 *
 * | shape                       | field kind       | seed                                                       |
 * | `label`                     | `label_list`     | the distinct values in order, colours in palette order     |
 * | `label_list`, `label_paths` | `label_tree`     | the merged tree; the id is the name, leaves get colours    |
 * | `triples`                   | `tag_list`       | the semantic types in order; none found is an empty list   |
 * | `number_map`                | `dimension_list` | one dimension per key, its range inferred from the data    |
 *
 * Any other pair seeds nothing; the backend refuses such a declaration at load.
 */
import type { TaskOutputSettings } from "@/api/generated/label-suite.schemas";

import type {
  PrefillColumnSummary,
  PrefillRange,
  PrefillTreeNode,
} from "../../dataset/prefill-scan";
import { paletteColor } from "@/components/answer-controls/entity-palette";

/** One seeded setting. */
export interface Seed {
  /** The field key, the declaration's `prefill.seeds`. */
  key: string;
  /** Its new value. */
  value: unknown;
}

interface TreeNode {
  id: string;
  name: string;
  color: string | null;
  children: TreeNode[];
}

/** The nested tree of the flat, parent-first nodes; leaves coloured in pre-order. */
function treeOf(nodes: readonly PrefillTreeNode[]): TreeNode[] {
  const byId = new Map<string, TreeNode>();
  const roots: TreeNode[] = [];
  for (const node of nodes) {
    const built: TreeNode = { id: node.id, name: node.id, color: null, children: [] };
    byId.set(node.id, built);
    const parent = node.parent === null ? undefined : byId.get(node.parent);
    (parent?.children ?? roots).push(built);
  }
  let leaf = 0;
  const paint = (list: TreeNode[]): void => {
    for (const node of list) {
      if (node.children.length > 0) paint(node.children);
      else {
        node.color = paletteColor(leaf);
        leaf += 1;
      }
    }
  };
  paint(roots);
  return roots;
}

/**
 * A dimension's range from its values (spec §從資料集帶入 第 5 條): within 0–1
 * it is 0 to 1 with a fractional step; with a negative value it extends
 * symmetrically around 0; otherwise it starts at 0 or 1 and its maximum grows
 * past 5 with the data. The step is 1, or 0.1 when some value has a fraction.
 */
function dimensionOf(range: PrefillRange) {
  const step = range.fractional ? 0.1 : 1;
  if (range.min >= 0 && range.max <= 1) return { name: range.key, min: 0, max: 1, step: 0.01 };
  if (range.min < 0) {
    const bound = Math.max(Math.ceil(Math.max(-range.min, range.max) * 1.5), 5);
    return { name: range.key, min: -bound, max: bound, step };
  }
  const max = range.max > 5 ? Math.ceil(range.max * 1.5) : 5;
  return { name: range.key, min: range.min < 1 ? 0 : 1, max, step };
}

/** The seed of `column` for its type; null when the type seeds nothing from this shape. */
export function seedValue(
  declaration: TaskOutputSettings,
  column: PrefillColumnSummary,
): Seed | null {
  const key = declaration.prefill?.seeds ?? null;
  const field = declaration.fields.find((item) => item.key === key);
  if (key === null || field === undefined) return null;
  switch (`${column.shape}>${field.kind}`) {
    case "label>label_list":
      return { key, value: column.values.map(([name], i) => ({ name, color: paletteColor(i) })) };
    case "label_list>label_tree":
    case "label_paths>label_tree":
      return { key, value: treeOf(column.tree) };
    case "triples>tag_list":
      return { key, value: column.values.map(([type]) => type) };
    case "number_map>dimension_list":
      return { key, value: column.ranges.map(dimensionOf) };
    default:
      return null;
  }
}
