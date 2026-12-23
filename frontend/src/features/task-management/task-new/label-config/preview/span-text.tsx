import { useRef } from "react";

import { cssVar } from "@/components/answer-controls/css-vars";
import type { TextRange } from "@/components/answer-controls/span-rules";
import { positionToIndex, textLength } from "@/components/answer-controls/text-positions";
import { cn } from "@/lib/utils";

/** One marked range, painted in its type's colour. */
export interface TextMark extends TextRange {
  /** The colour to paint (a palette variable or a stored colour). */
  color: string;
  /** Draw a dashed outline: this mark blocked the current selection. */
  outlined?: boolean;
  /** The type's name, for the title. */
  label?: string;
}

/** The current selection drawn over the text. */
export interface TextHighlight extends TextRange {
  /** `pending` waits for a type; `error` was refused (M4, `--color-error*`). */
  tone: "pending" | "error";
}

/** Props of {@link SpanText}. */
export interface SpanTextProps {
  /** The text, never split into words. */
  text: string;
  /** The marks, painted under the highlight. */
  marks: readonly TextMark[];
  /** The selection to show, if any. */
  highlight: TextHighlight | null;
  /** A drag ended on a non-empty range of the text; absent for a read-only text. */
  onSelect?: (range: TextRange) => void;
  /** Which text of an item pair this is, for the tests and the drag across texts; never shown. */
  segment?: number | null;
  /** The text's data-testid. */
  testId?: string;
}

/** The position in characters of a DOM point inside `container`. */
function offsetIn(container: HTMLElement, node: Node, offset: number): number {
  const before = document.createRange();
  before.selectNodeContents(container);
  before.setEnd(node, offset);
  return textLength(before.toString());
}

/** `range` as string indexes of `text`, to cut it at. */
function toIndexes(text: string, { start, end }: TextRange): TextRange {
  return { start: positionToIndex(text, start), end: positionToIndex(text, end) };
}

/** Every string index where one of `ranges` starts or ends. */
function cuts(length: number, ranges: readonly TextRange[]): number[] {
  const points = new Set([0, length, ...ranges.flatMap(({ start, end }) => [start, end])]);
  return [...points].sort((a, b) => a - b);
}

function within(range: TextRange | null, start: number): boolean {
  return range !== null && range.start <= start && start < range.end;
}

/**
 * The selectable source text (ui-design §八種預覽互動; §元件與 design token
 * 「已標記的範圍」「被拒絕的圈選」): marks in their type's colour (20% fill, 2px
 * underline and text in the colour), the pending selection in the primary
 * 30% tint, a refused one in the error colours. The block itself is a subtle
 * fill without a border in every preview, as in the prototype. Releasing a drag reports the
 * selected half-open range in characters.
 */
export function SpanText({ text, marks, highlight, onSelect, segment, testId }: SpanTextProps) {
  const ref = useRef<HTMLParagraphElement>(null);
  // Cut by string index; the marks themselves, and what a drag reports, stay in characters.
  const drawn = marks.map((mark) => ({ mark, at: toIndexes(text, mark) }));
  const highlighted = highlight === null ? null : toIndexes(text, highlight);
  const points = cuts(text.length, [
    ...drawn.map(({ at }) => at),
    ...(highlighted === null ? [] : [highlighted]),
  ]);

  const onMouseUp = () => {
    const container = ref.current;
    const selection = window.getSelection();
    if (onSelect === undefined || container === null || selection === null) return;
    if (selection.rangeCount === 0 || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    if (!container.contains(range.startContainer) || !container.contains(range.endContainer))
      return;
    const start = offsetIn(container, range.startContainer, range.startOffset);
    const end = offsetIn(container, range.endContainer, range.endOffset);
    selection.removeAllRanges();
    if (end > start) onSelect({ start, end });
  };

  return (
    <p
      ref={ref}
      data-testid={testId}
      data-segment={segment ?? undefined}
      onMouseUp={onMouseUp}
      className="rounded-(--radius-md) bg-surface-subtle px-3 py-2.5 text-(length:--text-caption) leading-loose whitespace-pre-wrap break-words text-foreground"
    >
      {points.slice(0, -1).map((start, index) => {
        const end = points[index + 1] ?? start;
        const piece = text.slice(start, end);
        const mark = [...drawn].reverse().find(({ at }) => within(at, start))?.mark;
        const lit = within(highlighted, start) ? highlight : null;
        if (lit !== null) {
          return (
            <span
              key={start}
              data-testid={
                lit.tone === "error" ? "sequence-span-selection-error" : "sequence-span-pending"
              }
              className={cn(
                "rounded-sm",
                lit.tone === "error"
                  ? "border-b-2 border-error bg-error-bg text-error"
                  : "bg-ring/30",
              )}
            >
              {piece}
            </span>
          );
        }
        if (mark === undefined) return <span key={start}>{piece}</span>;
        return (
          <span
            key={start}
            data-testid="sequence-span"
            data-start={mark.start}
            data-end={mark.end}
            data-label={mark.label}
            data-overlap-blocked={mark.outlined === true ? "true" : undefined}
            title={mark.label}
            style={cssVar("--span-color", mark.color)}
            className={cn(
              "rounded-sm border-b-2 border-(--span-color) bg-(--span-color)/20 font-medium text-(--span-color)",
              mark.outlined === true && "outline-2 outline-offset-2 outline-error outline-dashed",
            )}
          >
            {piece}
          </span>
        );
      })}
    </p>
  );
}
