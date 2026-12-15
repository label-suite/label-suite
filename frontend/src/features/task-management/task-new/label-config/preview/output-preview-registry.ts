/**
 * The preview component of each interaction kind (design D2; Q9): keyed by
 * the declaration's `preview`, never by an output type's key. The `satisfies`
 * makes a new kind a type error until it has a component.
 */
import type { ComponentType } from "react";

import type { TaskOutputSettingsPreview } from "@/api/generated/label-suite.schemas";

import { DimensionPreview } from "./dimension-preview";
import { EntityRecognitionPreview } from "./entity-recognition-preview";
import { FreeTextPreview } from "./free-text-preview";
import { MultiLabelPreview } from "./multi-label-preview";
import type { OutputPreviewProps } from "./output-preview-props";
import { RelationPreview } from "./relation-preview";
import { SequenceTaggingPreview } from "./sequence-tagging-preview";
import { SingleLabelPreview } from "./single-label-preview";

/** The preview component of each kind. */
export const OUTPUT_PREVIEWS = {
  span_tagging: SequenceTaggingPreview,
  entity_spans: EntityRecognitionPreview,
  relation_triples: RelationPreview,
  single_choice: SingleLabelPreview,
  tree_choice: MultiLabelPreview,
  slider: DimensionPreview,
  slider_list: DimensionPreview,
  free_text: FreeTextPreview,
} satisfies Record<TaskOutputSettingsPreview, ComponentType<OutputPreviewProps>>;

/**
 * The kinds that disable only their own answer part when 「無法判定」 is
 * ticked, keeping the instructions and input readable (spec 03-02 §八種輸出類型的預覽互動
 * 第 12 條; S156); every other kind is disabled as a whole.
 */
export const SELF_BYPASS: ReadonlySet<TaskOutputSettingsPreview> = new Set(["free_text"]);

/** The shared switch every declaration ends with, 「允許無法判定 (Bypass)」. */
export const BYPASS_KEY = "allow_bypass";
