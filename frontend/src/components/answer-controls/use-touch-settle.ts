import { useEffect, useEffectEvent, useState, type RefObject } from "react";

import { FingerSelection, type FingerHandlers } from "./finger-selection";
import type { SpanRange } from "./span-rules";

/** What {@link useTouchSettle} works on. */
export interface TouchSettleInput extends Pick<FingerHandlers, "onCross" | "read"> {
  /** Listens at all. */
  enabled: boolean;
  /** The element around the texts. */
  root: RefObject<HTMLElement | null>;
  /** A selection counts; `again` when it is the last one adjusted, which it then replaces. */
  onSelect: (range: SpanRange, again: boolean) => void;
  /** The selection is gone; the next one is a new one. */
  onEnd: () => void;
}

/**
 * Finger selections in the texts under `root`. Gives back whether one is there
 * now, when the texts must not be drawn again: that would take it away.
 */
export function useTouchSettle(input: TouchSettleInput) {
  const { enabled, root, onSelect, onEnd, onCross, read } = input;
  const [live, setLive] = useState(false);
  const settled = useEffectEvent(onSelect);
  const crossed = useEffectEvent(() => onCross?.());
  const changed = useEffectEvent((next: boolean) => {
    setLive(next);
    if (!next) onEnd();
  });
  useEffect(() => {
    if (!enabled || root.current === null) return;
    const finger = new FingerSelection(root.current, {
      onSettle: (range, again) => {
        settled(range, again);
      },
      onLive: (next) => {
        changed(next);
      },
      onCross: () => {
        crossed();
      },
      read,
    });
    return () => {
      finger.close();
    };
  }, [enabled, root, read]);
  return live;
}
