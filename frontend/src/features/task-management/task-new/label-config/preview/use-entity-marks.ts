/** The entity preview's trial marks, shared by entity recognition and the unified preview. */
import { useState } from "react";

import { snapSelection } from "../snap-selection";
import type { SpanRange } from "../span-rules";

/** One trial entity: a range and its type. */
export interface Entity extends SpanRange {
  /** The type's name. */
  label: string;
}

/**
 * The entity preview's trial state: both orders of type and drag (S87–S90).
 * `onSelect` gives back the snapped range, for the unified preview's
 * relation draft to use the same drag.
 */
export function useEntityMarks(
  text: string,
  snap: string,
  locale: string,
  initial: readonly Entity[] = [],
) {
  const [entities, setEntities] = useState<Entity[]>([...initial]);
  const [active, setActive] = useState<string | null>(null);
  const [pending, setPending] = useState<SpanRange | null>(null);

  const onSelect = (range: SpanRange): SpanRange => {
    const snapped = snapSelection(text, range, snap, locale);
    if (active === null) setPending(snapped);
    else setEntities([...entities, { ...snapped, label: active }]);
    return snapped;
  };
  const onType = (label: string) => {
    if (active === label) {
      setActive(null);
      return;
    }
    setActive(label);
    if (pending !== null) {
      setEntities([...entities, { ...pending, label }]);
      setPending(null);
    }
  };
  const onDelete = (index: number) => {
    setEntities(entities.filter((_, i) => i !== index));
  };
  return { entities, active, pending, onSelect, onType, onDelete };
}
