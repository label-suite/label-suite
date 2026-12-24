import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { DialogueThread, type TurnText } from "@/components/sample-content/dialogue-thread";

import { SelectionTray } from "./selection-tray";
import { type SourceItem, textOf, threadTurns } from "./source-text";
import type { SpanRange } from "./span-rules";
import type { SourceHighlight, SourceMark } from "./span-sources";
import { SpanText } from "./span-text";
import { textLength } from "./text-positions";
import { NO_TURN_DRAWINGS, type TurnDrawing, turnDrawings } from "./turn-marks";
import { placeIn, turnSelectionIn } from "./turn-selection";
import { useClicks } from "./use-mouse-selection";

/** What a page says in a dialogue. */
export interface DialogueWords {
  /** In the place of a text there is none of, and of a dialogue without any. */
  empty: string;
  /** Refuses a selection that leaves its turn. */
  crossTurn: string;
  /** Refuses a selection whose place in the turn cannot be told. */
  ambiguous: string;
}

/** Props of {@link DialogueSources}. */
export interface DialogueSourcesProps {
  /** The turns in order, each as one text; none when no turn has a text. */
  items: readonly SourceItem[];
  /** The marks of every turn. */
  marks: readonly SourceMark[];
  /** The selection to show, in its own turn. */
  highlight: SourceHighlight | null;
  /** A selection inside one turn; `again` when it takes the place of the last one. */
  onSelect: (range: SpanRange, again?: boolean) => void;
  /** Only to be read: a selection is the browser's own and counts for nothing. */
  readOnly?: boolean;
  /** What the page says. */
  words: DialogueWords;
  /** Why the control refused the last selection; the dialogue's own reason comes before it. */
  rejection?: ReactNode;
}

/** Draws the text of a turn. It is one function for all, so that a turn is not drawn for a new one. */
function drawText({ index, text }: TurnText, drawing?: TurnDrawing): ReactNode {
  return (
    <SpanText
      inDialogue
      testId="dialogue-text"
      segment={index}
      text={text}
      marks={drawing?.marks ?? []}
      highlight={drawing?.highlight ?? null}
    />
  );
}

/**
 * Drops the dialogue's own refusal once a type or a step is pressed, which is
 * told about by the control.
 */
function usePressInControl(root: RefObject<HTMLElement | null>, onPress: () => void) {
  useEffect(() => {
    const control = root.current?.closest("[data-span-control]") ?? null;
    if (control === null) return;
    const pressed = ({ target }: Event) => {
      if (target instanceof Element && target.closest("[data-takes-selection]") !== null) onPress();
    };
    control.addEventListener("click", pressed);
    return () => {
      control.removeEventListener("click", pressed);
    };
  }, [root, onPress]);
}

/**
 * The turns of a dialogue as the texts a control marks up (dialogue-answering
 * ui-design §圈選, §很長的對話): each is a text of its own, and only the turns
 * whose marks or selection change are drawn again. A selection that leaves its
 * turn is refused here, before any control hears of it.
 */
export function DialogueSources(props: DialogueSourcesProps) {
  const { items, marks, onSelect, readOnly = false, words } = props;
  const root = useRef<HTMLDivElement>(null);
  const [refusal, setRefusal] = useState<"crossTurn" | "ambiguous" | null>(null);
  const [drawings, setDrawings] = useState(NO_TURN_DRAWINGS);
  const next = turnDrawings({ marks, highlight: readOnly ? null : props.highlight }, drawings);
  if (next !== drawings) setDrawings(next);
  const [clearRefusal] = useState(() => () => {
    setRefusal(null);
  });
  usePressInControl(root, clearRefusal);

  const clicked = useClicks<SpanRange>((range, again) => {
    setRefusal(null);
    if (again === true) onSelect(range, true);
    else onSelect(range);
  });
  const dragged = (container: HTMLElement): SpanRange | null => {
    const selected = turnSelectionIn(container);
    if (selected === null) return null;
    window.getSelection()?.removeAllRanges();
    const place =
      selected === "crossing" ? null : placeIn(textOf(items, selected.segment), selected);
    if (selected === "crossing" || place === null) {
      setRefusal(selected === "crossing" ? "crossTurn" : "ambiguous");
      return null;
    }
    return { segment: selected.segment, ...place };
  };
  const onMouseUp = ({ detail, target, currentTarget }: MouseEvent<HTMLElement>) => {
    clicked(detail, {
      whole: () => {
        const text = target instanceof Element ? target.closest("[data-span-text]") : null;
        if (!(text instanceof HTMLElement)) return null;
        window.getSelection()?.removeAllRanges();
        const segment = Number(text.dataset.segment);
        return { segment, start: 0, end: textLength(textOf(items, segment)) };
      },
      dragged: () => dragged(currentTarget),
    });
  };

  return (
    <div ref={root} onMouseUp={readOnly ? undefined : onMouseUp}>
      <DialogueThread
        look="full"
        turns={threadTurns(items)}
        empty={words.empty}
        drawText={drawText}
        drawings={drawings}
      >
        {readOnly || items.length === 0 ? null : (
          <SelectionTray refusal={refusal === null ? null : words[refusal]}>
            {props.rejection}
          </SelectionTray>
        )}
      </DialogueThread>
    </div>
  );
}
