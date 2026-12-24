import { useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { DialogueSources, type DialogueWords } from "./dialogue-sources";
import type { SourceItem } from "./source-text";
import type { SpanRange } from "./span-rules";
import { SegmentBlock } from "@/components/sample-content/segment-block";

import type { TextHighlight, TextMark } from "./span-pieces";
import { SpanText } from "./span-text";
import { useTouchSettle } from "./use-touch-settle";

/** One mark, in the text it is in. */
export type SourceMark = TextMark & SpanRange;

/** The current selection, in the text it is in. */
export type SourceHighlight = TextHighlight & SpanRange;

/** Props of {@link SpanSources}. */
export interface SpanSourcesProps {
  /** The input texts in segment order (`sourceItems`). */
  items: readonly SourceItem[];
  /** The marks of every text; each is painted in its own. */
  marks: readonly SourceMark[];
  /** The selection to show, in its own text only. */
  highlight: SourceHighlight | null;
  /**
   * A drag ended on a non-empty range inside one text; `again` when a finger
   * adjusted the last one or a third click took the whole text, which the new
   * range replaces.
   */
  onSelect: (range: SpanRange, again?: boolean) => void;
  /** The selection a finger made is gone: the next one is a new one. */
  onSelectionEnd?: () => void;
  /** A finger's selection counts once it rests for 0.8 seconds; else only a released drag counts. */
  touchSettle?: boolean;
  /** Makes each text a tab stop the keyboard selects in, and says how; absent, only a drag selects. */
  keyboardSelect?: string;
  /** What stands in the place of a text that could not be brought back, in the page's words. */
  omitted?: ReactNode;
  /** Only to be read: a selection is the browser's own and counts for nothing. */
  readOnly?: boolean;
  /** Each selectable text's data-testid. */
  testId?: string;
  /** The texts are the turns of a dialogue, and what the page says in it. */
  dialogue?: DialogueWords;
  /** In a dialogue, the control writes what is selected itself. */
  saysSelection?: boolean;
  /** In a dialogue, why the control refused the last selection; elsewhere it stands under the texts. */
  rejection?: ReactNode;
}

/**
 * Drops the browser's selection when it still touches one of the texts: a
 * drag released inside its own text was already taken and cleared by
 * `SpanText`, so what is left crossed into another text or onto a name.
 */
function dropCrossing(container: HTMLElement): void {
  const selection = window.getSelection();
  if (selection === null || selection.rangeCount === 0 || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  const texts = Array.from(container.querySelectorAll("[data-segment]"));
  if (texts.some((text) => range.intersectsNode(text))) selection.removeAllRanges();
}

/** The texts a span control marks up: the turns of a dialogue, or one or two blocks of text. */
export function SpanSources(props: SpanSourcesProps) {
  const { dialogue } = props;
  if (dialogue === undefined) return <TextSources {...props} />;
  return <DialogueSources {...props} words={dialogue} />;
}

/**
 * The texts a span preview marks up (ui-design §兩塊原文, §圈選; design D4):
 * one block for a single item, two named blocks one above the other for an
 * item pair. A mark and the highlight are drawn in the text they are in, and
 * a drag reports the text it was made in with offsets from that text's start.
 * A drag that leaves its text adds nothing, says nothing and leaves no
 * selection behind.
 */
function TextSources({
  items,
  marks,
  highlight,
  onSelect,
  onSelectionEnd,
  touchSettle = false,
  keyboardSelect,
  omitted = null,
  readOnly = false,
  testId,
}: SpanSourcesProps) {
  const { t } = useTranslation("answerControls");
  const root = useRef<HTMLDivElement>(null);
  const held = useTouchSettle({
    enabled: touchSettle && !readOnly,
    root,
    onSelect,
    onEnd: () => {
      onSelectionEnd?.();
    },
  });
  const blocks = items.map(({ segment, name, source }) => (
    <SegmentBlock key={segment ?? 0} name={name}>
      {source.kind === "omitted" ? (
        omitted
      ) : (
        <SpanText
          text={source.text}
          segment={segment}
          marks={marks.filter((mark) => mark.segment === segment)}
          highlight={!readOnly && highlight?.segment === segment ? highlight : null}
          onSelect={
            readOnly
              ? undefined
              : (range, again) => {
                  const placed = { ...range, segment };
                  if (again === true) onSelect(placed, true);
                  else onSelect(placed);
                }
          }
          testId={testId}
          held={held}
          keyboardSelect={readOnly ? undefined : keyboardSelect}
          label={name === null ? t("text") : `${t("text")} ${name}`}
        />
      )}
    </SegmentBlock>
  ));
  if (items.length < 2) return touchSettle ? <div ref={root}>{blocks}</div> : blocks;
  return (
    <div
      ref={root}
      className="flex min-w-0 flex-col gap-(--space-sm)"
      onMouseUp={(event) => {
        if (!readOnly) dropCrossing(event.currentTarget);
      }}
    >
      {blocks}
    </div>
  );
}
