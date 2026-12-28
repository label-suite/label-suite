import type { ReactNode } from "react";

import type { ControlHeadingLevel } from "./control-heading";
import type { Announce } from "./announcement";
import type { DialogueWords } from "./dialogue-sources";
import { EntityParts } from "./entity-parts";
import { drawnEntities, type OverlapMessage } from "./overlap-refusal";
import { rejectionOf } from "./rejection-of";
import { SelectionNotes } from "./selection-notes";
import type { SourceItem } from "./source-text";
import { isPlaced, type LabelledSpan, type ListedSpan } from "./span-rules";
import { SpanSources } from "./span-sources";
import { useEntityMarks } from "./use-entity-marks";
import { SPAN_CONTROL } from "./finger-selection";

/** Props of {@link EntityControl}. */
export interface EntityControlProps<Mark extends ListedSpan = LabelledSpan> {
  /** The texts to mark, in segment order. */
  items: readonly SourceItem[];
  /** The entity types with their stored colours. */
  labels: readonly { name: string; color: string | null }[];
  /** The entities, in the order added. */
  entities: readonly Mark[];
  /** The entities changed: one added or deleted. */
  onChange: (entities: (NoInfer<Mark> | LabelledSpan)[]) => void;
  /** Where a drag lands: `word` or `character`. */
  snap: string;
  /** The interface language, for word snapping. */
  locale: string;
  /** What stands in the place of a text that could not be brought back. */
  omitted?: ReactNode;
  /** What the page says under the text, such as the pre-annotations left out. */
  notes?: ReactNode;
  /** The level of its small headings; 5 when absent. */
  headingLevel?: ControlHeadingLevel;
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
  /** Hears what was selected, marked and deleted, and keeps the focus near a deleted row. */
  onAnnounce?: Announce;
  /** Only to be looked at: it can be read and selected, and nothing can be changed. */
  readOnly?: boolean;
  /** The texts are the turns of a dialogue, and what the page says in it. */
  dialogue?: DialogueWords;
  /** The marks to draw, where not every one with a place is; all are listed. */
  drawn?: readonly LabelledSpan[];
}

/**
 * Entity recognition (ui-design §八種預覽互動「實體辨識」): both orders work.
 * With a type active, a drag adds an entity at once (S87) and the type stays
 * active (S90). Without one, the drag stays highlighted, with no nudging text
 * (S88), until a type is pressed; a new drag replaces it (S89). Pressing the
 * active type again turns it off. An item pair has two texts over one row of
 * types and one list.
 */
export function EntityControl<Mark extends ListedSpan>(props: EntityControlProps<Mark>) {
  const { items, labels, entities, headingLevel, refuseOverlap, readOnly } = props;
  const marking = useEntityMarks(props);
  const shown = props.drawn ?? entities.filter(isPlaced);
  const drawn = drawnEntities(shown, labels, marking, refuseOverlap);
  return (
    <div {...SPAN_CONTROL} className="flex flex-col gap-3">
      <SpanSources
        touchSettle={props.touchSettle}
        keyboardSelect={props.keyboardSelect}
        onSelectionEnd={marking.onSelectionEnd}
        items={items}
        marks={drawn.marks}
        highlight={drawn.highlight}
        onSelect={marking.onSelect}
        readOnly={readOnly}
        omitted={props.omitted}
        testId="sequence-source-text"
        dialogue={props.dialogue}
        rejection={rejectionOf({ ...props, refusal: marking.refusal })}
      />
      <SelectionNotes {...props} refusal={marking.refusal} />
      {props.notes}
      <EntityParts
        items={items}
        labels={labels}
        entities={entities}
        marking={marking}
        onDelete={marking.onDelete}
        keepsFocus={props.onAnnounce !== undefined}
        headingLevel={headingLevel}
        readOnly={readOnly}
      />
    </div>
  );
}
