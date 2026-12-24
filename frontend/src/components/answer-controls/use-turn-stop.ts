import { useState } from "react";

import { type SourceItem, textOf } from "./source-text";
import type { TurnStop } from "./turn-marks";
import type { CursorAmong, CursorEntry } from "./use-span-cursor";

/** The next turn above or below `turn` that has a text; null when there is none. */
function besideTurn(
  items: readonly SourceItem[],
  turn: number,
  { key }: CursorEntry,
): number | null {
  const step = key === "ArrowUp" ? -1 : 1;
  for (let at = turn + step; at >= 0 && at < items.length; at += step) {
    if (textOf(items, at) !== "") return at;
  }
  return null;
}

/**
 * The one turn of a dialogue that Tab stops at (dialogue-answering ui-design
 * §用鍵盤): the first with a text, then the last one that had the focus. Up and
 * down go on to the turn beside.
 *
 * @param items The turns.
 * @param enabled Whether they can be selected with the keyboard.
 */
export function useTurnStop(items: readonly SourceItem[], enabled: boolean) {
  const [last, setLast] = useState<TurnStop | null>(null);
  const [usesKeys, setUsesKeys] = useState(false);
  const first = () => {
    const turn = items.findIndex((_, index) => textOf(items, index) !== "");
    return turn < 0 ? null : { turn, entry: null };
  };
  const stop = last !== null && textOf(items, last.turn) !== "" ? last : first();
  return {
    /** The turn, and how the cursor comes to it; null for none. */
    stop: enabled ? stop : null,
    /** The keyboard is used in one of them. */
    usesKeys: enabled && usesKeys,
    /** The cursor leaves `turn`; false when there is no other turn to go to. */
    leave: (turn: number, entry: CursorEntry): boolean => {
      const next = besideTurn(items, turn, entry);
      if (next !== null) setLast({ turn: next, entry });
      return next !== null;
    },
    /** `turn` has the focus, or has lost it. */
    focus: (turn: number, by: Parameters<CursorAmong["onFocus"]>[0]) => {
      setUsesKeys(by === "keyboard");
      if (by === false) return;
      setLast((before) =>
        before?.turn === turn && before.entry === null ? before : { turn, entry: null },
      );
    },
  };
}
