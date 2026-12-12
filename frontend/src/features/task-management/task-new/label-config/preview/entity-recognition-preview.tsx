import { useState } from "react";
import { useTranslation } from "react-i18next";

import { snapSelection } from "../snap-selection";
import type { SpanRange } from "../span-rules";
import { MarkedSpanList } from "./marked-span-list";
import type { OutputPreviewProps } from "./output-preview-props";
import { colorFor, labelsOf, snapUnitOf, sourceText, spanFieldKeys } from "./preview-source";
import { OmittedSource, TypeChips } from "./span-parts";
import { SpanText } from "./span-text";

/** One trial entity: a range and its type. */
interface Entity extends SpanRange {
  /** The type's name. */
  label: string;
}

/** The entity preview's trial state: both orders of type and drag (S87–S90). */
function useEntityMarks(text: string, snap: string, locale: string) {
  const [entities, setEntities] = useState<Entity[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [pending, setPending] = useState<SpanRange | null>(null);

  const onSelect = (range: SpanRange) => {
    const snapped = snapSelection(text, range, snap, locale);
    if (active === null) setPending(snapped);
    else setEntities([...entities, { ...snapped, label: active }]);
  };
  const onType = (label: string) => {
    if (active === label) {
      setActive(null);
      return;
    }
    setActive(label);
    if (pending !== null) {
      setEntities([...entities, { ...pending, label }]);
      setPending(null);
    }
  };
  const onDelete = (index: number) => {
    setEntities(entities.filter((_, i) => i !== index));
  };
  return { entities, active, pending, onSelect, onType, onDelete };
}

/**
 * The entity recognition preview (ui-design §八種預覽互動「實體辨識」): both
 * orders work. With a type active, a drag adds an entity at once (S87) and the
 * type stays active (S90). Without one, the drag stays highlighted, with no
 * nudging text (S88), until a type is pressed; a new drag replaces it (S89).
 * Pressing the active type again turns it off.
 */
export function EntityRecognitionPreview(props: OutputPreviewProps) {
  const { t } = useTranslation("taskNew");
  const labels = labelsOf(props.type.settings[spanFieldKeys(props).labels]);
  const source = sourceText(props.record, t("labelConfig.preview.sequenceSample"));
  const text = source.kind === "text" ? source.text : "";
  const marks = useEntityMarks(text, snapUnitOf(props), props.locale);

  return (
    <div className="flex flex-col gap-(--space-sm)">
      {source.kind === "omitted" ? (
        <OmittedSource />
      ) : (
        <SpanText
          text={text}
          marks={marks.entities.map((entity) => ({
            ...entity,
            color: colorFor(labels, entity.label),
          }))}
          highlight={marks.pending === null ? null : { ...marks.pending, tone: "pending" }}
          onSelect={marks.onSelect}
          testId="sequence-source-text"
        />
      )}
      <TypeChips
        title={t("labelConfig.preview.entityTypes")}
        labels={labels}
        pressed={(name) => marks.active === name}
        onPress={marks.onType}
      />
      <MarkedSpanList
        title={t("labelConfig.preview.entityList")}
        spans={marks.entities.map((entity) => ({
          ...entity,
          text: text.slice(entity.start, entity.end),
          color: colorFor(labels, entity.label),
        }))}
        onDelete={marks.onDelete}
      />
    </div>
  );
}
