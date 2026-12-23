/** Marking entities, shared by entity recognition and the unified control. */
import { useState } from "react";

import { snapSelection } from "./snap-selection";
import { type SourceItem, textOf } from "./source-text";
import { sameRange, type SpanRange } from "./span-rules";

/** One entity: a range and its type. */
export interface Entity extends SpanRange {
  /** The type's name. */
  label: string;
}

/** The entities with `entity` last; unchanged when the same type already marks the same place. */
function withEntity(entities: readonly Entity[], entity: Entity): readonly Entity[] {
  const known = entities.some((each) => each.label === entity.label && sameRange(each, entity));
  return known ? entities : [...entities, entity];
}

/** `entities` with the same type on the same place once, the first kept, as a prefill may hold it twice. */
export function uniqueEntities(entities: readonly Entity[]): Entity[] {
  return [...entities.reduce(withEntity, [])];
}

/** What {@link useEntityMarks} works on. */
export interface EntityMarksInput {
  /** The texts, in segment order. */
  items: readonly SourceItem[];
  /** Where a drag lands: `word` or `character`. */
  snap: string;
  /** The interface language, for word snapping. */
  locale: string;
  /** The entities, in the order added. */
  entities: readonly Entity[];
  /** The entities changed. */
  onChange: (entities: Entity[]) => void;
}

/**
 * Marking entities in both orders of type and drag (S87–S90): the entities
 * are the caller's, the active type and the one waiting highlight are kept
 * here. An item pair's two texts share them; a drag snaps to the words of its
 * own text.
 * The same type on the same place is one entity (clarification Q2): marking
 * it again adds nothing and says nothing.
 * `onSelect` gives back the snapped range, for the unified control's
 * relation draft to use the same drag.
 */
export function useEntityMarks({ items, snap, locale, entities, onChange }: EntityMarksInput) {
  const [active, setActive] = useState<string | null>(null);
  const [pending, setPending] = useState<SpanRange | null>(null);

  const add = (entity: Entity) => {
    const next = withEntity(entities, entity);
    if (next !== entities) onChange([...next]);
  };
  const onSelect = (range: SpanRange): SpanRange => {
    const snapped = snapSelection(textOf(items, range.segment), range, snap, locale);
    if (active === null) setPending(snapped);
    else add({ ...snapped, label: active });
    return snapped;
  };
  const onType = (label: string) => {
    if (active === label) {
      setActive(null);
      return;
    }
    setActive(label);
    if (pending !== null) {
      add({ ...pending, label });
      setPending(null);
    }
  };
  const onDelete = (index: number) => {
    onChange(entities.filter((_, i) => i !== index));
  };
  return { active, pending, onSelect, onType, onDelete };
}
