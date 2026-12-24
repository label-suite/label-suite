import { useRef } from "react";

import { SpanParagraph } from "./span-paragraph";
import type { SpanTextProps } from "./span-text";
import { type CursorAmong, useSpanCursor } from "./use-span-cursor";

/** Props of {@link TurnSpanText}. */
export interface TurnSpanTextProps
  extends
    Pick<SpanTextProps, "text" | "marks" | "highlight" | "testId" | "label">,
    Omit<CursorAmong, "entry">,
    Partial<Pick<CursorAmong, "entry">> {
  /** Which turn it is, from 0. */
  segment: number;
  /** The element that says how to select with the keyboard; absent, only a drag selects. */
  help?: string;
  /** Tab stops here; of all turns, it does at one. */
  isStop: boolean;
  /** Enter was pressed on a selection. The mouse and the finger are the dialogue's. */
  onSelect: NonNullable<SpanTextProps["onSelect"]>;
}

/**
 * The text of one turn of a dialogue (dialogue-answering ui-design §一則發言,
 * §用鍵盤): the same text as SpanText, on the dialogue's own ground. The
 * dialogue takes the mouse and the finger, since a drag may leave the turn, and
 * says in one place for all how to select.
 */
export function TurnSpanText(props: TurnSpanTextProps) {
  const { text, segment, help, isStop, entry = null, onLeave, onFocus, onSelect } = props;
  const ref = useRef<HTMLParagraphElement>(null);
  const keyboard = useSpanCursor({
    enabled: help !== undefined,
    text,
    element: ref,
    onSelect,
    among: { entry, onLeave, onFocus },
  });
  return (
    <SpanParagraph
      element={ref}
      text={text}
      marks={props.marks}
      highlight={props.highlight}
      held={false}
      keyboard={keyboard}
      textBox={help === undefined ? undefined : { label: props.label, help, isStop }}
      segment={segment}
      testId={props.testId}
      onMouseUp={() => {
        if (window.getSelection()?.isCollapsed === false) keyboard.drop();
      }}
      className="[overflow-wrap:anywhere] whitespace-pre-wrap focus-visible:rounded-(--radius-sm)"
    />
  );
}
