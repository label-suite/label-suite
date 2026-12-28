/** Marking entities, shared by entity recognition and the unified control. */
import { useRef, useState } from "react";

import { type Announce, markEvent } from "./announcement";
import { type Refusal, sameMark, shortened } from "./overlap-refusal";
import { snapSelection } from "./snap-selection";
import { type SourceItem, textAt, textOf } from "./source-text";
import {
  isPlaced,
  type LabelledSpan,
  type ListedSpan,
  rangesIntersect,
  sameRange,
  type SpanRange,
} from "./span-rules";

/** The entities with `entity` last; unchanged when the same type already marks the same place. */
function withEntity(
  entities: readonly LabelledSpan[],
  entity: LabelledSpan,
): readonly LabelledSpan[] {
  return entities.some((each) => sameMark(each, entity)) ? entities : [...entities, entity];
}

/** `entities` with the same type on the same place once, the first kept, as a prefill may hold it twice. */
export function uniqueEntities(entities: readonly LabelledSpan[]): LabelledSpan[] {
  return [...entities.reduce(withEntity, [])];
}

/** What {@link useEntityMarks} works on. */
export interface EntityMarksInput<Mark extends ListedSpan = LabelledSpan> {
  /** The texts, in segment order. */
  items: readonly SourceItem[];
  /** Where a drag lands: `word` or `character`. */
  snap: string;
  /** The interface language, for word snapping. */
  locale: string;
  /** The entities, in the order added. */
  entities: readonly Mark[];
  /** The entities changed. */
  onChange: (entities: (NoInfer<Mark> | LabelledSpan)[]) => void;
  /** Refuses a selection that crosses an entity; else entities may cross. */
  refuseOverlap?: boolean;
  /** A selection of exactly an entity only selects it, for a relation to use. */
  selectsMarked?: boolean;
  /** Hears what was selected, marked and deleted. */
  onAnnounce?: Announce;
}

/**
 * Marking entities in both orders of type and drag (S87–S90): the entities
 * are the caller's, the active type and the one waiting highlight are kept
 * here. An item pair's two texts share them; a drag snaps to the words of its
 * own text.
 * The same type on the same place is one entity (clarification Q2): marking
 * it again adds nothing and says nothing.
 * With `refuseOverlap` a selection that crosses an entity is refused at once
 * and the active type stays. `again` is the same finger selection adjusted:
 * what it made before, the highlight or the entity, is replaced in its place,
 * and stays when the new range is refused (design D9).
 * `onSelect` gives back the snapped range, for the unified control's
 * relation draft to use the same drag; null when it was refused.
 */
export function useEntityMarks<Mark extends ListedSpan>(input: EntityMarksInput<Mark>) {
  const { items, snap, locale, entities, onChange } = input;
  // One without a place can neither be crossed nor be the same as another.
  const placed: readonly LabelledSpan[] = entities.filter(isPlaced);
  const [active, setActive] = useState<string | null>(null);
  const [pending, setPending] = useState<SpanRange | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  /** The entity the finger selection that is still there made. */
  const made = useRef<LabelledSpan | null>(null);

  const crossed = (among: readonly LabelledSpan[], range: SpanRange) =>
    input.refuseOverlap === true ? among.filter((each) => rangesIntersect(each, range)) : [];
  const put = (entity: LabelledSpan, own: LabelledSpan | null) => {
    if (placed.some((each) => each !== own && sameMark(each, entity))) return;
    made.current = entity;
    const count = entities.length + (own === null ? 1 : 0);
    input.onAnnounce?.(markEvent("added", entity, items, count));
    onChange(
      own === null
        ? [...entities, entity]
        : entities.map((each) => (isPlaced(each) && sameMark(each, own) ? entity : each)),
    );
  };

  const onSelect = (range: SpanRange, again = false): SpanRange | null => {
    const snapped = snapSelection(textOf(items, range.segment), range, snap, locale);
    if (!again) made.current = null;
    const own = placed.find((each) => made.current !== null && sameMark(each, made.current));
    const others = own === undefined ? placed : placed.filter((each) => each !== own);
    const selects = input.selectsMarked === true && others.some((each) => sameRange(each, snapped));
    const blocking = selects ? [] : crossed(others, snapped);
    if (blocking.length > 0) {
      setRefusal({ range: snapped, blocking, stands: true });
      if (!again) setPending(null);
      return null;
    }
    setRefusal(null);
    setPending(active === null || selects ? snapped : null);
    if (active === null || selects)
      input.onAnnounce?.({ kind: "selected", text: shortened(textAt(items, snapped)) });
    else put({ ...snapped, label: active }, own ?? null);
    return snapped;
  };
  const onSelectionEnd = () => {
    made.current = null;
    if (refusal !== null && pending !== null) setRefusal({ ...refusal, stands: false });
  };
  const onType = (label: string) => {
    if (refusal?.stands === true) {
      // Nothing to mark; only a type chosen before the selection can be changed.
      if (active !== null) setActive(active === label ? null : label);
      return;
    }
    if (pending === null) {
      setActive(active === label ? null : label);
      return;
    }
    const blocking = crossed(placed, pending);
    if (blocking.length > 0) {
      setRefusal({ range: pending, blocking, stands: true });
      return;
    }
    setActive(label);
    setPending(null);
    setRefusal(null);
    put({ ...pending, label }, null);
    made.current = null;
  };
  const onDelete = (index: number, triples = 0) => {
    const entity = entities[index];
    onChange(entities.filter((_, i) => i !== index));
    setRefusal(null);
    if (entity === undefined) return;
    const event = markEvent("deleted", entity, items, entities.length - 1);
    input.onAnnounce?.(triples > 0 ? { ...event, triples } : event);
  };
  return { active, pending, refusal, onSelect, onSelectionEnd, onType, onDelete };
}
