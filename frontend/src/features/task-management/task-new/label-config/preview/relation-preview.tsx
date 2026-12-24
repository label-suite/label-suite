import { useState } from "react";
import { useTranslation } from "react-i18next";

import { RelationControl } from "@/components/answer-controls/relation-control";
import type { TextSlot } from "@/components/answer-controls/relation-triples";

import type { OutputPreviewProps } from "./output-preview-props";
import { PrefillErrorList } from "./prefill-error-list";
import { asTriples, type PrefilledTriple, prefilledTriples } from "./prefill-values";
import { relationTypesOf, sourceItems } from "./preview-source";
import { RelationEntityNotice } from "./relation-entity-notice";
import { OmittedSource } from "./span-parts";

/** The existing entities: both ends of every triple, each range of a text once, in order (Q2). */
function entitiesOf(triples: readonly PrefilledTriple[]): TextSlot[] {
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
 * the two ends of the relation column's triples in the preview record (Q2).
 * With none, a notice above the text points to choosing entity recognition
 * too (S182, Q5); it never blocks 「下一步」. The triples are trial state.
 */
export function RelationPreview(props: OutputPreviewProps) {
  const { t } = useTranslation("taskNew");
  const items = sourceItems(props, t("labelConfig.preview.sample"), t);
  const [initial] = useState(() => prefilledTriples(props.prefill?.value));
  const [triples, setTriples] = useState(() => asTriples(initial));
  const entities = entitiesOf(initial);
  const { name, entitySourceName: source } = props.type;

  return (
    <RelationControl
      name={name}
      items={items}
      entities={entities}
      types={relationTypesOf(props)}
      triples={triples}
      onTriples={setTriples}
      notice={
        entities.length === 0 && source !== null ? (
          <RelationEntityNotice
            name={name}
            source={source}
            message={props.entityNotice?.(name, source)}
          />
        ) : null
      }
      omitted={<OmittedSource />}
      notes={
        <PrefillErrorList
          rejected={props.prefill?.rejected ?? []}
          itemNames={items.map((item) => item.name)}
        />
      }
    />
  );
}
