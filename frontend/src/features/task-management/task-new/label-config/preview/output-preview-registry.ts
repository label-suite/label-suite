/**
 * The preview component of each interaction kind (design D2; Q9): keyed by
 * the declaration's `preview`, never by an output type's key. The `satisfies`
 * makes a new kind a type error until it has a component.
 */
import type { ComponentType } from "react";

import type { TaskOutputSettingsPreview } from "@/api/generated/label-suite.schemas";

import type { OutputPreviewProps } from "./output-preview-props";

/** Not built yet: tasks 4.3 and 4.4 fill these in. */
const Pending: ComponentType<OutputPreviewProps> = () => null;

/** The preview component of each kind. */
export const OUTPUT_PREVIEWS = {
  span_tagging: Pending,
  entity_spans: Pending,
  relation_triples: Pending,
  single_choice: Pending,
  tree_choice: Pending,
  slider: Pending,
  slider_list: Pending,
  free_text: Pending,
} satisfies Record<TaskOutputSettingsPreview, ComponentType<OutputPreviewProps>>;
