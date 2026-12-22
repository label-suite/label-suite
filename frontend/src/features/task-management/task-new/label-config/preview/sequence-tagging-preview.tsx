import { useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { snapSelection } from "../snap-selection";
import { blockingSpans, type SpanRange } from "../span-rules";
import { MarkedSpanList } from "./marked-span-list";
import type { OutputPreviewProps } from "./output-preview-props";
import { PrefillErrorList } from "./prefill-error-list";
import { prefilledSpans } from "./prefill-values";
import { colorFor, labelsOf, snapUnitOf, sourceText, spanFieldKeys } from "./preview-source";
import { OmittedSource, TypeChips } from "./span-parts";
import { SpanRejection } from "./span-rejection";
import { SpanText, type TextHighlight, type TextMark } from "./span-text";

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
  text: string,
  t: TFunction<"taskNew">,
): string | null {
  if (pending === null || pending.blocking.length === 0) return null;
  const list = pending.blocking.flatMap((index) => {
    const mark = marks[index];
    if (mark === undefined) return [];
    return [
      t("labelConfig.preview.overlapItem", {
        label: mark.label,
        text: text.slice(mark.start, mark.end),
      }),
    ];
  });
  return t("labelConfig.preview.overlap", { list: list.join("、") });
}

/** The sequence preview's trial state: marks that never overlap. */
function useSequenceMarks(text: string, snap: string, locale: string, initial: readonly Mark[]) {
  const [marks, setMarks] = useState<Mark[]>([...initial]);
  const [pending, setPending] = useState<Pending | null>(null);
  const onSelect = (range: SpanRange) => {
    const snapped = snapSelection(text, range, snap, locale);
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
 * When the text was too large to bring back, no selectable text is drawn.
 * The prefilled spans are the starting marks; a legal one past the shown cut
 * is only listed, and the rejected ones are listed under the text (S162).
 */
export function SequenceTaggingPreview(props: OutputPreviewProps) {
  const { t } = useTranslation("taskNew");
  const labels = labelsOf(props.type.settings[spanFieldKeys(props).labels]);
  const source = sourceText(props.record, t("labelConfig.preview.sequenceSample"));
  const text = source.kind === "text" ? source.text : "";
  const { marks, pending, onSelect, onType, onDelete } = useSequenceMarks(
    text,
    snapUnitOf(props),
    props.locale,
    prefilledSpans(props.prefill?.value),
  );
  const inside = isInside(pending, marks);
  const textMarks: TextMark[] = marks.map((mark, index) => ({
    ...mark,
    color: colorFor(labels, mark.label),
    outlined: inside && pending !== null && pending.blocking.includes(index),
  }));
  const highlight: TextHighlight | null =
    pending === null || inside
      ? null
      : { ...pending, tone: pending.blocking.length > 0 ? "error" : "pending" };

  return (
    <div className="flex flex-col gap-(--space-sm)">
      <h5
        data-testid="sequence-source-text-label"
        className="text-(length:--text-label) font-semibold text-muted-foreground"
      >
        {t("labelConfig.preview.text")}
      </h5>
      {source.kind === "omitted" ? (
        <OmittedSource />
      ) : (
        <SpanText
          text={text}
          marks={textMarks}
          highlight={highlight}
          onSelect={(range) => {
            onSelect({ ...range, segment: null });
          }}
          testId="sequence-source-text"
        />
      )}
      <SpanRejection message={refusalOf(pending, marks, text, t)} />
      <PrefillErrorList rejected={props.prefill?.rejected ?? []} />
      <TypeChips
        title={t("labelConfig.preview.labelTypes")}
        labels={labels}
        pressed={() => false}
        onPress={onType}
        testId="sequence-label-option"
      />
      <MarkedSpanList
        title={t("labelConfig.preview.markedSpans")}
        spans={marks.map((mark) => ({
          ...mark,
          text: text.slice(mark.start, mark.end),
          color: colorFor(labels, mark.label),
        }))}
        onDelete={onDelete}
      />
    </div>
  );
}
