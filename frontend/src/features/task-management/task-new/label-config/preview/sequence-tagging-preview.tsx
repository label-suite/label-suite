import { useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { colorFor, labelsOf } from "@/components/answer-controls/answer-settings";
import { MarkedSpanList } from "@/components/answer-controls/marked-span-list";
import { snapSelection } from "@/components/answer-controls/snap-selection";
import { nameOf, type SourceItem, textAt, textOf } from "@/components/answer-controls/source-text";
import { SpanRejection } from "@/components/answer-controls/span-rejection";
import { blockingSpans, type SpanRange } from "@/components/answer-controls/span-rules";
import {
  type SourceHighlight,
  type SourceMark,
  SpanSources,
} from "@/components/answer-controls/span-sources";
import { TypeChips } from "@/components/answer-controls/type-chips";

import type { OutputPreviewProps } from "./output-preview-props";
import { PrefillErrorList } from "./prefill-error-list";
import { prefilledSpans } from "./prefill-values";
import { snapUnitOf, sourceItems, spanFieldKeys } from "./preview-source";
import { OmittedSource } from "./span-parts";

/** One trial mark: a range and its type. */
interface Mark extends SpanRange {
  /** The type's name. */
  label: string;
}

/** The selection waiting for a type, and the marks in its way. */
interface Pending extends SpanRange {
  /** Indexes of the marks it overlaps; refused when not empty. */
  blocking: number[];
}

/** True when every mark in the way contains the selection: the mark is outlined instead. */
function isInside(pending: Pending | null, marks: readonly Mark[]): boolean {
  if (pending === null || pending.blocking.length === 0) return false;
  return pending.blocking.every((index) => {
    const mark = marks[index];
    return mark !== undefined && mark.start <= pending.start && pending.end <= mark.end;
  });
}

/** The refusal naming the marks in the way; null when nothing is refused. */
function refusalOf(
  pending: Pending | null,
  marks: readonly Mark[],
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

/** The sequence preview's trial state: marks that never overlap. */
function useSequenceMarks(
  items: readonly SourceItem[],
  snap: string,
  locale: string,
  initial: readonly Mark[],
) {
  const [marks, setMarks] = useState<Mark[]>([...initial]);
  const [pending, setPending] = useState<Pending | null>(null);
  const onSelect = (range: SpanRange) => {
    const snapped = snapSelection(textOf(items, range.segment), range, snap, locale);
    setPending({ ...snapped, blocking: blockingSpans(marks, snapped) });
  };
  const onType = (label: string) => {
    if (pending === null || pending.blocking.length > 0) return;
    setMarks([
      ...marks,
      { segment: pending.segment, start: pending.start, end: pending.end, label },
    ]);
    setPending(null);
  };
  const onDelete = (index: number) => {
    setMarks(marks.filter((_, i) => i !== index));
    setPending(null);
  };
  return { marks, pending, onSelect, onType, onDelete };
}

/**
 * The sequence tagging preview (ui-design §八種預覽互動「序列標註」): drag over
 * the unsplit text, then press a type. A selection that crosses a mark or
 * sits inside one is refused on the spot: it is drawn in the error colours
 * (an inside one outlines the mark instead) and a row names the marks in the
 * way; pressing a type then keeps the selection and adds nothing (S165).
 * Touching a mark is fine (S163). Word snapping applies when the drag ends.
 * An item pair has two texts, each with its own marks: only a mark of the same
 * text can be in the way. A text too large to bring back is not selectable.
 * The prefilled spans are the starting marks; a legal one past the shown cut
 * is only listed, and the rejected ones are listed under the text (S162).
 */
export function SequenceTaggingPreview(props: OutputPreviewProps) {
  const { t } = useTranslation("taskNew");
  const { t: tc } = useTranslation("answerControls");
  const labels = labelsOf(props.type.settings[spanFieldKeys(props).labels]);
  const items = sourceItems(props, t("labelConfig.preview.sequenceSample"), t);
  const { marks, pending, onSelect, onType, onDelete } = useSequenceMarks(
    items,
    snapUnitOf(props),
    props.locale,
    prefilledSpans(props.prefill?.value),
  );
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
        <h5
          data-testid="sequence-source-text-label"
          className="text-(length:--text-caption) leading-(--leading-body-zh) font-bold text-foreground"
        >
          {tc("text")}
        </h5>
        <SpanSources
          omitted={<OmittedSource />}
          items={items}
          marks={textMarks}
          highlight={highlight}
          onSelect={onSelect}
          testId="sequence-source-text"
        />
      </div>
      <SpanRejection message={refusalOf(pending, marks, items, tc)} />
      <PrefillErrorList
        rejected={props.prefill?.rejected ?? []}
        itemNames={items.map((item) => item.name)}
      />
      <TypeChips
        title={tc("labelTypes")}
        labels={labels}
        pressed={() => false}
        onPress={onType}
        testId="sequence-label-option"
      />
      <MarkedSpanList
        title={tc("markedSpans")}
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
