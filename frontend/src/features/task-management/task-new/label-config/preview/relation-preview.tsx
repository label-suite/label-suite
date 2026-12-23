import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
  entityAt,
  type TextSlot,
  type Triple,
} from "@/components/answer-controls/relation-triples";
import { textAt } from "@/components/answer-controls/source-text";
import { SpanSources } from "@/components/answer-controls/span-sources";
import { Separator } from "@/components/ui/separator";

import type { OutputPreviewProps } from "./output-preview-props";
import { PrefillErrorList } from "./prefill-error-list";
import { prefilledTriples } from "./prefill-values";
import { relationTypesOf, sourceItems } from "./preview-source";
import { RelationEntityNotice } from "./relation-entity-notice";
import { OmittedSource } from "./span-parts";
import { TrialRelations } from "./trial-relations";

/** The existing entities: both ends of every triple, each range of a text once, in order (Q2). */
function entitiesOf(triples: readonly Triple[]): TextSlot[] {
  const seen = new Map<string, TextSlot>();
  for (const end of triples.flatMap((triple) => [triple.e1, triple.e2])) {
    const key = `${String(end.segment)}-${String(end.start)}-${String(end.end)}`;
    if (!seen.has(key)) seen.set(key, end);
  }
  return [...seen.values()];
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
  const { t: tc } = useTranslation("answerControls");
  const items = sourceItems(props, t("labelConfig.preview.sample"), t);
  const itemNames = items.map((item) => item.name);
  const [initial] = useState(() => prefilledTriples(props.prefill?.value));
  const entities = entitiesOf(initial);
  const [selection, setSelection] = useState<TextSlot | null>(null);

  return (
    <div className="flex flex-col gap-3">
      {entities.length === 0 && props.type.entitySourceName !== null ? (
        <RelationEntityNotice
          name={props.type.name}
          source={props.type.entitySourceName}
          message={props.entityNotice?.(props.type.name, props.type.entitySourceName)}
        />
      ) : null}
      <SpanSources
        omitted={<OmittedSource />}
        items={items}
        marks={entities.map((entity) => ({ ...entity, color: "var(--ring)" }))}
        highlight={selection === null ? null : { ...selection, tone: "pending" }}
        onSelect={(range) => {
          setSelection({ ...range, text: textAt(items, range) });
        }}
      />
      <PrefillErrorList rejected={props.prefill?.rejected ?? []} itemNames={itemNames} />
      <Separator />
      <TrialRelations
        name={props.type.name}
        types={relationTypesOf(props)}
        initialTriples={initial}
        itemNames={itemNames}
        selection={selection}
        resolve={(selected) => entityAt(entities, selected)}
        refusal={tc("notEntity")}
      />
    </div>
  );
}
