/** Marking a sequence: ranges that never overlap, each selected before it gets its type. */
import { useState } from "react";

import { type Announce, markEvent } from "./announcement";
import { type Refusal, shortened } from "./overlap-refusal";
import { snapSelection } from "./snap-selection";
import { type SourceItem, textAt, textOf } from "./source-text";
import {
  isPlaced,
  type LabelledSpan,
  type ListedSpan,
  rangesIntersect,
  type SpanRange,
} from "./span-rules";

/** What {@link useSequenceMarks} works on. */
export interface SequenceMarksInput<Mark extends ListedSpan = LabelledSpan> {
  /** The texts, in segment order. */
  items: readonly SourceItem[];
  /** The marks, in the order added. */
  marks: readonly Mark[];
  /** The marks changed. */
  onChange: (marks: (NoInfer<Mark> | LabelledSpan)[]) => void;
  /** Where a drag lands: `word` or `character`. */
  snap: string;
  /** The interface language, for word snapping. */
  locale: string;
  /** Hears what was selected, marked and deleted. */
  onAnnounce?: Announce;
}

/**
 * The selection waiting for a type, over marks the caller owns. One that
 * crosses a mark is refused at once. `again` is the same finger selection
 * adjusted: it takes the place of the one before, and when it is refused the
 * last allowed one stays (design D9).
 */
export function useSequenceMarks<Mark extends ListedSpan>(input: SequenceMarksInput<Mark>) {
  const { items, marks, onChange, snap, locale, onAnnounce } = input;
  const [pending, setPending] = useState<SpanRange | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const onSelect = (range: SpanRange, again = false) => {
    const snapped = snapSelection(textOf(items, range.segment), range, snap, locale);
    const blocking = marks.filter(isPlaced).filter((mark) => rangesIntersect(mark, snapped));
    if (blocking.length === 0) {
      setPending(snapped);
      setRefusal(null);
      onAnnounce?.({ kind: "selected", text: shortened(textAt(items, snapped)) });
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
    const mark = { segment, start, end, label };
    onChange([...marks, mark]);
    onAnnounce?.(markEvent("added", mark, items, marks.length + 1));
    clear();
  };
  const onDelete = (index: number) => {
    const mark = marks[index];
    onChange(marks.filter((_, i) => i !== index));
    if (mark !== undefined) onAnnounce?.(markEvent("deleted", mark, items, marks.length - 1));
    clear();
  };
  return { pending, refusal, onSelect, onSelectionEnd, onType, onDelete };
}
