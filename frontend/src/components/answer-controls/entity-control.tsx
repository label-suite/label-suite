import type { ReactNode } from "react";

import { colorFor } from "./answer-settings";
import type { ControlHeadingLevel } from "./control-heading";
import { EntityParts } from "./entity-parts";
import type { SourceItem } from "./source-text";
import type { LabelledSpan } from "./span-rules";
import { SpanSources } from "./span-sources";
import { useEntityMarks } from "./use-entity-marks";

/** Props of {@link EntityControl}. */
export interface EntityControlProps {
  /** The texts to mark, in segment order. */
  items: readonly SourceItem[];
  /** The entity types with their stored colours. */
  labels: readonly { name: string; color: string | null }[];
  /** The entities, in the order added. */
  entities: readonly LabelledSpan[];
  /** The entities changed: one added or deleted. */
  onChange: (entities: LabelledSpan[]) => void;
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
}

/**
 * Entity recognition (ui-design §八種預覽互動「實體辨識」): both orders work.
 * With a type active, a drag adds an entity at once (S87) and the type stays
 * active (S90). Without one, the drag stays highlighted, with no nudging text
 * (S88), until a type is pressed; a new drag replaces it (S89). Pressing the
 * active type again turns it off. An item pair has two texts over one row of
 * types and one list.
 */
export function EntityControl({
  items,
  labels,
  entities,
  onChange,
  snap,
  locale,
  omitted,
  notes,
  headingLevel,
}: EntityControlProps) {
  const marking = useEntityMarks({ items, snap, locale, entities, onChange });
  return (
    <div className="flex flex-col gap-3">
      <SpanSources
        items={items}
        marks={entities.map((entity) => ({ ...entity, color: colorFor(labels, entity.label) }))}
        highlight={marking.pending === null ? null : { ...marking.pending, tone: "pending" }}
        onSelect={marking.onSelect}
        omitted={omitted}
        testId="sequence-source-text"
      />
      {notes}
      <EntityParts
        items={items}
        labels={labels}
        entities={entities}
        marking={marking}
        headingLevel={headingLevel}
      />
    </div>
  );
}
