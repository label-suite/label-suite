import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

import type { Announce } from "./announcement";
import { BypassRegion, type BypassTickState } from "./bypass-region";
import { BypassChip, BypassRow } from "./bypass-tick";
import { ControlHeading, type ControlHeadingLevel } from "./control-heading";
import type { DialogueWords } from "./dialogue-sources";
import { EntityParts } from "./entity-parts";
import { drawnEntities, type OverlapMessage } from "./overlap-refusal";
import { RelationBuilder } from "./relation-builder";
import { entityAt, type TextSlot, type Triple, usesPlace } from "./relation-triples";
import { rejectionOf } from "./rejection-of";
import { SelectionNotes } from "./selection-notes";
import { type SourceItem, textAt, turnNumbersOf } from "./source-text";
import {
  isPlaced,
  type LabelledSpan,
  type ListedSpan,
  sameRange,
  type SpanRange,
} from "./span-rules";
import { SpanSources } from "./span-sources";
import { useEntityMarks } from "./use-entity-marks";
import { SPAN_CONTROL } from "./finger-selection";

/** One of the two output types of the control. */
export interface UnifiedPart {
  /** The type's name. */
  name: string;
  /** Its 「無法判定」 tick. */
  tick: BypassTickState;
  /** The type allows 「無法判定」: its tick is drawn. */
  allowsBypass: boolean;
}

/** Props of {@link EntityRelationControl}. */
export interface EntityRelationControlProps<Mark extends ListedSpan = LabelledSpan> {
  /** The texts to mark, in segment order. */
  items: readonly SourceItem[];
  /** The entity types with their stored colours. */
  labels: readonly { name: string; color: string | null }[];
  /** The entities, in the order added. */
  entities: readonly Mark[];
  /** The entities changed: one added or deleted. */
  onEntities: (entities: (NoInfer<Mark> | LabelledSpan)[]) => void;
  /** The semantic types of a relation. */
  types: readonly string[];
  /** The triples, in the order added. */
  triples: readonly Triple[];
  /** The triples changed: one added, given a type or deleted. */
  onTriples: (triples: Triple[]) => void;
  /** Where a drag lands: `word` or `character`. */
  snap: string;
  /** The interface language, for word snapping. */
  locale: string;
  /** What stands in the place of a text that could not be brought back. */
  omitted?: ReactNode;
  /** What the page says under the text, such as the pre-annotations left out. */
  notes?: ReactNode;
  /** The type marking the entities. */
  entity: UnifiedPart;
  /** The type taking its entities. */
  relation: UnifiedPart;
  /** The level of its small headings; 5 when absent. */
  headingLevel?: ControlHeadingLevel;
  /** Draws the frame and the rules between its parts; else its title is a block's own. */
  framed?: boolean;
  /**
   * Whether a selection that crosses an entity is refused. False also draws a
   * short entity over a long one; absent, entities cross and the last is on top.
   */
  refuseOverlap?: boolean;
  /** The page's own sentence for a selection that crosses marks. */
  overlapMessage?: OverlapMessage;
  /** Said under the text where the browser cannot find words; absent for nothing. */
  snapNotice?: string;
  /** A finger's selection counts once it rests for 0.8 seconds; else only a released drag counts. */
  touchSettle?: boolean;
  /** Makes each text a tab stop the keyboard selects in, and says how; absent, only a drag selects. */
  keyboardSelect?: string;
  /** Said when a triple is in the list already, which then stays as it is; absent, it is added. */
  duplicateMessage?: string;
  /**
   * Says how many triples were deleted because they used a deleted entity.
   * Absent, they stay.
   */
  cascadeMessage?: (count: number) => string;
  /** Hears what was selected, marked and deleted, and keeps the focus near a deleted row. */
  onAnnounce?: Announce;
  /** Only to be looked at: it can be read and selected, and nothing can be changed. */
  readOnly?: boolean;
  /**
   * Says that the relations are 「無法判定」 with the entities. It is given while
   * they are: the relations' tick is then ticked and cannot be taken back alone.
   */
  linkedNote?: string;
  /** The texts are the turns of a dialogue, and what the page says in it. */
  dialogue?: DialogueWords;
  /** The marks to draw, where not every one with a place is; all are listed. */
  drawn?: readonly LabelledSpan[];
}

