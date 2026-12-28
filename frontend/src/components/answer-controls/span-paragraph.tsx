import type { ComponentProps, RefObject } from "react";

import { cn } from "@/lib/utils";

import { SPAN_TEXT } from "./finger-selection";
import { SpanPieces, type SpanPiecesProps } from "./span-pieces";
import type { useSpanCursor } from "./use-span-cursor";

/** What makes a text a read-only text box, for the keyboard and a screen reader to go through it. */
export interface TextBox {
  /** Its name. */
  label: string | undefined;
  /** The id of the element that says how to select in it. */
  help: string;
  /** Tab stops at it. */
  isStop: boolean;
}

/** Props of {@link SpanParagraph}. */
export interface SpanParagraphProps
  extends
    Omit<SpanPiecesProps, "cursor">,
    Required<Pick<ComponentProps<"p">, "onMouseUp" | "className">> {
  /** The element. */
  element: RefObject<HTMLParagraphElement | null>;
  /** The cursor of its keyboard. */
  keyboard: ReturnType<typeof useSpanCursor>;
  /** Absent, the keyboard cannot select in it. */
  textBox?: TextBox;
  /** Which text it is, for the tests and a drag over several; never shown. */
  segment?: number | null;
  /** The text's data-testid. */
  testId?: string;
}

/** A text to select in, with its marks: alone, one of an item pair's, or a turn of a dialogue. */
export function SpanParagraph(props: SpanParagraphProps) {
  const { element, text, marks, highlight, held, keyboard, textBox } = props;
  return (
    <p
      ref={element}
      {...SPAN_TEXT}
      data-testid={props.testId}
      data-segment={props.segment ?? undefined}
      {...(textBox === undefined
        ? {}
        : {
            role: "textbox",
            "aria-readonly": true,
            "aria-multiline": true,
            "aria-label": textBox.label,
            "aria-describedby": textBox.help,
            tabIndex: textBox.isStop ? 0 : -1,
          })}
      {...keyboard.handlers}
      onMouseUp={props.onMouseUp}
      className={cn(
        props.className,
        textBox !== undefined &&
          "outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid",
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
}
