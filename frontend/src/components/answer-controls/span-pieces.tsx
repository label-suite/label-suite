import { memo } from "react";

import { cn } from "@/lib/utils";

import { cssVar } from "./css-vars";
import type { TextRange } from "./span-rules";
import { besideOf, type Cursor } from "./text-lines";
import { indexesOf } from "./text-positions";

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

/** Props of {@link SpanPieces}. */
export interface SpanPiecesProps {
  /** The text. */
  text: string;
  /** The marks, painted under the highlight; the last is on top. */
  marks: readonly TextMark[];
  /** The selection to show, if any. */
  highlight: TextHighlight | null;
  /** The browser's own selection is still in it, so it is not drawn again until that ends. */
  held: boolean;
  /** The keyboard's cursor; null for none. */
  cursor: Cursor | null;
}

/** The character the cursor stands beside, and on which side of it. */
function cursorAt(text: string, cursor: Cursor | null) {
  if (cursor === null || text === "") return null;
  const start = besideOf(text, cursor);
  const end = start + String.fromCodePoint(text.codePointAt(start) ?? 0).length;
  return { start, end, side: start < cursor.index ? ("after" as const) : ("before" as const) };
}

/** The cursor: a 2px line on one side of a character, which takes no room in the text. */
function WithCursor({ side, children }: { side: "before" | "after"; children: string }) {
  return (
    <span
      data-testid="span-cursor"
      data-side={side}
      className={cn(
        "relative",
        side === "before"
          ? "before:absolute before:inset-y-0 before:-left-px before:w-0.5 before:bg-ring before:content-['']"
          : "after:absolute after:inset-y-0 after:-right-px after:w-0.5 after:bg-ring after:content-['']",
      )}
    >
      {children}
    </span>
  );
}

/**
 * The text itself. While it is `held` it keeps what it drew: new nodes would
 * take away the selection a finger made (design D9).
 */
export const SpanPieces = memo(
  function SpanPieces({ text, marks, highlight, cursor }: SpanPiecesProps) {
    // Cut by string index; the marks themselves, and what a drag reports, stay in characters.
    const ranges = highlight === null ? marks : [...marks, highlight];
    const indexOf = indexesOf(
      text,
      ranges.flatMap(({ start, end }) => [start, end]),
    );
    const toIndexes = ({ start, end }: TextRange) => ({ start: indexOf(start), end: indexOf(end) });
    const lit = highlight === null ? null : toIndexes(highlight);
    const beside = cursorAt(text, cursor);
    const pieces = piecesOf(
      text.length,
      marks.map((mark) => ({ mark, at: toIndexes(mark) })),
      [lit, beside].flatMap((edge) => (edge === null ? [] : [edge.start, edge.end])),
    );

    return (
      <>
        {pieces.map(({ start, end, mark }) => {
          const words = text.slice(start, end);
          const piece =
            beside?.start === start ? <WithCursor side={beside.side}>{words}</WithCursor> : words;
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
      </>
    );
  },
  (before, next) => next.held && before.text === next.text,
);
