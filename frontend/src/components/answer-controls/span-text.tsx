import { useId, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { offsetIn, SPAN_TEXT } from "./finger-selection";
import { SpanPieces, type TextHighlight, type TextMark } from "./span-pieces";
import type { TextRange } from "./span-rules";
import { useSpanCursor } from "./use-span-cursor";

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
  /** The browser's own selection is still in it, so it is not drawn again until that ends. */
  held?: boolean;
  /** Its name for a screen reader, where it can be selected with the keyboard. */
  label?: string;
  /** Makes it a tab stop the keyboard selects in, and says how; absent, only a drag selects. */
  keyboardSelect?: string;
}

/**
 * The selectable source text (ui-design §八種預覽互動; §元件與 design token
 * 「已標記的範圍」「被拒絕的圈選」): marks in their type's colour (20% fill, 2px
 * underline and text in the colour), the pending selection in the primary
 * 30% tint, a refused one in the error colours. The block itself is a subtle
 * fill without a border in every preview, as in the prototype. Releasing a drag reports the
 * selected half-open range in characters.
 */
export function SpanText(props: SpanTextProps) {
  const { text, marks, highlight, onSelect, segment, testId, held = false, keyboardSelect } = props;
  const ref = useRef<HTMLParagraphElement>(null);
  const help = useId();
  const keyboard = useSpanCursor({
    enabled: keyboardSelect !== undefined,
    text,
    element: ref,
    onSelect: (range) => {
      onSelect?.(range);
    },
  });
  const [wasHelped, setWasHelped] = useState(false);
  if (keyboard.cursor !== null && !wasHelped) setWasHelped(true);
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
    keyboard.drop();
    if (end > start) onSelect({ start, end });
  };

  const paragraph = (
    <p
      ref={ref}
      {...SPAN_TEXT}
      data-testid={testId}
      data-segment={segment ?? undefined}
      {...(keyboardSelect === undefined
        ? {}
        : {
            role: "textbox",
            "aria-readonly": true,
            "aria-multiline": true,
            "aria-label": props.label,
            "aria-describedby": help,
            tabIndex: 0,
          })}
      {...keyboard.handlers}
      onMouseUp={onMouseUp}
      className={cn(
        "rounded-(--radius-md) bg-surface-subtle px-3 py-2.5 text-(length:--text-caption) leading-loose whitespace-pre-wrap break-words text-foreground",
        keyboardSelect !== undefined &&
          "outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid",
      )}
    >
      <SpanPieces
        text={text}
        marks={marks}
        highlight={
          keyboard.selected === null ? highlight : { ...keyboard.selected, tone: "pending" }
        }
        held={held}
        cursor={keyboard.cursor}
      />
    </p>
  );
  if (keyboardSelect === undefined) return paragraph;
  return (
    <div className="flex min-w-0 flex-col gap-(--space-xs)">
      {paragraph}
      <p
        id={help}
        // It keeps its room: a line that goes when the text loses the focus would
        // move the types below it between the press and the release of the mouse.
        // Without a mouse it takes none until it was shown once.
        className={cn(
          "text-(length:--text-label) text-muted-foreground",
          keyboard.cursor === null && "invisible",
          !wasHelped && "pointer-coarse:hidden",
        )}
      >
        {keyboardSelect}
      </p>
    </div>
  );
}
