/** The multi-label selector's nodes, flattened from the type's label tree. */
import { readTree, walk } from "../settings/taxonomy-tree-model";
import type { OutputPreviewProps } from "./output-preview-props";
import type { SelectorNode } from "./taxonomy-selector";

/** Every node of the type's label tree in pre-order, with its full name path. */
export function selectorNodes(props: OutputPreviewProps): SelectorNode[] {
  const field = props.type.declaration.fields.find((entry) => entry.kind === "label_tree");
  const tree = readTree(field === undefined ? undefined : props.type.settings[field.key]);
  const names = new Map<string, string>();
  return walk(tree).map(([path, node]) => {
    const key = path.join(".");
    const parent = names.get(path.slice(0, -1).join("."));
    const full = parent === undefined ? node.name : `${parent} › ${node.name}`;
    names.set(key, full);
    return {
      id: node.id,
      name: node.name === "" ? node.id : node.name,
      path: full,
      depth: path.length,
    };
  });
}
