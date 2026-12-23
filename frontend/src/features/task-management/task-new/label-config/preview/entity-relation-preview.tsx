import { useState } from "react";
import { useTranslation } from "react-i18next";

import { colorFor, labelsOf } from "@/components/answer-controls/answer-settings";
import { BypassRegion, type BypassTickState } from "@/components/answer-controls/bypass-region";
import { BypassChip, BypassRow } from "@/components/answer-controls/bypass-tick";
import { MarkedSpanList } from "@/components/answer-controls/marked-span-list";
import { entityAt, type TextSlot } from "@/components/answer-controls/relation-triples";
import { nameOf, textAt } from "@/components/answer-controls/source-text";
import { SpanSources } from "@/components/answer-controls/span-sources";
import { TypeChips } from "@/components/answer-controls/type-chips";
import { uniqueEntities, useEntityMarks } from "@/components/answer-controls/use-entity-marks";
import { Separator } from "@/components/ui/separator";

import { BYPASS_KEY } from "./output-preview-registry";
import { prefillWhile, type OutputPreviewProps } from "./output-preview-props";
import { PrefillErrorList } from "./prefill-error-list";
import { prefilledSpans, prefilledTriples } from "./prefill-values";
import { relationTypesOf, snapUnitOf, sourceItems, spanFieldKeys } from "./preview-source";
import { OmittedSource } from "./span-parts";
import { TrialRelations } from "./trial-relations";
import { useBypassTick } from "./use-bypass-tick";

/** Props of {@link EntityRelationPreview}. */
export interface EntityRelationPreviewProps {
  /** The entity source's preview props (entity recognition). */
  entity: OutputPreviewProps;
  /** The preview props of the type taking its entities (relation identification). */
  relation: OutputPreviewProps;
}

/** The props without the prefilled value while the entity tick is on (S128). */
function prefillOff(props: OutputPreviewProps, bypassed: boolean): OutputPreviewProps {
  return { ...props, prefill: prefillWhile(props.prefill, bypassed) };
}

/** Props of {@link UnifiedBody}. */
interface UnifiedBodyProps extends EntityRelationPreviewProps {
  /** The relation part's 「無法判定」 tick. */
  relationTick: BypassTickState;
}

/**
 * The shared text (an item pair's two), the entity part and the relation part. One drag is both
 * the entity selection and the relation draft's selection (第 2 條); E1 and
 * E2 must be a marked entity, as in the prototype; the relation part starts over on its own tick, leaving the entities (S129).
 */
function UnifiedBody({ entity, relation, relationTick }: UnifiedBodyProps) {
  const { t } = useTranslation("taskNew");
  const { t: tc } = useTranslation("answerControls");
  const labels = labelsOf(entity.type.settings[spanFieldKeys(entity).labels]);
  const items = sourceItems(entity, t("labelConfig.preview.sequenceSample"), t);
  const itemNames = items.map((item) => item.name);
  const [entities, setEntities] = useState(() =>
    uniqueEntities(prefilledSpans(entity.prefill?.value)),
  );
  const marks = useEntityMarks({
    items,
    snap: snapUnitOf(entity),
    locale: entity.locale,
    entities,
    onChange: setEntities,
  });
  const [selection, setSelection] = useState<TextSlot | null>(null);
  const relationPrefill = prefillWhile(relation.prefill, relationTick.on);

  return (
    <div className="flex flex-col gap-3">
      <SpanSources
        omitted={<OmittedSource />}
        items={items}
        marks={entities.map((item) => ({ ...item, color: colorFor(labels, item.label) }))}
        highlight={marks.pending === null ? null : { ...marks.pending, tone: "pending" }}
        onSelect={(range) => {
          const snapped = marks.onSelect(range);
          setSelection({ ...snapped, text: textAt(items, snapped) });
        }}
        testId="sequence-source-text"
      />
      <PrefillErrorList
        rejected={[...(entity.prefill?.rejected ?? []), ...(relation.prefill?.rejected ?? [])]}
        itemNames={itemNames}
      />
      <TypeChips
        title={tc("entityTypes")}
        labels={labels}
        pressed={(name) => marks.active === name}
        onPress={marks.onType}
      />
      <MarkedSpanList
        title={tc("entityList")}
        spans={entities.map((item) => ({
          ...item,
          text: textAt(items, item),
          itemName: nameOf(items, item.segment),
          color: colorFor(labels, item.label),
        }))}
        onDelete={marks.onDelete}
      />
      <Separator />
      <BypassRegion tick={relationTick}>
        <TrialRelations
          name={relation.type.name}
          types={relationTypesOf(relation)}
          initialTriples={prefilledTriples(relationPrefill?.value)}
          itemNames={itemNames}
          selection={selection}
          resolve={(selected) =>
            entityAt(
              entities.map((item) => ({ ...item, text: textAt(items, item) })),
              selected,
            )
          }
          refusal={tc("notMarked")}
        />
      </BypassRegion>
    </div>
  );
}

/**
 * The unified preview (ui-design §整合預覽; design D8; spec task-label-config
 * 「整合預覽」「整合預覽的無法判定」): when the type declaring an `entitySource`
 * and its source are both chosen, one block titled 「整合預覽」 takes the
 * source's place. Top to bottom: the text, 「實體類型」 and its chips, the
 * entity list, a rule, the relation part, then one row with each type's
 * prefixed 「無法判定」 tick (S127). The entity tick clears and disables the
 * whole block, relation part included (S128); the relation tick only the
 * relation part (S129). The block has a card frame of its own, the prototype's
 * `.preview-unified`, which no other preview has; a tick fades what is in the
 * frame, never the frame.
 */
export function EntityRelationPreview({ entity, relation }: EntityRelationPreviewProps) {
  const { t } = useTranslation("answerControls");
  const title = t("unifiedTitle");
  const entityTick = useBypassTick(entity.type.settings[BYPASS_KEY] === true);
  const relationTick = useBypassTick(relation.type.settings[BYPASS_KEY] === true);
  const ticks = [
    { name: entity.type.name, tick: entityTick, shown: entity.type.settings[BYPASS_KEY] === true },
    {
      name: relation.type.name,
      tick: relationTick,
      shown: relation.type.settings[BYPASS_KEY] === true,
    },
  ].filter((entry) => entry.shown);

  return (
    <section
      aria-label={title}
      data-preview="entity_relation"
      className="flex flex-col gap-2.5 rounded-(--radius-md) border border-border bg-card p-(--space-md)"
    >
      <h4 className="text-(length:--text-caption) leading-(--leading-body-zh) font-bold text-foreground">
        {title}
      </h4>
      <div className="flex flex-col gap-3">
        <BypassRegion tick={entityTick}>
          <UnifiedBody
            entity={prefillOff(entity, entityTick.on)}
            relation={prefillOff(relation, entityTick.on)}
            relationTick={relationTick}
          />
        </BypassRegion>
        {ticks.length > 0 ? (
          <BypassRow>
            {ticks.map(({ name, tick }) => (
              <BypassChip
                key={tick.id}
                label={t("bypass.prefixed", { name })}
                pressed={tick.on}
                controls={tick.id}
                onToggle={tick.onToggle}
              />
            ))}
          </BypassRow>
        ) : null}
      </div>
    </section>
  );
}
