import type { TFunction } from "i18next";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { colorFor } from "./answer-settings";
import { ControlHeading, type ControlHeadingLevel } from "./control-heading";
import { MarkedSpanList } from "./marked-span-list";
import { snapSelection } from "./snap-selection";
import { nameOf, type SourceItem, textAt, textOf } from "./source-text";
import { SpanRejection } from "./span-rejection";
import { blockingSpans, type LabelledSpan, type SpanRange } from "./span-rules";
import { SpanSources, type SourceHighlight, type SourceMark } from "./span-sources";
import { TypeChips } from "./type-chips";

/** The selection waiting for a type, and the marks in its way. */
interface Pending extends SpanRange {
  /** Indexes of the marks it overlaps; refused when not empty. */
  blocking: number[];
}

/** True when every mark in the way contains the selection: the mark is outlined instead. */
function isInside(pending: Pending | null, marks: readonly LabelledSpan[]): boolean {
  if (pending === null || pending.blocking.length === 0) return false;
  return pending.blocking.every((index) => {
    const mark = marks[index];
    return mark !== undefined && mark.start <= pending.start && pending.end <= mark.end;
  });
}

/** The refusal naming the marks in the way; null when nothing is refused. */
function refusalOf(
  pending: Pending | null,
  marks: readonly LabelledSpan[],
  items: readonly SourceItem[],
  t: TFunction<"answerControls">,
): string | null {
  if (pending === null || pending.blocking.length === 0) return null;
  const list = pending.blocking.flatMap((index) => {
    const mark = marks[index];
    if (mark === undefined) return [];
    return [
      t("overlapItem", {
        label: mark.label,
        text: textAt(items, mark),
      }),
    ];
  });
  return t("overlap", { list: list.join("、") });
}

/** Props of {@link SequenceControl}. */
export interface SequenceControlProps {
  /** The texts to mark, in segment order. */
  items: readonly SourceItem[];
  /** The types with their stored colours. */
  labels: readonly { name: string; color: string | null }[];
  /** The marks, in the order added; they never overlap. */
  marks: readonly LabelledSpan[];
  /** The marks changed: one added or deleted. */
  onChange: (marks: LabelledSpan[]) => void;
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

/** The selection waiting for a type, over marks the caller owns. */
function useSequenceMarks({
  items,
  marks,
  onChange,
  snap,
  locale,
}: Pick<SequenceControlProps, "items" | "marks" | "onChange" | "snap" | "locale">) {
  const [pending, setPending] = useState<Pending | null>(null);
  const onSelect = (range: SpanRange) => {
    const snapped = snapSelection(textOf(items, range.segment), range, snap, locale);
    setPending({ ...snapped, blocking: blockingSpans(marks, snapped) });
  };
  const onType = (label: string) => {
    if (pending === null || pending.blocking.length > 0) return;
    const { segment, start, end } = pending;
    onChange([...marks, { segment, start, end, label }]);
    setPending(null);
  };
  const onDelete = (index: number) => {
    onChange(marks.filter((_, i) => i !== index));
    setPending(null);
  };
  return { pending, onSelect, onType, onDelete };
}

/**
 * Sequence tagging (ui-design §八種預覽互動「序列標註」): drag over the unsplit
 * text, then press a type. A selection that crosses a mark or sits inside one
 * is refused on the spot: it is drawn in the error colours (an inside one
 * outlines the mark instead) and a row names the marks in the way; pressing a
 * type then keeps the selection and adds nothing (S165). Touching a mark is
 * fine (S163). Word snapping applies when the drag ends. An item pair has two
 * texts, each with its own marks: only a mark of the same text can be in the
 * way. A mark past the shown cut of a text is only listed.
 */
export function SequenceControl(props: SequenceControlProps) {
  const { items, labels, marks, omitted, notes, headingLevel = 5 } = props;
  const { t } = useTranslation("answerControls");
  const { pending, onSelect, onType, onDelete } = useSequenceMarks(props);
  const inside = isInside(pending, marks);
  const textMarks: SourceMark[] = marks.map((mark, index) => ({
    ...mark,
    color: colorFor(labels, mark.label),
    outlined: inside && pending !== null && pending.blocking.includes(index),
  }));
  const highlight: SourceHighlight | null =
    pending === null || inside
      ? null
      : { ...pending, tone: pending.blocking.length > 0 ? "error" : "pending" };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <ControlHeading level={headingLevel} testId="sequence-source-text-label">
          {t("text")}
        </ControlHeading>
        <SpanSources
          omitted={omitted}
          items={items}
          marks={textMarks}
          highlight={highlight}
          onSelect={onSelect}
          testId="sequence-source-text"
        />
      </div>
      <SpanRejection message={refusalOf(pending, marks, items, t)} />
      {notes}
      <TypeChips
        headingLevel={headingLevel}
        title={t("labelTypes")}
        labels={labels}
        pressed={() => false}
        onPress={onType}
        testId="sequence-label-option"
      />
      <MarkedSpanList
        headingLevel={headingLevel}
        title={t("markedSpans")}
        spans={marks.map((mark) => ({
          ...mark,
          text: textAt(items, mark),
          itemName: nameOf(items, mark.segment),
          color: colorFor(labels, mark.label),
        }))}
        onDelete={onDelete}
      />
    </div>
  );
}
