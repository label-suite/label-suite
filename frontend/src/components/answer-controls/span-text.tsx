import { useRef } from "react";

import { cssVar } from "./css-vars";
import type { TextRange } from "./span-rules";
import { indexesOf, textLength } from "./text-positions";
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

/** A mark with where it is in the string. */
interface PlacedMark {
  /** The mark. */
  mark: TextMark;
  /** Its string indexes. */
  at: TextRange;
}

/** A stretch of the text that is drawn alike. */
interface Piece {
  /** Its first string index. */
  start: number;
  /** One past its last. */
  end: number;
  /** The mark on top of it, the last given; null for none. */
  mark: TextMark | null;
}

/** The text cut wherever a mark or one of `edges` starts or ends, in one pass over the marks. */
function piecesOf(length: number, marks: readonly PlacedMark[], edges: readonly number[]): Piece[] {
  const drawn = marks.map((placed, order) => ({ ...placed, order }));
  const starting = drawn
    .filter(({ at }) => at.start < at.end)
    .sort((a, b) => a.at.start - b.at.start);
  const points = [
    ...new Set([0, length, ...edges, ...drawn.flatMap(({ at }) => [at.start, at.end])]),
  ];
  points.sort((a, b) => a - b);
  let next = 0;
  let open: typeof drawn = [];
  return points.slice(0, -1).map((start, index) => {
    open = open.filter(({ at }) => at.end > start);
    for (let mark = starting[next]; mark !== undefined && mark.at.start <= start;) {
      open.push(mark);
      next += 1;
      mark = starting[next];
    }
    const top = open.reduce<(typeof drawn)[number] | null>(
      (last, each) => (last === null || each.order > last.order ? each : last),
      null,
    );
    return { start, end: points[index + 1] ?? start, mark: top?.mark ?? null };
  });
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
  const ranges = highlight === null ? marks : [...marks, highlight];
  const indexOf = indexesOf(
    text,
    ranges.flatMap(({ start, end }) => [start, end]),
  );
  const toIndexes = ({ start, end }: TextRange) => ({ start: indexOf(start), end: indexOf(end) });
  const lit = highlight === null ? null : toIndexes(highlight);
  const pieces = piecesOf(
    text.length,
    marks.map((mark) => ({ mark, at: toIndexes(mark) })),
    lit === null ? [] : [lit.start, lit.end],
  );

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
      {pieces.map(({ start, end, mark }) => {
        const piece = text.slice(start, end);
        if (highlight !== null && lit !== null && lit.start <= start && start < lit.end) {
          return (
            <span
              key={start}
              data-testid={
                highlight.tone === "error"
                  ? "sequence-span-selection-error"
                  : "sequence-span-pending"
              }
              className={cn(
                "rounded-sm",
                highlight.tone === "error"
                  ? "border-b-2 border-error bg-error-bg text-error"
                  : "bg-ring/30",
              )}
            >
              {piece}
            </span>
          );
        }
        if (mark === null) return <span key={start}>{piece}</span>;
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
