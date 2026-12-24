/** The multi-label selector's nodes, flattened from the type's label tree. */
import { type SelectorNode, treeOptions } from "@/components/answer-controls/answer-settings";

import type { OutputPreviewProps } from "./output-preview-props";

/** Every node of the type's label tree in pre-order, with its full name path. */
export function selectorNodes({ type }: OutputPreviewProps): SelectorNode[] {
  return treeOptions(type.declaration.fields, type.settings);
}
