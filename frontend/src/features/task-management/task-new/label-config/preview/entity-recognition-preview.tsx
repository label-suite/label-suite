import { useState } from "react";
import { useTranslation } from "react-i18next";

import { colorFor, labelsOf } from "@/components/answer-controls/answer-settings";
import { MarkedSpanList } from "@/components/answer-controls/marked-span-list";
import { nameOf, textAt } from "@/components/answer-controls/source-text";
import { SpanSources } from "@/components/answer-controls/span-sources";
import { TypeChips } from "@/components/answer-controls/type-chips";
import { uniqueEntities, useEntityMarks } from "@/components/answer-controls/use-entity-marks";

import type { OutputPreviewProps } from "./output-preview-props";
import { PrefillErrorList } from "./prefill-error-list";
import { prefilledSpans } from "./prefill-values";
import { snapUnitOf, sourceItems, spanFieldKeys } from "./preview-source";
import { OmittedSource } from "./span-parts";

/**
 * The entity recognition preview (ui-design §八種預覽互動「實體辨識」): both
 * orders work. With a type active, a drag adds an entity at once (S87) and the
 * type stays active (S90). Without one, the drag stays highlighted, with no
 * nudging text (S88), until a type is pressed; a new drag replaces it (S89).
 * Pressing the active type again turns it off. An item pair has two texts over
 * one row of types and one list.
 */
export function EntityRecognitionPreview(props: OutputPreviewProps) {
  const { t } = useTranslation("taskNew");
  const { t: tc } = useTranslation("answerControls");
  const labels = labelsOf(props.type.settings[spanFieldKeys(props).labels]);
  const items = sourceItems(props, t("labelConfig.preview.sequenceSample"), t);
  const [entities, setEntities] = useState(() =>
    uniqueEntities(prefilledSpans(props.prefill?.value)),
  );
  const marks = useEntityMarks({
    items,
    snap: snapUnitOf(props),
    locale: props.locale,
    entities,
    onChange: setEntities,
  });

  return (
    <div className="flex flex-col gap-3">
      <SpanSources
        omitted={<OmittedSource />}
        items={items}
        marks={entities.map((entity) => ({
          ...entity,
          color: colorFor(labels, entity.label),
        }))}
        highlight={marks.pending === null ? null : { ...marks.pending, tone: "pending" }}
        onSelect={marks.onSelect}
        testId="sequence-source-text"
      />
      <PrefillErrorList
        rejected={props.prefill?.rejected ?? []}
        itemNames={items.map((item) => item.name)}
      />
      <TypeChips
        title={tc("entityTypes")}
        labels={labels}
        pressed={(name) => marks.active === name}
        onPress={marks.onType}
      />
      <MarkedSpanList
        title={tc("entityList")}
        spans={entities.map((entity) => ({
          ...entity,
          text: textAt(items, entity),
          itemName: nameOf(items, entity.segment),
          color: colorFor(labels, entity.label),
        }))}
        onDelete={marks.onDelete}
      />
    </div>
  );
}
