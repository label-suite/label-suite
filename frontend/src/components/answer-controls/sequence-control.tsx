import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { Announce } from "./announcement";
import { ControlHeading, type ControlHeadingLevel } from "./control-heading";
import type { DialogueWords } from "./dialogue-sources";
import { listedSpans } from "./listed-spans";
import { MarkedSpanList } from "./marked-span-list";
import { drawnMarks, type OverlapMessage } from "./overlap-refusal";
import { rejectionOf } from "./rejection-of";
import { SelectionNotes } from "./selection-notes";
import type { SourceItem } from "./source-text";
import { isPlaced, type LabelledSpan, type ListedSpan } from "./span-rules";
import { SpanSources } from "./span-sources";
import { TypeChips } from "./type-chips";
import { useSequenceMarks } from "./use-sequence-marks";
import { SPAN_CONTROL } from "./finger-selection";

/** Props of {@link SequenceControl}. */
export interface SequenceControlProps<Mark extends ListedSpan = LabelledSpan> {
  /** The texts to mark, in segment order. */
  items: readonly SourceItem[];
  /** The types with their stored colours. */
  labels: readonly { name: string; color: string | null }[];
  /** The marks, in the order added; they never overlap. */
  marks: readonly Mark[];
  /** The marks changed: one added or deleted. */
  onChange: (marks: (NoInfer<Mark> | LabelledSpan)[]) => void;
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
  /** The page's own sentence for a selection that crosses marks. */
  overlapMessage?: OverlapMessage;
  /** Said under the text where the browser cannot find words; absent for nothing. */
  snapNotice?: string;
  /** A finger's selection counts once it rests for 0.8 seconds; else only a released drag counts. */
  touchSettle?: boolean;
  /** Makes each text a tab stop the keyboard selects in, and says how; absent, only a drag selects. */
  keyboardSelect?: string;
  /** Hears what was selected, marked and deleted, and keeps the focus near a deleted row. */
  onAnnounce?: Announce;
  /** Only to be looked at: it can be read and selected, and nothing can be changed. */
  readOnly?: boolean;
  /** The texts are the turns of a dialogue, and what the page says in it. */
  dialogue?: DialogueWords;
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
export function SequenceControl<Mark extends ListedSpan>(props: SequenceControlProps<Mark>) {
  const { items, labels, marks, omitted, notes, headingLevel = 5, readOnly = false } = props;
  const { t } = useTranslation("answerControls");
  const marking = useSequenceMarks(props);
  const { pending, refusal } = marking;
  const drawn = drawnMarks(marks.filter(isPlaced), labels, pending, readOnly ? null : refusal);

  return (
    <div {...SPAN_CONTROL} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <ControlHeading level={headingLevel} testId="sequence-source-text-label">
          {t("text")}
        </ControlHeading>
        <SpanSources
          touchSettle={props.touchSettle}
          keyboardSelect={props.keyboardSelect}
          onSelectionEnd={marking.onSelectionEnd}
          omitted={omitted}
          items={items}
          marks={drawn.marks}
          highlight={drawn.highlight}
          onSelect={marking.onSelect}
          readOnly={readOnly}
          testId="sequence-source-text"
          dialogue={props.dialogue}
          rejection={rejectionOf({ ...props, refusal })}
        />
      </div>
      <SelectionNotes {...props} refusal={refusal} />
      {notes}
      {readOnly ? null : (
        <TypeChips
          headingLevel={headingLevel}
          title={t("labelTypes")}
          labels={labels}
          pressed={() => false}
          onPress={marking.onType}
          testId="sequence-label-option"
        />
      )}
      <MarkedSpanList
        headingLevel={headingLevel}
        title={t("markedSpans")}
        spans={listedSpans(items, labels, marks)}
        onDelete={readOnly ? undefined : marking.onDelete}
        keepsFocus={props.onAnnounce !== undefined}
      />
    </div>
  );
}
