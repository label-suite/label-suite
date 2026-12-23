/** The entity preview's trial marks, shared by entity recognition and the unified preview. */
import { useState } from "react";

import { snapSelection } from "@/components/answer-controls/snap-selection";
import { type SourceItem, textOf } from "@/components/answer-controls/source-text";
import { sameRange, type SpanRange } from "@/components/answer-controls/span-rules";

/** One trial entity: a range and its type. */
export interface Entity extends SpanRange {
  /** The type's name. */
  label: string;
}

/** The entities with `entity` last; unchanged when the same type already marks the same place. */
function withEntity(entities: Entity[], entity: Entity): Entity[] {
  const known = entities.some((each) => each.label === entity.label && sameRange(each, entity));
  return known ? entities : [...entities, entity];
}

/**
 * The entity preview's trial state: both orders of type and drag (S87–S90).
 * An item pair's two texts share the types and the one waiting highlight; a
 * drag snaps to the words of its own text.
 * The same type on the same place is one entity (clarification Q2): marking
 * it again, or prefilling it twice, adds nothing and says nothing.
 * `onSelect` gives back the snapped range, for the unified preview's
 * relation draft to use the same drag.
 */
export function useEntityMarks(
  items: readonly SourceItem[],
  snap: string,
  locale: string,
  initial: readonly Entity[] = [],
) {
  const [entities, setEntities] = useState<Entity[]>(() => initial.reduce(withEntity, []));
  const [active, setActive] = useState<string | null>(null);
  const [pending, setPending] = useState<SpanRange | null>(null);

  const onSelect = (range: SpanRange): SpanRange => {
    const snapped = snapSelection(textOf(items, range.segment), range, snap, locale);
    if (active === null) setPending(snapped);
    else setEntities(withEntity(entities, { ...snapped, label: active }));
    return snapped;
  };
  const onType = (label: string) => {
    if (active === label) {
      setActive(null);
      return;
    }
    setActive(label);
    if (pending !== null) {
      setEntities(withEntity(entities, { ...pending, label }));
      setPending(null);
    }
  };
  const onDelete = (index: number) => {
    setEntities(entities.filter((_, i) => i !== index));
  };
  return { entities, active, pending, onSelect, onType, onDelete };
}