/**
 * The entity marks of the block, the selection a slot can take, and what a
 * deleted entity takes with it: with `cascadeMessage`, the triples that use
 * its place, unless another entity is on the same one (04-02 §整合模式).
 */
function useUnifiedMarks<Mark extends ListedSpan>(props: EntityRelationControlProps<Mark>) {
  const { items, entities, triples } = props;
  const [selection, setSelection] = useState<TextSlot | null>(null);
  /** How many triples the last deletion took; said until the next change of the entities. */
  const [deleted, setDeleted] = useState(0);
  const marking = useEntityMarks({
    ...props,
    onChange: (next) => {
      setDeleted(0);
      props.onEntities(next);
    },
    selectsMarked: true,
  });
  const onSelect = (range: SpanRange, again?: boolean) => {
    const snapped = marking.onSelect(range, again);
    if (snapped !== null) setSelection({ ...snapped, text: textAt(items, snapped) });
    else if (again !== true) setSelection(null);
  };
  const onDelete = (index: number) => {
    const entity = entities[index];
    // Of one without a place no triple can be an end.
    const place = entity !== undefined && isPlaced(entity) ? entity : null;
    const shared = entities.some(
      (each, i) => i !== index && place !== null && isPlaced(each) && sameRange(each, place),
    );
    const left =
      props.cascadeMessage === undefined || place === null || shared
        ? triples
        : triples.filter((triple) => !usesPlace(triple, place));
    const taken = triples.length - left.length;
    marking.onDelete(index, taken);
    if (taken === 0) return;
    props.onTriples([...left]);
    setDeleted(taken);
  };
  return { marking, selection, onSelect, onDelete, deleted };
}

/** Props of {@link EntitySide}. */
interface EntitySideProps {
  /** It is off by itself, and the sentence under it is not. */
  off: boolean;
  /** What is in it is read-only already, and can still be read. */
  readOnly: boolean | undefined;
  /** The text and the entities. */
  children: ReactNode;
}

/** The text and the entities; `off`, they fade and nothing in them works. */
function EntitySide({ off, readOnly, children }: EntitySideProps) {
  if (!off) return children;
  return (
    <div inert={readOnly !== true} className="flex flex-col gap-3 opacity-50">
      {children}
    </div>
  );
}

/** What is said in the place of the relations while they are off with the entities. */
function LinkedNote({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p
      id={id}
      role="status"
      data-testid="bypass-linked-note"
      className="text-(length:--text-meta) leading-(--leading-body-zh) text-info"
    >
      {children}
    </p>
  );
}

/**
 * The shared text (an item pair's two), the entity part and the relation part.
 * One drag is both the entity selection and the relation draft's selection
 * (第 2 條); E1 and E2 must be a marked entity, as in the prototype. It starts
 * over with the entity tick; the relation part also on its own, leaving the
 * entities (S129).
 */
