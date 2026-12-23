/** Marking a sequence: ranges that never overlap, each selected before it gets its type. */
import { useState } from "react";

import type { Refusal } from "./overlap-refusal";
import { snapSelection } from "./snap-selection";
import { type SourceItem, textOf } from "./source-text";
import { type LabelledSpan, rangesIntersect, type SpanRange } from "./span-rules";

/** What {@link useSequenceMarks} works on. */
export interface SequenceMarksInput {
  /** The texts, in segment order. */
  items: readonly SourceItem[];
  /** The marks, in the order added. */
  marks: readonly LabelledSpan[];
  /** The marks changed. */
  onChange: (marks: LabelledSpan[]) => void;
  /** Where a drag lands: `word` or `character`. */
  snap: string;
  /** The interface language, for word snapping. */
  locale: string;
}

/**
 * The selection waiting for a type, over marks the caller owns. One that
 * crosses a mark is refused at once. `again` is the same finger selection
 * adjusted: it takes the place of the one before, and when it is refused the
 * last allowed one stays (design D9).
 */
export function useSequenceMarks({ items, marks, onChange, snap, locale }: SequenceMarksInput) {
  const [pending, setPending] = useState<SpanRange | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const onSelect = (range: SpanRange, again = false) => {
    const snapped = snapSelection(textOf(items, range.segment), range, snap, locale);
    const blocking = marks.filter((mark) => rangesIntersect(mark, snapped));
    if (blocking.length === 0) {
      setPending(snapped);
      setRefusal(null);
      return;
    }
    setRefusal({ range: snapped, blocking, stands: true });
    if (!again) setPending(null);
  };
  const onSelectionEnd = () => {
    if (refusal !== null && pending !== null) setRefusal({ ...refusal, stands: false });
  };
  const clear = () => {
    setPending(null);
    setRefusal(null);
  };
  const onType = (label: string) => {
    if (pending === null || refusal?.stands === true) return;
    const { segment, start, end } = pending;
    onChange([...marks, { segment, start, end, label }]);
    clear();
  };
  const onDelete = (index: number) => {
    onChange(marks.filter((_, i) => i !== index));
    clear();
  };
  return { pending, refusal, onSelect, onSelectionEnd, onType, onDelete };
}
