import { useState } from "react";
import { useTranslation } from "react-i18next";

import { labelsOf } from "@/components/answer-controls/answer-settings";
import { EntityRelationControl } from "@/components/answer-controls/entity-relation-control";
import { uniqueEntities } from "@/components/answer-controls/use-entity-marks";

import { BYPASS_KEY } from "./output-preview-registry";
import type { OutputPreviewProps } from "./output-preview-props";
import { PrefillErrorList } from "./prefill-error-list";
import { asTriples, prefilledSpans, prefilledTriples } from "./prefill-values";
import { relationTypesOf, snapUnitOf, sourceItems, spanFieldKeys } from "./preview-source";
import { OmittedSource } from "./span-parts";
import { useBypassTick } from "./use-bypass-tick";

/** Props of {@link EntityRelationPreview}. */
export interface EntityRelationPreviewProps {
  /** The entity source's preview props (entity recognition). */
  entity: OutputPreviewProps;
  /** The preview props of the type taking its entities (relation identification). */
  relation: OutputPreviewProps;
}

/** A trial value that starts over whenever `version` changes, as its part of the block does. */
function useTrial<T>(version: string, start: () => T): [T, (value: T) => void] {
  const [held, setHeld] = useState(() => ({ version, value: start() }));
  const current = held.version === version ? held : { version, value: start() };
  if (current !== held) setHeld(current);
  return [
    current.value,
    (value) => {
      setHeld({ version, value });
    },
  ];
}

/**
 * The unified preview (ui-design §整合預覽; design D8; spec task-label-config
 * 「整合預覽」「整合預覽的無法判定」): when the type declaring an `entitySource`
 * and its source are both chosen, one block titled 「整合預覽」 takes the
 * source's place. The entities and the triples are trial state: the entity
 * tick clears both (S128), the relation tick only the triples (S129), and
 * unticking starts them over from the prefilled ones.
 */
export function EntityRelationPreview({ entity, relation }: EntityRelationPreviewProps) {
  const { t } = useTranslation("taskNew");
  const items = sourceItems(entity, t("labelConfig.preview.sequenceSample"), t);
  const allowed = {
    entity: entity.type.settings[BYPASS_KEY] === true,
    relation: relation.type.settings[BYPASS_KEY] === true,
  };
  const entityTick = useBypassTick(allowed.entity);
  const relationTick = useBypassTick(allowed.relation);
  const [entities, setEntities] = useTrial(String(entityTick.version), () =>
    entityTick.on ? [] : uniqueEntities(prefilledSpans(entity.prefill?.value)),
  );
  const [triples, setTriples] = useTrial(
    `${String(entityTick.version)}-${String(relationTick.version)}`,
    () =>
      entityTick.on || relationTick.on ? [] : asTriples(prefilledTriples(relation.prefill?.value)),
  );

  return (
    <EntityRelationControl
      items={items}
      labels={labelsOf(entity.type.settings[spanFieldKeys(entity).labels])}
      entities={entities}
      onEntities={setEntities}
      types={relationTypesOf(relation)}
      triples={triples}
      onTriples={setTriples}
      snap={snapUnitOf(entity)}
      locale={entity.locale}
      omitted={<OmittedSource />}
      notes={
        <PrefillErrorList
          rejected={[...(entity.prefill?.rejected ?? []), ...(relation.prefill?.rejected ?? [])]}
          itemNames={items.map((item) => item.name)}
        />
      }
      entity={{ name: entity.type.name, tick: entityTick, allowsBypass: allowed.entity }}
      relation={{ name: relation.type.name, tick: relationTick, allowsBypass: allowed.relation }}
    />
  );
}
