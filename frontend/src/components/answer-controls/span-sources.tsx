import type { ReactNode } from "react";

import type { SourceItem } from "./source-text";
import type { SpanRange } from "./span-rules";
import { SegmentBlock } from "@/components/sample-content/segment-block";

import { SpanText, type TextHighlight, type TextMark } from "./span-text";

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
  /** A drag ended on a non-empty range inside one text. */
  onSelect: (range: SpanRange) => void;
  /** What stands in the place of a text that could not be brought back, in the page's words. */
  omitted?: ReactNode;
  /** Each selectable text's data-testid. */
  testId?: string;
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

/**
 * The texts a span preview marks up (ui-design §兩塊原文, §圈選; design D4):
 * one block for a single item, two named blocks one above the other for an
 * item pair. A mark and the highlight are drawn in the text they are in, and
 * a drag reports the text it was made in with offsets from that text's start.
 * A drag that leaves its text adds nothing, says nothing and leaves no
 * selection behind.
 */
export function SpanSources({
  items,
  marks,
  highlight,
  onSelect,
  omitted = null,
  testId,
}: SpanSourcesProps) {
  const blocks = items.map(({ segment, name, source }) => (
    <SegmentBlock key={segment ?? 0} name={name}>
      {source.kind === "omitted" ? (
        omitted
      ) : (
        <SpanText
          text={source.text}
          segment={segment}
          marks={marks.filter((mark) => mark.segment === segment)}
          highlight={highlight?.segment === segment ? highlight : null}
          onSelect={(range) => {
            onSelect({ ...range, segment });
          }}
          testId={testId}
        />
      )}
    </SegmentBlock>
  ));
  if (items.length < 2) return blocks;
  return (
    <div
      className="flex min-w-0 flex-col gap-(--space-sm)"
      onMouseUp={(event) => {
        dropCrossing(event.currentTarget);
      }}
    >
      {blocks}
    </div>
  );
}
