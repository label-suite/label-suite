/**
 * The preview component of each interaction kind (design D2; Q9): keyed by
 * the declaration's `preview`, never by an output type's key. The `satisfies`
 * makes a new kind a type error until it has a component.
 */
import type { ComponentType } from "react";

import type { TaskOutputSettingsPreview } from "@/api/generated/label-suite.schemas";

import { EntityRecognitionPreview } from "./entity-recognition-preview";
import type { OutputPreviewProps } from "./output-preview-props";
import { RelationPreview } from "./relation-preview";
import { SequenceTaggingPreview } from "./sequence-tagging-preview";

/** Not built yet: task 4.4 fills these in. */
const Pending: ComponentType<OutputPreviewProps> = () => null;

/** The preview component of each kind. */
export const OUTPUT_PREVIEWS = {
  span_tagging: SequenceTaggingPreview,
  entity_spans: EntityRecognitionPreview,
  relation_triples: RelationPreview,
  single_choice: Pending,
  tree_choice: Pending,
  slider: Pending,
  slider_list: Pending,
  free_text: Pending,
} satisfies Record<TaskOutputSettingsPreview, ComponentType<OutputPreviewProps>>;
