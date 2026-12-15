import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Separator } from "@/components/ui/separator";

import type { SpanRange } from "../span-rules";
import type { OutputPreviewProps } from "./output-preview-props";
import { PrefillErrorList } from "./prefill-error-list";
import { sourceText } from "./preview-source";
import { RelationBuilder } from "./relation-builder";
import { RelationEntityNotice } from "./relation-entity-notice";
import { prefilledTriples, relationTypesOf, type TextSlot, type Triple } from "./relation-triples";
import { OmittedSource } from "./span-parts";
import { SpanText } from "./span-text";

/** The existing entities: both ends of every triple, each range once, in order (Q2). */
function entitiesOf(triples: readonly Triple[]): TextSlot[] {
  const seen = new Map<string, TextSlot>();
  for (const end of triples.flatMap((triple) => [triple.e1, triple.e2])) {
    const key = `${String(end.start)}-${String(end.end)}`;
    if (!seen.has(key)) seen.set(key, end);
  }
  return [...seen.values()];
}

/**
 * The entity a selection names: the one at the same place, else the first
 * with the same text (the prototype's `findEntitySlot`); null for none.
 */
function entityAt(entities: readonly TextSlot[], selection: TextSlot): TextSlot | null {
  const same = (entity: SpanRange) =>
    entity.start === selection.start && entity.end === selection.end;
  return entities.find(same) ?? entities.find((entity) => entity.text === selection.text) ?? null;
}

/**
 * Relation identification used alone (ui-design §只選關係識別; spec
 * task-label-config 「單獨使用關係識別時實體唯讀」): the existing entities are
 * the two ends of the relation column's triples in the preview record (Q2),
 * highlighted read-only, with no type chips, entity list or entity controls
 * (S94) and no inner title (S174). An argument must be one of them (S95).
 * With none, a notice above the text points to choosing entity recognition
 * too (S182, Q5); it never blocks 「下一步」.
 */
export function RelationPreview(props: OutputPreviewProps) {
  const { t } = useTranslation("taskNew");
  const source = sourceText(props.record, t("labelConfig.preview.sample"));
  const text = source.kind === "text" ? source.text : "";
  const [initial] = useState(() => prefilledTriples(props.prefill?.value));
  const entities = entitiesOf(initial);
  const [selection, setSelection] = useState<TextSlot | null>(null);

  return (
    <div className="flex flex-col gap-(--space-sm)">
      {entities.length === 0 && props.type.entitySourceName !== null ? (
        <RelationEntityNotice name={props.type.name} source={props.type.entitySourceName} />
      ) : null}
      {source.kind === "omitted" ? (
        <OmittedSource />
      ) : (
        <SpanText
          text={text}
          marks={entities.map((entity) => ({ ...entity, color: "var(--ring)" }))}
          highlight={selection === null ? null : { ...selection, tone: "pending" }}
          onSelect={(range) => {
            setSelection({ ...range, text: text.slice(range.start, range.end) });
          }}
        />
      )}
      <PrefillErrorList rejected={props.prefill?.rejected ?? []} />
      <Separator />
      <RelationBuilder
        name={props.type.name}
        types={relationTypesOf(props)}
        initialTriples={initial}
        selection={selection}
        resolve={(selected) => entityAt(entities, selected)}
      />
    </div>
  );
}