function UnifiedBody<Mark extends ListedSpan>({
  noteId,
  ...props
}: EntityRelationControlProps<Mark> & { noteId: string }) {
  const { items, labels, entities, relation, headingLevel, cascadeMessage, readOnly } = props;
  const { t } = useTranslation("answerControls");
  const { marking, selection, onSelect, onDelete, deleted } = useUnifiedMarks(props);
  const placed = entities.filter(isPlaced);
  const drawn = drawnEntities(props.drawn ?? placed, labels, marking, props.refuseOverlap);
  const linked = props.linkedNote !== undefined;
  return (
    <div {...SPAN_CONTROL} className="flex flex-col gap-3">
      <EntitySide off={linked} readOnly={readOnly}>
        <SpanSources
          touchSettle={props.touchSettle}
          keyboardSelect={props.keyboardSelect}
          onSelectionEnd={marking.onSelectionEnd}
          items={items}
          marks={drawn.marks}
          highlight={drawn.highlight}
          onSelect={onSelect}
          omitted={props.omitted}
          testId="sequence-source-text"
          dialogue={props.dialogue}
          saysSelection
          rejection={rejectionOf({ ...props, refusal: marking.refusal })}
          readOnly={readOnly}
        />
        <SelectionNotes {...props} refusal={marking.refusal} />
        {props.notes}
        <EntityParts
          items={items}
          labels={labels}
          entities={entities}
          marking={marking}
          onDelete={onDelete}
          keepsFocus={props.onAnnounce !== undefined}
          readOnly={readOnly}
          note={deleted > 0 ? cascadeMessage?.(deleted) : null}
          headingLevel={headingLevel}
        />
      </EntitySide>
      {props.framed === false ? null : <Separator />}
      {linked ? <LinkedNote id={noteId}>{props.linkedNote}</LinkedNote> : null}
      <BypassRegion tick={{ ...relation.tick, on: relation.tick.on || linked }} readOnly={readOnly}>
        <RelationBuilder
          name={relation.name}
          types={props.types}
          triples={props.triples}
          onTriples={props.onTriples}
          itemNames={items.map((item) => item.name)}
          turnNumbers={turnNumbersOf(items)}
          selection={selection}
          resolve={(selected) =>
            entityAt(
              placed.map((item) => ({ ...item, text: textAt(items, item) })),
              selected,
            )
          }
          refusal={t("notMarked")}
          exists={
            cascadeMessage === undefined
              ? undefined
              : (end) => placed.some((item) => sameRange(item, end))
          }
          duplicateMessage={props.duplicateMessage}
          onAnnounce={props.onAnnounce}
          readOnly={readOnly}
          headingLevel={headingLevel}
        />
      </BypassRegion>
    </div>
  );
}

/**
 * Entities and the relations between them in one block (ui-design §整合預覽;
 * design D8). Top to bottom: the text, 「實體類型」 and its chips, the entity
 * list, a rule, the relation part, then one row with each type's prefixed
 * 「無法判定」 tick (S127). The entity tick disables the whole block, relation
 * part included (S128); the relation tick only the relation part (S129). What
 * a tick clears is the caller's. With `linkedNote` the two parts are off one by
 * one, so that the sentence between them can be read. The block has a card frame of its own, the
 * prototype's `.preview-unified`, which no other control has; a tick fades
 * what is in the frame, never the frame.
 */
export function EntityRelationControl<Mark extends ListedSpan>(
  props: EntityRelationControlProps<Mark>,
) {
  const { headingLevel = 5, framed = true } = props;
  const { t } = useTranslation("answerControls");
  const title = t("unifiedTitle");
  const noteId = useId();
  const linked = props.linkedNote !== undefined;
  const ticks = [
    { ...props.entity, locked: false },
    { ...props.relation, locked: linked },
  ].filter(
    ({ allowsBypass, tick, locked }) =>
      allowsBypass && (props.readOnly !== true || tick.on || locked),
  );
  return (
    <section
      aria-label={title}
      data-preview="entity_relation"
      className={cn(
        "flex flex-col gap-2.5",
        framed && "rounded-(--radius-md) border border-border bg-card p-(--space-md)",
      )}
    >
      <ControlHeading level={headingLevel === 5 ? 4 : 2}>{title}</ControlHeading>
      <div className="flex flex-col gap-3">
        <BypassRegion tick={props.entity.tick} wrap={!linked} readOnly={props.readOnly}>
          <UnifiedBody {...props} noteId={noteId} />
        </BypassRegion>
        {ticks.length > 0 ? (
          <BypassRow ruled={framed}>
            {ticks.map(({ name, tick, locked }) => (
              <BypassChip
                key={tick.id}
                label={t("bypass.prefixed", { name })}
                pressed={tick.on || locked}
                locked={locked}
                readOnly={props.readOnly}
                describedBy={locked ? noteId : undefined}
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
