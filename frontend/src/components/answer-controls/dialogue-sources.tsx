import {
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { DialogueThread } from "@/components/sample-content/dialogue-thread";

import { SelectionTray } from "./selection-tray";
import { type SourceItem, textOf, threadTurns } from "./source-text";
import type { SpanRange } from "./span-rules";
import type { SourceHighlight, SourceMark } from "./span-sources";
import { textLength } from "./text-positions";
import { NO_TURN_DRAWINGS, turnDrawings } from "./turn-marks";
import { placeIn, turnSelectionIn } from "./turn-selection";
import { useDrawTurn } from "./use-draw-turn";
import { useClicks } from "./use-mouse-selection";
import { useTouchSettle } from "./use-touch-settle";
import { useTurnStop } from "./use-turn-stop";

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
  /** The selection a finger made is gone: the next one is a new one. */
  onSelectionEnd?: () => void;
  /** A finger's selection counts once it rests for 0.8 seconds; else only a released drag counts. */
  touchSettle?: boolean;
  /** Makes the dialogue one tab stop the keyboard selects in, and says how; absent, only a drag selects. */
  keyboardSelect?: string;
  /** Only to be read: a selection is the browser's own and counts for nothing. */
  readOnly?: boolean;
  /** What the page says. */
  words: DialogueWords;
  /** Why the control refused the last selection; the dialogue's own reason comes before it. */
  rejection?: ReactNode;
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

/** Why the dialogue itself does not take a selection. */
type TurnRefusal = "crossTurn" | "ambiguous";

/**
 * Selecting in the turns with the mouse and the finger. A selection that leaves
 * its turn, or has no place that can be told, is refused here, before the
 * control hears of it.
 */
function useTurnSelecting(props: DialogueSourcesProps, root: RefObject<HTMLDivElement | null>) {
  const { items, onSelect, readOnly = false, touchSettle = false } = props;
  const [refusal, setRefusal] = useState<TurnRefusal | null>(null);
  const [clearRefusal] = useState(() => () => {
    setRefusal(null);
  });
  usePressInControl(root, clearRefusal);
  const take = (range: SpanRange, again = false) => {
    setRefusal(null);
    if (again) onSelect(range, true);
    else onSelect(range);
  };
  const refuse = (why: TurnRefusal) => {
    setRefusal(why);
    window.getSelection()?.removeAllRanges();
    return null;
  };
  /** The place of what is selected now; without one it is refused. */
  const placeSelected = (container: HTMLElement): SpanRange | null => {
    const selected = turnSelectionIn(container);
    if (selected === null) return null;
    if (selected === "crossing") return refuse("crossTurn");
    const { segment } = selected;
    const place = placeIn(textOf(items, segment), selected);
    return place === null ? refuse("ambiguous") : { segment, ...place };
  };
  const held = useTouchSettle({
    enabled: touchSettle && !readOnly,
    root,
    read: turnSelectionIn,
    onSelect: (_, again) => {
      const place = root.current === null ? null : placeSelected(root.current);
      if (place !== null) take(place, again);
    },
    onCross: () => {
      setRefusal("crossTurn");
    },
    onEnd: () => {
      props.onSelectionEnd?.();
    },
  });
  const clicked = useClicks<SpanRange>(take);
  const onMouseUp = ({ detail, target, currentTarget }: MouseEvent<HTMLElement>) => {
    clicked(detail, {
      whole: () => {
        const text = target instanceof Element ? target.closest("[data-span-text]") : null;
        if (!(text instanceof HTMLElement)) return null;
        window.getSelection()?.removeAllRanges();
        const segment = Number(text.dataset.segment);
        return { segment, start: 0, end: textLength(textOf(items, segment)) };
      },
      dragged: () => {
        const place = placeSelected(currentTarget);
        if (place !== null) window.getSelection()?.removeAllRanges();
        return place;
      },
    });
  };
  return { refusal, take, held, onMouseUp: readOnly ? undefined : onMouseUp };
}

/**
 * The turns of a dialogue as the texts a control marks up (dialogue-answering
 * ui-design §圈選, §很長的對話): each is a text of its own, and only the turns
 * whose marks or selection change are drawn again. For the keyboard they are
 * one tab stop.
 */
export function DialogueSources(props: DialogueSourcesProps) {
  const { items, readOnly = false, words } = props;
  const root = useRef<HTMLDivElement>(null);
  const helpId = useId();
  const help = readOnly ? undefined : props.keyboardSelect;
  const { refusal, take, held, onMouseUp } = useTurnSelecting(props, root);
  const { stop, usesKeys, leave, focus } = useTurnStop(items, help !== undefined);
  const drawText = useDrawTurn({ leave, focus, take }, help === undefined ? undefined : helpId);

  const [drawings, setDrawings] = useState(NO_TURN_DRAWINGS);
  const highlight = readOnly ? null : props.highlight;
  // New nodes would take away the selection a finger made.
  const next = held ? drawings : turnDrawings({ marks: props.marks, highlight, stop }, drawings);
  if (next !== drawings) setDrawings(next);

  return (
    // The cursor comes into sight above the sentence that lies over the dialogue.
    <div ref={root} onMouseUp={onMouseUp} className="min-w-0 [&_[data-side]]:scroll-mb-16">
      <DialogueThread
        look="full"
        turns={threadTurns(items)}
        empty={words.empty}
        drawText={drawText}
        drawings={drawings}
      >
        {readOnly || items.length === 0 ? null : (
          <SelectionTray
            refusal={refusal === null ? null : words[refusal]}
            help={help === undefined ? undefined : { id: helpId, text: help, isUsed: usesKeys }}
          >
            {props.rejection}
          </SelectionTray>
        )}
      </DialogueThread>
    </div>
  );
}
