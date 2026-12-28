import { useState } from "react";
import { useTranslation } from "react-i18next";

import { TaxonomySelector } from "@/components/answer-controls/taxonomy-selector";

import { useDataProblemMessage } from "../use-data-problem-message";
import type { OutputPreviewProps } from "./output-preview-props";
import { prefilledSelection } from "./prefill-values";
import { selectorNodes } from "./selector-nodes";

/** The limit the declaration's `prefill.selectionLimit` names (Q26); 0 (or none) is no limit. */
function limitOf(props: OutputPreviewProps): number {
  const key = props.type.declaration.prefill?.selectionLimit ?? null;
  const value = key === null ? undefined : props.type.settings[key];
  return typeof value === "number" && value > 0 ? value : 0;
}

/**
 * The multi-label preview (ui-design §階層選擇器; spec task-label-config
 * 「單一標籤與多標籤預覽」「階層選擇器」): the searchable tree selector. The
 * selection is trial state of this preview only; it follows nodes by id, so
 * a leaf that becomes a branch stays selected (S109) and a deleted node drops
 * out of the selection (S167). It starts on the preview record's prefilled
 * selection, never cut to the limit (S157); the prefill's data problems are
 * the lines below the trigger (S158, S159, E4).
 */
export function MultiLabelPreview(props: OutputPreviewProps) {
  const { t: tc } = useTranslation("answerControls");
  const message = useDataProblemMessage();
  const errors = (props.prefill?.problems ?? []).map(message);
  const [selected, setSelected] = useState<readonly string[]>(() =>
    prefilledSelection(props.prefill?.value),
  );
  const nodes = selectorNodes(props);
  const known = new Set(nodes.map((node) => node.id));
  const live = selected.filter((id) => known.has(id));
  return (
    <TaxonomySelector
      nodes={nodes}
      selected={live}
      limit={limitOf(props)}
      errors={errors}
      label={props.type.name || tc("selector.title")}
      onToggle={(id) => {
        setSelected(live.includes(id) ? live.filter((item) => item !== id) : [...live, id]);
      }}
    />
  );
}
