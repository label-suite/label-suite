import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { TurnText } from "@/components/sample-content/dialogue-thread";

import type { SpanRange } from "./span-rules";
import type { TurnDrawing } from "./turn-marks";
import { TurnSpanText } from "./turn-span-text";
import type { useTurnStop } from "./use-turn-stop";

/** What the texts of the turns call when something happens in one of them. */
export interface TurnHandlers extends Pick<ReturnType<typeof useTurnStop>, "leave" | "focus"> {
  /** A selection inside one turn was taken with the keyboard. */
  take: (range: SpanRange) => void;
}

/**
 * Draws the text of one turn (dialogue-answering design D5). It stays the same
 * function while the dialogue is there, whatever its handlers are, so that no
 * turn is drawn again for new ones; it calls the latest.
 *
 * @param handlers What the texts call.
 * @param help The element that says how to select with the keyboard; absent, it cannot.
 */
export function useDrawTurn(handlers: TurnHandlers, help: string | undefined) {
  const { t } = useTranslation("answerControls");
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  const name = t("text");
  return useCallback(
    ({ index, text, speaker, number }: TurnText, drawing?: TurnDrawing): ReactNode => (
      <TurnSpanText
        testId="dialogue-text"
        segment={index}
        text={text}
        marks={drawing?.marks ?? []}
        highlight={drawing?.highlight ?? null}
        label={[name, speaker, `#${number}`].filter((part) => part !== null).join(" ")}
        help={help}
        isStop={drawing?.stop !== undefined}
        entry={drawing?.stop?.entry}
        onLeave={(entry) => latest.current.leave(index, entry)}
        onFocus={(by) => {
          latest.current.focus(index, by);
        }}
        onSelect={(range) => {
          latest.current.take({ segment: index, ...range });
        }}
      />
    ),
    [name, help],
  );
}
